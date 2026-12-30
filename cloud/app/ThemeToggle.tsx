'use client'

function toggleTheme() {
  const root = document.documentElement
  const theme = root.dataset.theme === 'dark' ? 'light' : 'dark'
  root.dataset.theme = theme
  try {
    localStorage.setItem('starlight-theme', theme)
  } catch {
    // The switch still works for this page when storage is blocked.
  }
}

export function ThemeToggle() {
  return (
    <button type="button" className="theme-toggle" onClick={toggleTheme} aria-label="Toggle light and dark theme">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <g className="sun">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2" />
        </g>
        <path className="moon" d="M21 13A9 9 0 1 1 11 3a8 8 0 0 0 10 10Z" />
      </svg>
    </button>
  )
}
