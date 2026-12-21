import { useState } from 'react'
import { KeyRound, LockKeyhole, Plus, ShieldCheck, UserPlus, Users } from 'lucide-react'
import { message } from '../common/index.ts'
import type { Client } from '../common/index.ts'
import { timestamp } from './model.ts'
import {
  Confirm,
  CopyValue,
  Dialog,
  Empty,
  Failure,
  Field,
  Loading,
  onSubmit,
  PageTitle,
  Panel,
  useQuery,
  useTask,
  useWorkspace,
} from './ui.tsx'

type Account = { id: string; email: string }
type Credential = { id: string; email: string; name: string; createdAt: number }

export function Login({ client, onLogin, notice }: { client: Client; onLogin: () => void; notice?: string }) {
  const [join, setJoin] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  return (
    <main className="auth-page">
      <div className="auth-card panel">
        <div className="auth-mark">
          <ShieldCheck />
        </div>
        <p className="eyebrow">OWNHOST / ADMINISTRATION</p>
        <h1>{join ? 'Join your installation' : 'Sign in to Ownhost'}</h1>
        <p className="subtle">
          {join
            ? 'Use the one-time code from an existing administrator.'
            : 'Manage your self-hosted Minecraft servers.'}
        </p>
        {notice && (
          <p role="status" className="warn-text">
            {notice}
          </p>
        )}
        {location.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && (
          <p className="failure">
            <LockKeyhole /> This connection is not encrypted. Use a trusted private connection or HTTPS.
          </p>
        )}
        <form
          key={String(join)}
          className="stack"
          onSubmit={(event) => {
            const data = onSubmit(event)
            if (pending) return
            setPending(true)
            setError('')
            void client
              .login(
                String(data.get('email')),
                String(data.get('password')),
                join ? String(data.get('code')).trim() : undefined,
              )
              .then(onLogin, (error) => setError(message(error)))
              .finally(() => setPending(false))
          }}
        >
          <Field label="Email address">
            <input name="email" type="email" autoComplete="username" required />
          </Field>
          <Field label="Password">
            <input
              name="password"
              type="password"
              autoComplete={join ? 'new-password' : 'current-password'}
              required
            />
          </Field>
          {join && (
            <Field label="10-character join code">
              <input name="code" autoComplete="one-time-code" minLength={10} maxLength={10} required />
            </Field>
          )}
          <Failure>{error}</Failure>
          <button className="primary" disabled={pending}>
            <LockKeyhole />
            {pending ? 'Connecting…' : join ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <button
          className="text-button auth-switch"
          disabled={pending}
          onClick={() => {
            setJoin(!join)
            setError('')
          }}
        >
          {join ? 'Already have an account? Sign in' : 'Have an invitation? Join with a code'}
        </button>
      </div>
    </main>
  )
}

export function AccessPage() {
  const { client } = useWorkspace()
  const query = useQuery('users.list')
  const task = useTask()
  const [invite, setInvite] = useState<{ code: string; expiresAt: number }>()
  const [reset, setReset] = useState<Account>()
  const [remove, setRemove] = useState<Account>()
  const [revision, setRevision] = useState(0)
  return (
    <>
      <PageTitle
        eyebrow="SECURITY"
        title="Access"
        description="Manage administrators, active sessions and automation keys."
      />
      <Panel
        title="Administrators"
        icon={<Users />}
        action={
          <button
            className="primary"
            disabled={task.pending}
            onClick={() => void task.run(async () => setInvite(await client.call('users.invite')))}
          >
            <UserPlus /> Create invitation
          </button>
        }
      >
        <Failure>{query.error || task.error}</Failure>
        {query.data ? (
          <ul className="flat-list">
            {query.data.map((account) => (
              <li key={account.id}>
                <strong>{account.email}</strong>
                <div className="toolbar">
                  <button onClick={() => setReset(account)}>Reset password</button>
                  <button onClick={() => setRemove(account)}>Delete</button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          !query.error && <Loading />
        )}
      </Panel>
      <CredentialPanel key={`sessions:${revision}`} resource="sessions" />
      <CredentialPanel key={`tokens:${revision}`} resource="tokens" />
      {invite && (
        <Dialog title="One-time join code" onClose={() => setInvite(undefined)}>
          <div className="stack">
            <p>
              Share this code privately. It expires {timestamp(invite.expiresAt)} and can only be used once.
            </p>
            <CopyValue label="Join code" value={invite.code} />
            <button onClick={() => setInvite(undefined)}>Done</button>
          </div>
        </Dialog>
      )}
      {reset && (
        <ResetPassword
          account={reset}
          onClose={() => setReset(undefined)}
          onDone={() => setRevision((value) => value + 1)}
        />
      )}
      {remove && (
        <Confirm
          title={`Delete ${remove.email}?`}
          description="This permanently removes the administrator and revokes their access."
          label="Delete administrator"
          onClose={() => setRemove(undefined)}
          action={async () => {
            await client.call('users.delete', { id: remove.id, yes: true })
            query.reload()
            setRevision((value) => value + 1)
          }}
        />
      )}
    </>
  )
}

function ResetPassword({
  account,
  onClose,
  onDone,
}: {
  account: Account
  onClose: () => void
  onDone: () => void
}) {
  const { client } = useWorkspace()
  const task = useTask()
  return (
    <Dialog title={`Reset password for ${account.email}`} onClose={onClose} busy={task.pending}>
      <form
        className="stack"
        onSubmit={(event) => {
          const data = onSubmit(event)
          void task.run(async () => {
            if (data.get('password') !== data.get('repeat')) throw new Error('The passwords do not match.')
            await client.call('users.reset', { id: account.id, password: data.get('password') })
            onDone()
            onClose()
          }, 'Password changed. Existing sessions were revoked.')
        }}
      >
        <p>Changing this password revokes the account’s active sessions.</p>
        <Field label="New password">
          <input name="password" type="password" autoComplete="new-password" required />
        </Field>
        <Field label="Repeat password">
          <input name="repeat" type="password" autoComplete="new-password" required />
        </Field>
        <Failure>{task.error}</Failure>
        <button className="danger" disabled={task.pending}>
          Reset password
        </button>
      </form>
    </Dialog>
  )
}

function CredentialPanel({ resource }: { resource: 'sessions' | 'tokens' }) {
  const { client } = useWorkspace()
  const query = useQuery(`${resource}.list`)
  const [revoke, setRevoke] = useState<Credential>()
  const [creating, setCreating] = useState(false)
  const isToken = resource === 'tokens'
  return (
    <Panel
      title={isToken ? 'API keys' : 'Sessions'}
      icon={isToken ? <KeyRound /> : <ShieldCheck />}
      action={
        isToken && (
          <button onClick={() => setCreating(true)}>
            <Plus /> New API key
          </button>
        )
      }
    >
      <Failure>{query.error}</Failure>
      {query.data?.length ? (
        <ul className="flat-list">
          {query.data.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.name}</strong>
                <small className="block">
                  {item.email} · {timestamp(item.createdAt)}
                </small>
              </div>
              <button onClick={() => setRevoke(item)}>Revoke</button>
            </li>
          ))}
        </ul>
      ) : query.data ? (
        <Empty>No {isToken ? 'API keys' : 'sessions'} found.</Empty>
      ) : (
        !query.error && <Loading />
      )}
      {revoke && (
        <Confirm
          title={`Revoke ${revoke.name}?`}
          description="This immediately invalidates the selected credential. The operation cannot be undone."
          label="Revoke"
          onClose={() => setRevoke(undefined)}
          action={async () => {
            await client.call(`${resource}.revoke`, { id: revoke.id })
            query.reload()
          }}
        />
      )}
      {creating && <TokenDialog onClose={() => setCreating(false)} reload={query.reload} />}
    </Panel>
  )
}

function TokenDialog({ onClose, reload }: { onClose: () => void; reload: () => void }) {
  const { client } = useWorkspace()
  const task = useTask()
  const [token, setToken] = useState('')
  return (
    <Dialog title={token ? 'Copy your new API key' : 'Create API key'} onClose={onClose} busy={task.pending}>
      {token ? (
        <div className="stack">
          <p>
            Copy this key now. Ownhost will not show it again. Store it securely and pass it to the CLI via{' '}
            <code>OWNHOST_TOKEN</code>.
          </p>
          <CopyValue value={token} label="New API key" />
          <button onClick={onClose}>Done</button>
        </div>
      ) : (
        <form
          className="stack"
          onSubmit={(event) => {
            const values = onSubmit(event)
            void task.run(async () => {
              const key = await client.call('tokens.create', { name: String(values.get('name')).trim() })
              setToken(key.token)
              reload()
            })
          }}
        >
          <Field label="Key name">
            <input name="name" placeholder="e.g. Backup automation" required maxLength={100} />
          </Field>
          <Failure>{task.error}</Failure>
          <button className="primary" disabled={task.pending}>
            Create key
          </button>
        </form>
      )}
    </Dialog>
  )
}
