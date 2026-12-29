import type { Metadata } from 'next'
import Link from 'next/link'
import './style.css'

export const metadata: Metadata = {
  title: 'Ownhost', description: 'Host Minecraft Java on your own hardware. Give players a public address with Ownhost.',
  referrer: 'same-origin',
}

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>
    <header className="wrap">
      <Link href="/" className="brand">Ownhost</Link>
      <nav aria-label="Main">
        <a href="/docs/">Docs</a>
        <Link href="/account">Account</Link>
      </nav>
    </header>
    <main className="wrap">{children}</main>
    <footer className="wrap">
      <a href="https://github.com/FireSquid6/ownhost">Source</a>
      <a href="mailto:abuse@ownhost.dev">Report abuse</a>
    </footer>
  </body></html>
}
