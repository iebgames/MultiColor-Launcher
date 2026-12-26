import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles/global.css'

// Workaround for Electron on Windows where native alert()/confirm() breaks input focus
const origAlert = window.alert.bind(window)
const origConfirm = window.confirm.bind(window)
window.alert = (msg?: unknown) => {
  origAlert(msg)
  setTimeout(() => (window.api as { refocusWindow?: () => void })?.refocusWindow?.(), 10)
}
window.confirm = (msg?: string) => {
  const res = origConfirm(msg)
  setTimeout(() => (window.api as { refocusWindow?: () => void })?.refocusWindow?.(), 10)
  return res
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
