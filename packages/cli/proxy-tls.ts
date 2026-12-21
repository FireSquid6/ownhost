import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import type { Client } from '../common'
import { CliError } from './io'
import { dataRoot, type GlobalOptions } from './profiles'

interface CertificateOptions extends GlobalOptions {
  dns?: string
  credentials?: string
  email?: string
  acceptTos?: boolean
}

export async function proxyTls(api: Client, options: CertificateOptions) {
  if (!options.local) throw new CliError('Run proxy tls on the home machine with --local.')
  if (!options.acceptTos)
    throw new CliError('Review https://letsencrypt.org/repository/ before passing --accept-tos.')
  const { dns, email, credentials } = options
  if (!dns || !email || !credentials) throw new CliError('Supply --dns, --email and --credentials.')
  const root = realpathSync(dataRoot(options))
  const file = resolve(credentials)
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid?.() || stat.mode & 0o077) {
    throw new CliError('DNS credentials must be an owner-only regular file (chmod 600).')
  }
  if (['servers', 'templates'].some((dir) => realpathSync(file).startsWith(join(root, dir) + sep))) {
    throw new CliError('Keep DNS credentials outside servers and templates.')
  }
  const { domain, tls } = await api.call('config.get')
  if (!domain.includes('.') || domain === 'mc.example.com')
    throw new CliError('Set your base domain before requesting a certificate.')
  const base = `.acme/certificates/${domain}`
  const files = { certFile: `${base}.crt`, keyFile: `${base}.key` }
  if (tls && (tls.certFile !== files.certFile || tls.keyFile !== files.keyFile)) {
    throw new CliError('Refusing to replace existing TLS settings. Renew the configured certificate instead.')
  }
  const lego = Bun.which('lego')
  if (!lego) throw new CliError('Install lego v5 on the home host for DNS-01 certificates.')
  const storage = join(root, '.acme')
  mkdirSync(storage, { mode: 0o700, recursive: true })
  const dir = lstatSync(storage)
  if (!dir.isDirectory() || dir.uid !== process.getuid?.() || dir.mode & 0o077)
    throw new CliError('Expected a private .acme directory.')
  // Only lego reads the provider file. Do not pass its contents through Ownhost's API or command line.
  const child = Bun.spawn(
    [
      lego,
      'run',
      '--server',
      'letsencrypt',
      '--dns',
      dns,
      '--email',
      email,
      '--accept-tos',
      '--path',
      storage,
      '--env-file',
      file,
      '--cert.name',
      domain,
      '--domains',
      `*.${domain}`,
    ],
    { cwd: storage, stdin: 'ignore', stdout: 2, stderr: 'inherit' },
  )
  if ((await child.exited) !== 0)
    throw new CliError('Certificate request failed; check lego v5 and the DNS provider configuration.')
  if (!tls) {
    const current = await api.call('config.get')
    if (current.domain !== domain || current.tls)
      throw new CliError('The TLS configuration changed during issuance. Check it before retrying.')
    await api.call('config.apply', { config: { ...current, tls: files } })
  }
  return files
}
