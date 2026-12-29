import { requestLink } from '../actions'

const errors: Record<string, string> = {
  email: 'Enter a valid email address.',
  expired: 'That link is expired or already used. Request a new one.',
  delivery: 'Could not send the link. Try again later.',
}

export default async function SignIn({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const { sent, error } = await searchParams
  return <>
    <h1>Sign in to Ownhost</h1>
    {sent && <p className="notice" role="status">Check your inbox for a single-use link. It expires in 15 minutes.</p>}
    {error && Object.hasOwn(errors, error) && <p className="notice" role="alert">{errors[error]}</p>}
    <p>New here? Verifying your email creates a Free account. No password or payment card required.</p>
    <form action={requestLink}>
      <label htmlFor="email">Email address</label>
      <input id="email" name="email" type="email" autoComplete="email" maxLength={254} required />
      <button>Send sign-in link</button>
    </form>
  </>
}
