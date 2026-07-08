import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './theme.css'
import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'

/**
 * Last-resort recovery. If corrupted state ever crashes a render, the user
 * gets an escape hatch instead of a black screen — vital because the normal
 * reset lives inside the (also crashed) Settings page.
 */
class CrashGate extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false }
  static getDerivedStateFromError() {
    return { crashed: true }
  }
  componentDidCatch(error: unknown) {
    console.error('render crashed', error)
  }
  render() {
    if (!this.state.crashed) return this.props.children
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 16, padding: 24, maxWidth: 420, margin: '0 auto' }}>
        <div className="mono" style={{ letterSpacing: '0.3em', color: 'var(--faint)' }}>FURNACE</div>
        <p>Something in the saved data crashed the app. Reload first — if it keeps happening, reset the on-device data below.</p>
        <button className="btn primary" onClick={() => window.location.reload()}>Reload</button>
        <button
          className="btn danger"
          onClick={() => {
            if (!window.confirm('Erase ALL Furnace data on this device? This cannot be undone.')) return
            try {
              for (const key of Object.keys(localStorage)) {
                if (key.startsWith('furnace-')) localStorage.removeItem(key)
              }
            } catch { /* ignore */ }
            const req = indexedDB.deleteDatabase('furnace-db')
            req.onsuccess = req.onerror = req.onblocked = () => window.location.reload()
          }}
        >
          Erase data & restart
        </button>
      </div>
    )
  }
}

createRoot(document.getElementById('root')!).render(
  <CrashGate>
    <App />
  </CrashGate>,
)
