import { useState } from 'react'
import { Moon, Sun } from 'lucide-react'

function initialTheme() {
  try {
    const saved = localStorage.getItem('ownhost-theme')
    if (saved === 'dark' || saved === 'light') return saved
  } catch {
    // Use the system theme when storage is blocked.
  }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function applyTheme(theme: string) {
  document.documentElement.style.colorScheme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#282828' : '#fbf1c7')
  window.dispatchEvent(new Event('ownhost-theme'))
}
applyTheme(initialTheme())

export function ThemeToggle() {
  const [dark, setDark] = useState(document.documentElement.style.colorScheme === 'dark')
  function toggle() {
    const theme = dark ? 'light' : 'dark'
    applyTheme(theme)
    setDark(!dark)
    try {
      localStorage.setItem('ownhost-theme', theme)
    } catch {
      // Keep the selection for this page.
    }
  }
  const label = dark ? 'Switch to light theme' : 'Switch to dark theme'
  return (
    <button type="button" className="icon-button theme-toggle" aria-label={label} title={label} onClick={toggle}>
      {dark ? <Sun /> : <Moon />}
    </button>
  )
}
