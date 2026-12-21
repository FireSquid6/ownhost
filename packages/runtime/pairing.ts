import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { isIPv4 } from 'node:net'
import { join } from 'node:path'
import { utils } from 'ssh2'
import { z } from 'zod'
import { port, type Args } from '../common'
import { hostname } from '../proxy/preface'
import { keyFingerprint, privateKey } from '../proxy/transport'

const keyFile = 'proxy-client.ed25519'
const installer = 'https://firesquid6.github.io/ownhost/install-proxy.sh'
const fingerprint = z.string().regex(/^SHA256:[A-Za-z0-9+/]{43}$/)
const listener = z
  .string()
  .regex(/^[1-9]\d{0,4}$/)
  .transform(Number)
  .pipe(port)

function address(host: unknown, domain: unknown) {
  const endpoint = hostname(z.string().parse(host))
  const base = hostname(z.string().parse(domain))
  if (!isIPv4(endpoint) && (!endpoint.includes('.') || /\.\d+$/.test(endpoint)))
    throw Error('Expected a VPS hostname or IPv4 address')
  if (!base.includes('.') || /\.\d+$/.test(base)) throw Error('Expected a base DNS domain')
  return { host: endpoint, domain: base }
}

function clientKey(root: string, create: boolean) {
  const path = join(root, keyFile)
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) {
    if (!create) throw Error('Prepare proxy pairing on this home runtime first')
    const key = utils.generateKeyPairSync('ed25519')
    writeFileSync(path, key.private, { flag: 'wx', mode: 0o600 })
  } else if (!stat.isFile() || stat.nlink !== 1 || stat.mode & 0o077) {
    throw Error('Proxy client key must be a private, regular file')
  }
  const key = privateKey(readFileSync(path))
  if (key.type !== 'ssh-ed25519') throw Error('Expected an Ed25519 client key')
  return key.getPublicSSH()
}

export function prepareProxy(root: string, args: Args) {
  // Hostname validation and OpenSSH base64 keep all three shell arguments literal.
  const { host, domain } = address(args.host, args.domain)
  const publicKey = `ssh-ed25519 ${clientKey(root, true).toString('base64')}`
  const command = `curl -fsSL ${installer} | sudo sh -s -- --host '${host}' --domain '${domain}' --public-key '${publicKey}'`
  return { publicKey, command }
}

export function pairProxy(root: string, input: unknown) {
  const fields = z.string().max(1024).parse(input).trim().split(/\s+/)
  const [format, host, domain, ssh, game, web, serverKey, homeKey] = fields
  if (format !== 'ownhost-proxy-v1' || fields.length !== 8)
    throw Error('Expected the complete Ownhost proxy pairing line')
  const target = address(host, domain)
  const [sshPort, minecraftPort, httpsPort] = [ssh, game, web].map((value) => listener.parse(value))
  if (new Set([sshPort, minecraftPort, httpsPort]).size !== 3) throw Error('Proxy ports must be distinct')
  if (fingerprint.parse(homeKey) !== keyFingerprint(clientKey(root, false))) {
    throw Error('This VPS is configured for a different home key')
  }
  return {
    details: { ...target, port: sshPort, minecraftPort, httpsPort },
    proxy: {
      enabled: true,
      exposeAdmin: false,
      host: target.host,
      port: sshPort,
      minecraftPort,
      keyFile,
      hostKey: fingerprint.parse(serverKey),
    },
  }
}
