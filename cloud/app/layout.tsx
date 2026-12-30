import type { Metadata } from 'next'
import Link from 'next/link'
import { ThemeToggle } from './ThemeToggle'
import './style.css'

export const metadata: Metadata = {
  title: 'Ownhost', description: 'Host Minecraft Java on your own hardware. Give players a public address with Ownhost.',
  referrer: 'same-origin',
}

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" suppressHydrationWarning>
    <head>
      <script dangerouslySetInnerHTML={{ __html: `
        let theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        try {
          const saved = localStorage.getItem('starlight-theme');
          if (saved === 'light' || saved === 'dark') theme = saved;
        } catch { /* Keep the system theme when storage is blocked. */ }
        document.documentElement.dataset.theme = theme;
      ` }} />
    </head>
    <body>
    <header className="wrap">
      <Link href="/" className="brand">Ownhost</Link>
      <nav aria-label="Main">
        <Link className="home-nav" href="/#plans">Pricing</Link>
        <Link className="home-nav" href="/#install">Install</Link>
        <a href="/docs/">Docs</a>
        <Link href="/account">Account</Link>
        <ThemeToggle />
      </nav>
    </header>
    <main className="wrap">{children}</main>
    <footer className="wrap">
      <a href="https://github.com/FireSquid6/ownhost">Source</a>
      <a href="mailto:abuse@ownhost.dev">Report abuse</a>
      <small>Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.</small>
    </footer>
  </body></html>
}
