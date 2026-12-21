import { createServer } from 'node:net'
import { readFileSync, rmSync } from 'node:fs'
import { createInterface } from 'node:readline'

const controlPath = 'control.sock'
const childPath = 'child.sock'
const port = Number(process.env.OWNHOST_PORT)

if (process.argv[2] === 'child') {
  process.on('SIGTERM', () => {}) // Force the guardian's group-wide KILL to close the child socket.
  rmSync(childPath, { force: true })
  createServer(socket => socket.write('child alive\n')).listen(childPath, () => console.log('child ready'))
} else {
  Bun.spawn([process.execPath, import.meta.path, 'child'], { stdout: 'inherit', stderr: 'inherit' })
  console.log(`contract:${JSON.stringify([
    process.cwd(), process.env.OWNHOST_DATA_DIR, port, process.env.OWNHOST_MEMORY_MB,
    process.env.FIXTURE, process.argv.slice(3),
  ])}`)
  console.log(`properties:${JSON.stringify(readFileSync('server.properties', 'utf8'))}`)
  const response = JSON.stringify({ version: { name: 'fixture', protocol: 47 }, players: { max: 9, online: 1 } })
  let answerStatus = process.argv[2] !== 'tcp'
  const network = createServer(socket => socket.on('data', () => {
    console.log('status queried')
    if (!answerStatus) return
    socket.write(Buffer.concat([Buffer.from([response.length + 2, 0, response.length]), Buffer.from(response)]))
  }))
  rmSync(controlPath, { force: true })
  createServer(socket => {
    socket.once('data', raw => {
      const command = raw.toString().trim()
      if (command === 'quiet') answerStatus = false
      if (command === 'quiet' || command === 'ready') {
        network.listen(port, '127.0.0.1', () => console.log('fixture listening'))
      }
      if (command === 'crash') process.exit(7)
      if (command === 'clean') process.exit(0)
      if (command === 'flood') {
        for (let line = 0; line < 550; line++) console.log(`line:${line}`)
        process.stdout.write(`\x1b[32m§世界🌍\x1b[0m\r\n${'x'.repeat(20_000)}\n`)
        console.log('flood end')
      }
    })
    socket.on('error', error => console.error(error.message))
  }).listen(controlPath, () => console.log('control ready'))
  createInterface({ input: process.stdin }).on('line', command => {
    console.log(`stdin:${command}`)
    if (command === 'stop') process.exit(0)
  })
}
