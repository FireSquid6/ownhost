"use client"

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { verifyLink } from '../../actions'

export default function Confirm() {
  const [secret, setSecret] = useState('')
  useEffect(() => {
    const hash = window.location.hash.slice(1)
    if (hash) window.history.replaceState(null, '', window.location.pathname)
    if (/^[\w-]{43}$/.test(hash)) setSecret(hash)
  }, [])
  return <>
    <h1>Confirm sign-in</h1>
    <form action={verifyLink}>
      <input type="hidden" name="secret" value={secret} />
      <button disabled={!secret}>Sign in</button>
    </form>
    <p><Link href="/sign-in">Request a new link</Link> if this one no longer works.</p>
  </>
}
