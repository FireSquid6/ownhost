import { configSchema, serverSchema } from '../common'
import { processes } from './processes'

const [, , root, port] = process.argv
const config = configSchema.parse({ eulaAccepted: true })
const server = serverSchema.parse({
  name: 'Fixture', minecraft: { port: Number(port) }, restart: { policy: 'never' },
  launch: { mode: 'custom', executable: process.execPath, args: ['fixture.ts'] },
})
const owner = processes({
  root: root!, config: () => config,
  servers: () => [{ id: 'fixture', config: server, ...owner.state('fixture') }],
  event: (_, text) => console.log(text), change: () => {}, log: (_, line) => console.log(line),
})
await owner.start('fixture')
console.log('runtime ready')
