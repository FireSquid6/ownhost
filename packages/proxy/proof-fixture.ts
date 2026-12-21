import { createConnection, createServer, type AddressInfo } from 'node:net'
import { readFile } from 'node:fs/promises'
import { bridge, lanes, listen, loopback, publicKey, relay, tunnel } from './transport'

const [, , mode, root, port, fingerprint] = process.argv
if (mode === 'relay') {
  const host = await readFile(`${root}/host`)
  const authorized = publicKey(await readFile(`${root}/home.pub`))
  const endpoint = relay(host, authorized)
  const ingress = createServer(socket => endpoint.forward(lanes.minecraft, socket))
  await listen(endpoint.server, loopback, Number(port))
  await listen(ingress, loopback, 0)
  process.send?.({ ssh: (endpoint.server.address() as AddressInfo).port,
    ingress: (ingress.address() as AddressInfo).port })
} else {
  tunnel({ host: loopback, port: Number(port), fingerprint, key: await readFile(`${root}/home`) },
    (lane, stream) => {
      if (lane !== lanes.minecraft) return stream.destroy()
      bridge(stream, createConnection(Number(process.env.ECHO_PORT), loopback))
    },
    connected => process.send?.(connected ? 'connected' : 'disconnected'))
}
