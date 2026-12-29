import { useState } from 'react'
import { Download, Network, Save, Settings2, Upload } from 'lucide-react'
import { Link, useBlocker } from '@tanstack/react-router'
import { configSchema, launchSchema, serverSchema } from '../common/index.ts'
import { JavaSettings } from './java.tsx'
import { LaunchJava } from './launch-java.tsx'
import { parseObject, yamlText } from './model.ts'
import {
  Badge,
  Editor,
  Empty,
  Failure,
  Loading,
  PageTitle,
  Panel,
  saveBlob,
  useQuery,
  useTask,
  useWorkspace,
} from './ui.tsx'
import { ProxySettings, proxyText } from './proxy.tsx'
import { HostedRoutes, HostedSettings } from './hosted.tsx'

type Resource = 'config' | 'servers' | 'templates'

export function ConfigEditor({
  resource,
  id,
  launchOnly = false,
}: {
  resource: Resource
  id?: string
  launchOnly?: boolean
}) {
  const args = id ? { id } : {}
  const query = useQuery(`${resource}.get`, args)
  const title = launchOnly
    ? 'Launch settings'
    : resource === 'config'
      ? 'Global configuration'
      : 'Configuration'
  return (
    <Panel title={title} icon={<Settings2 />}>
      <div className="panel-body stack">
        <Failure>{query.error}</Failure>
        {query.data ? (
          <ConfigDraft
            key={`${resource}:${id ?? ''}:${yamlText(query.data)}`}
            resource={resource}
            id={id}
            data={query.data}
            reload={query.reload}
            launchOnly={launchOnly}
          />
        ) : (
          !query.error && <Loading />
        )}
      </div>
    </Panel>
  )
}

const configDescription = {
  config:
    'Listener changes may require restarting Ownhost. Reference credential and TLS files instead of pasting secrets.',
  servers:
    'Launch, heap, readiness, and local port changes apply on the next start. Unset backup options use global defaults.',
  templates: 'Changes apply only to servers created from this template in the future.',
}

function ConfigDraft({
  resource,
  id,
  data,
  reload,
  launchOnly,
}: {
  resource: Resource
  id?: string
  data: object
  reload: () => void
  launchOnly: boolean
}) {
  const { client } = useWorkspace()
  const task = useTask()
  const initial = yamlText(launchOnly ? launchSchema.parse('launch' in data ? data.launch : {}) : data)
  const [text, setText] = useState(initial)
  const [revision, setRevision] = useState(0)
  const [validation, setValidation] = useState('')
  const [appliedText, setAppliedText] = useState(initial)
  const dirty = text !== appliedText
  useBlocker({
    shouldBlockFn: () => dirty && !window.confirm('Leave without applying this configuration draft?'),
    enableBeforeUnload: dirty,
  })
  const names = { config: 'config.yaml', servers: 'ownhost.yaml', templates: 'template.yaml' }
  const name = launchOnly ? 'launch.yaml' : names[resource]
  function validated() {
    const config = parseObject(text)
    const schema = launchOnly
      ? launchSchema
      : resource === 'config'
        ? configSchema
        : resource === 'servers'
          ? serverSchema
          : undefined
    const check = schema?.safeParse(config)
    if (check && !check.success)
      throw new Error(
        check.error.issues
          .map((issue) => `${issue.path.join('.') || 'Configuration'}: ${issue.message}`)
          .join('\n'),
      )
    return config
  }
  function apply() {
    return task.run(async () => {
      const config = validated()
      const args = id ? { id } : {}
      const current = await client.call(`${resource}.get`, args)
      if (yamlText(current) !== yamlText(data))
        throw new Error(
          'Configuration changed on the runtime. Export your draft and reload this editor before applying it again.',
        )
      if (
        resource === 'config' &&
        configSchema.parse(config).proxy.exposeAdmin &&
        !configSchema.parse(data).proxy.exposeAdmin &&
        !window.confirm(
          'Enable public admin forwarding? This exposes sign-in and the admin API through the public HTTPS route.',
        )
      )
        return false
      await client.call(`${resource}.apply`, {
        ...args,
        config: launchOnly ? { ...data, launch: config } : config,
      })
      setAppliedText(text)
      setValidation('')
      reload()
    }, `${name} applied.`)
  }
  return (
    <>
      {launchOnly ? (
        <>
          <LaunchGuide />
          <LaunchJava
            text={text}
            disabled={task.pending}
            onChange={(draft) => {
              setText(draft)
              setRevision((value) => value + 1)
              setValidation('')
            }}
          />
        </>
      ) : (
        <p className="subtle">{configDescription[resource]}</p>
      )}
      <Editor key={revision} label={`${name} editor`} mode="yaml" initial={text} onChange={setText} />
      <div className="toolbar">
        <button className="primary" disabled={task.pending || !dirty} onClick={() => void apply()}>
          <Save /> {launchOnly ? 'Apply launch settings' : 'Apply YAML'}
        </button>
        <button
          disabled={task.pending}
          onClick={() => {
            try {
              validated()
              setValidation('YAML parsed. The runtime performs final validation when applying.')
            } catch (error) {
              setValidation(error instanceof Error ? error.message : String(error))
            }
          }}
        >
          Check draft
        </button>
        <button onClick={() => saveBlob(new Blob([initial], { type: 'text/yaml' }), name)}>
          <Download /> Export saved
        </button>
        {text !== initial && (
          <button onClick={() => saveBlob(new Blob([text], { type: 'text/yaml' }), name)}>
            Export draft
          </button>
        )}
        <label className="button upload-button">
          <Upload /> Import YAML
          <input
            aria-label="Import YAML"
            type="file"
            accept=".yaml,.yml,text/yaml"
            disabled={task.pending}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (!file) return
              void task.run(async () => {
                if (file.size > 2 * 1024 * 1024) throw new Error('Configuration import is limited to 2 MiB.')
                setText(await file.text())
                setRevision((value) => value + 1)
                setValidation('')
              })
            }}
          />
        </label>
        <button
          disabled={task.pending}
          onClick={() => {
            if (dirty && !window.confirm('Discard this draft and reload the saved configuration?')) return
            setText(initial)
            setAppliedText(initial)
            setRevision((value) => value + 1)
            setValidation('')
            reload()
          }}
        >
          Reload saved
        </button>
      </div>
      <Failure>{task.error}</Failure>
      {validation && (
        <p role="status" className="validation">
          {validation}
        </p>
      )}
    </>
  )
}

function LaunchGuide() {
  return (
    <div className="stack subtle">
      <p>Changes take effect on the next start. These settings do not install server software.</p>
      <details>
        <summary>Launch YAML reference</summary>
        <dl>
          <dt>Mode</dt>
          <dd>
            <code>jar</code> runs the specified <code>jar</code>; <code>args</code> runs Java with{' '}
            <code>argsFile</code>; <code>custom</code> runs <code>executable</code> directly, without a shell.
          </dd>
          <dt>Java</dt>
          <dd>
            Set <code>java: auto</code> to choose from <code>minecraftVersion</code>, enter a Java major, or
            set <code>javaPath</code> to an absolute executable path to override both.{' '}
            <Link to="/settings" search={{ tab: 'java' }}>Manage Java</Link>.
          </dd>
          <dt>Paths</dt>
          <dd>
            <code>cwd</code> is relative to the server’s data directory; <code>jar</code> and{' '}
            <code>argsFile</code> are relative to <code>cwd</code>.
          </dd>
          <dt>Arguments</dt>
          <dd>
            <code>jvmArgs</code> and <code>args</code> are lists of individual arguments. <code>env</code>{' '}
            maps names to strings. Use <code>{'{java}'}</code>, <code>{'{memory}'}</code> (MiB),{' '}
            <code>{'{port}'}</code>, or <code>{'{serverDir}'}</code> as placeholders. Custom mode only uses
            Java if requested with <code>{'{java}'}</code>.
          </dd>
        </dl>
      </details>
    </div>
  )
}

export function SettingsPage({ tab }: { tab?: 'proxy' | 'java' }) {
  const { snapshot } = useWorkspace()
  return (
    <>
      <PageTitle title="Configuration" />
      <nav className="tabs" aria-label="Settings sections">
        <Link to="/settings" search={{ tab: undefined }} activeOptions={{ explicitUndefined: true }}>
          YAML
        </Link>
        <Link to="/settings" search={{ tab: 'proxy' }}>
          Proxy
        </Link>
        <Link to="/settings" search={{ tab: 'java' }}>
          Java and cache
        </Link>
      </nav>
      {tab === 'proxy' && <HostedSettings />}
      {tab === 'proxy' && !snapshot.hosted && <ProxySettings />}
      {tab === 'java' && <JavaSettings />}
      {!tab && <ConfigEditor resource="config" />}
    </>
  )
}

export function NetworkPage() {
  const {
    snapshot: { config, host, hosted, servers },
  } = useWorkspace()
  if (hosted) {
    return (
      <>
        <PageTitle title="Network" />
        <HostedSettings />
        <HostedRoutes />
      </>
    )
  }
  const routes = servers.flatMap((server) => [
    ...(server.config.minecraft.hostname
      ? [
          {
            hostname: server.config.minecraft.hostname,
            port: server.config.minecraft.port,
            scheme: 'Minecraft',
            id: server.id,
          },
        ]
      : []),
    ...server.config.http.map((route) => ({ ...route, scheme: 'HTTPS', id: server.id })),
  ])
  return (
    <>
      <PageTitle title="Network" />
      <div className="two-col">
        <Panel
          title="Proxy"
          icon={<Network />}
          action={
            <Link className="quiet-link" to="/settings" search={{ tab: 'proxy' }}>
              Proxy settings
            </Link>
          }
        >
          <div className="panel-body stack">
            <Badge state={host.proxy}>{proxyText[host.proxy]}</Badge>
            <dl>
              <dt>Base domain</dt>
              <dd>{config.domain}</dd>
              <dt>Proxy endpoint</dt>
              <dd>{config.proxy.enabled ? `${config.proxy.host}:${config.proxy.port}` : 'Not configured'}</dd>
            </dl>
          </div>
        </Panel>
        <Panel title="Administration" icon={<Settings2 />}>
          <div className="panel-body stack">
            <Badge state={config.proxy.exposeAdmin ? 'warn' : 'disabled'}>
              {config.proxy.exposeAdmin ? 'Public forwarding enabled' : 'Public forwarding disabled'}
            </Badge>
            <dl>
              <dt>Private listener</dt>
              <dd>
                {config.admin.tls ? 'https' : 'http'}://{config.admin.host}:{config.admin.port}
              </dd>
              <dt>Reserved public host</dt>
              <dd>
                {config.adminLabel}.{config.domain}
              </dd>
            </dl>
            <p className="subtle">
              Public admin access requires HTTPS. Keep it disabled unless you need it.
            </p>
          </div>
        </Panel>
      </div>
      <Panel title="Configured public routes" icon={<Network />}>
        {routes.length ? (
          <ul className="flat-list">
            {routes.map((route) => (
              <li key={`${route.scheme}:${route.hostname}`}>
                <div>
                  <Link
                    to="/server/$id"
                    params={{ id: route.id }}
                    search={{ tab: route.scheme === 'Minecraft' ? 'networking' : 'config' }}
                  >
                    {route.hostname}.{config.domain}
                  </Link>
                  <small> · {route.scheme}</small>
                </div>
                <small>127.0.0.1:{route.port}</small>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No game or HTTP routes configured.</Empty>
        )}
      </Panel>
      <ConfigEditor resource="config" />
    </>
  )
}
