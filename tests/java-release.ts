// Opt-in network check: downloads a real Temurin JDK, never a game distribution.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { configSchema, type JavaEntry } from '../packages/common'
import { atomicYaml } from '../packages/runtime/config'
import { init } from '../packages/runtime'

const work = mkdtempSync(join(tmpdir(), 'ownhost-java-'))
const root = join(work, 'home')
const binary = resolve(Bun.argv[2] ?? 'dist/ownhost')
const bin = join(work, 'path')
const env = {
  ...Bun.env,
  PATH: bin,
  OWNHOST_DATA_DIR: root,
  OWNHOST_CONFIG_DIR: join(work, 'profiles'),
  OWNHOST_URL: undefined,
  OWNHOST_TOKEN: undefined,
}
async function cli(...args: string[]) {
  const child = Bun.spawn([binary, '--local', '--json', ...args], {
    cwd: work,
    env,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  assert.equal(code, 0, `${args.join(' ')}: ${err} ${out}`)
  return JSON.parse(out)
}
function tool(...cmd: string[]) {
  const result = Bun.spawnSync(cmd, { cwd: work })
  assert.equal(result.exitCode, 0, result.stderr.toString())
}

try {
  mkdirSync(bin)
  symlinkSync(Bun.which('perl')!, join(bin, 'perl'))
  await init(root, 'fixture@example.org', crypto.randomUUID(), true)
  const holder = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } })
  atomicYaml(
    join(root, 'config.yaml'),
    configSchema.parse({ eulaAccepted: true, admin: { port: holder.port } }),
  )
  holder.stop(true)
  writeFileSync(
    join(work, 'Fixture.java'),
    `import java.net.*;
import java.io.*;
public class Fixture {
  public static void main(String[] args) throws Exception {
    if (!System.getProperty("java.specification.version").equals("16")) throw new Error("Wrong major");
    String port = System.getenv("OWNHOST_PORT");
    if (!port.equals(System.getProperty("fixture.port"))) throw new Error("Wrong port");
    InetAddress loopback = InetAddress.getByName("127.0.0.1");
    try (ServerSocket socket = new ServerSocket(Integer.parseInt(port), 8, loopback)) {
      BufferedReader input = new BufferedReader(new InputStreamReader(System.in));
      while (!"stop".equals(input.readLine())) System.out.println("fixture");
    }
  }
}`,
  )
  tool('javac', '--release', '16', 'Fixture.java')
  tool('jar', '--create', '--file', 'server.jar', '--main-class', 'Fixture', 'Fixture.class')
  const runtime = Bun.spawn([binary, 'runtime'], { cwd: work, env, stdout: 'ignore', stderr: 'pipe' })
  try {
    const reader = runtime.stderr.getReader()
    let log = ''
    while (!log.includes('Ownhost runtime ready')) {
      const part = await reader.read()
      assert(!part.done, log)
      log += new TextDecoder().decode(part.value)
    }
    await cli('servers', 'create', 'fixture', '--memory-mb', '256')
    await cli('files', 'upload', 'fixture', 'data/server.jar', join(work, 'server.jar'))
    await cli('servers', 'set', 'fixture', 'readiness', 'tcp')
    await cli(
      'servers',
      'set',
      'fixture',
      'launch',
      JSON.stringify({ minecraftVersion: '1.17.1', jvmArgs: ['-Dfixture.port={port}'] }),
    )
    assert.deepEqual(await cli('java', 'list'), [])
    await cli('servers', 'start', 'fixture')
    const [jdk]: JavaEntry[] = await cli('java', 'list')
    assert.equal(jdk.major, 16)
    assert.deepEqual(jdk.users, ['fixture'])
    assert((await cli('cache', 'info')).bytes > 0)
    await cli('servers', 'stop', 'fixture')
    await cli('cache', 'clear', '--yes')
    await cli('servers', 'start', 'fixture')
    await cli('servers', 'stop', 'fixture')
    assert.equal((await cli('cache', 'info')).bytes, 0)
    console.log(
      `Verified first-start Temurin ${jdk.version}, Java JAR launch and reuse with only Perl on PATH`,
    )
  } finally {
    runtime.kill('SIGTERM')
    await runtime.exited
  }
} finally {
  rmSync(work, { recursive: true, force: true })
}
