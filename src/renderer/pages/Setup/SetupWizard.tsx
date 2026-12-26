import { useState } from 'react'
import logoUrl from '../../../../assets/multicolorlogo.png'
import type { AppConfig, CustomTheme } from '../../../shared/types'

interface SetupWizardProps {
  onComplete: (config: AppConfig) => void
}

const LANGUAGES = [
  { code: 'en', label: 'English' }, { code: 'tr', label: 'Türkçe' },
  { code: 'de', label: 'Deutsch' }, { code: 'fr', label: 'Français' },
  { code: 'es', label: 'Español' }, { code: 'pt', label: 'Português' },
  { code: 'zh', label: '中文' },    { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },  { code: 'ru', label: 'Русский' },
  { code: 'it', label: 'Italiano' },{ code: 'pl', label: 'Polski' },
  { code: 'nl', label: 'Nederlands' },{ code: 'ar', label: 'العربية' },
  { code: 'hi', label: 'हिन्दी' }
]

const THEMES = [
  { id: 'dark',             label: 'Dark',            colors: ['#1a1a1a','#2d2d2d','#4a9eff'] },
  { id: 'light',            label: 'Light',           colors: ['#f5f5f5','#ffffff','#1a73e8'] },
  { id: 'gruvbox',          label: 'Gruvbox',         colors: ['#282828','#3c3836','#d79921'] },
  { id: 'midnight',         label: 'Midnight',        colors: ['#0d1117','#161b22','#388bfd'] },
  { id: 'catppuccin-mocha', label: 'Catppuccin Mocha',colors: ['#1e1e2e','#313244','#89b4fa'] },
  { id: 'catppuccin-latte', label: 'Catppuccin Latte',colors: ['#eff1f5','#e6e9ef','#1e66f5'] },
  { id: 'nord',             label: 'Nord',            colors: ['#2e3440','#3b4252','#88c0d0'] },
  { id: 'dracula',          label: 'Dracula',         colors: ['#282a36','#44475a','#bd93f9'] },
  { id: 'tokyo-night',      label: 'Tokyo Night',     colors: ['#1a1b26','#24283b','#7aa2f7'] },
  { id: 'one-dark',         label: 'One Dark',        colors: ['#282c34','#21252b','#61afef'] },
  { id: 'solarized',        label: 'Solarized Dark',  colors: ['#002b36','#073642','#268bd2'] },
  { id: 'material',         label: 'Material Dark',   colors: ['#212121','#303030','#2196f3'] },
  { id: 'high-contrast',    label: 'High Contrast',   colors: ['#000000','#111111','#ffffff'] },
  { id: 'cobalt',           label: 'Cobalt',          colors: ['#002240','#003560','#0090ff'] },
  { id: 'rose-pine',        label: 'Rose Pine',       colors: ['#191724','#1f1d2e','#c4a7e7'] },
  { id: 'custom',           label: 'Custom',          colors: ['#333','#444','#888'] }
]

const DEFAULT_CUSTOM: CustomTheme = {
  bg: '#1a1a1a', surface: '#2d2d2d', surface2: '#3a3a3a',
  text: '#e0e0e0', textMuted: '#888', accent: '#4a9eff',
  accentHover: '#6db3ff', border: '#3d3d3d', danger: '#e74c3c', success: '#2ecc71'
}

export default function SetupWizard({ onComplete }: SetupWizardProps) {
  const [step, setStep] = useState(1)
  const [lang, setLang] = useState('en')
  const [theme, setTheme] = useState('dark')
  const [customTheme, setCustomTheme] = useState<CustomTheme>(DEFAULT_CUSTOM)
  const [authTab, setAuthTab] = useState<'elyby' | 'microsoft' | 'offline'>('offline')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [offlineUsername, setOfflineUsername] = useState('')
  const [authError, setAuthError] = useState('')
  const [loading, setLoading] = useState(false)

  const [elybyAccount, setElybyAccount] = useState<{ username: string } | null>(null)
  const [msAccount, setMsAccount] = useState<{ username: string } | null>(null)

  // Apply theme preview live
  const applyPreview = (t: string) => {
    document.body.className = document.body.className
      .replace(/theme-[\w-]+/g, '').trim() + ` theme-${t}`
  }

  const handleThemeSelect = (id: string) => {
    setTheme(id)
    applyPreview(id)
  }

  const handleElybyOAuth = async () => {
    setLoading(true)
    setAuthError('')
    try {
      const res = await window.api.accountsAddElybyOAuth()
      if (res.success && res.data) {
        const acc = res.data as { username: string }
        setElybyAccount(acc)
        setUsername(acc.username)
      } else {
        setAuthError(res.error || 'OAuth login failed')
      }
    } finally {
      setLoading(false)
    }
  }

  const handleMicrosoftOAuth = async () => {
    setLoading(true)
    setAuthError('')
    try {
      const res = await window.api.accountsAddMicrosoftOAuth()
      if (res.success && res.data) {
        const acc = res.data as { username: string }
        setMsAccount(acc)
        setUsername(acc.username)
      } else {
        setAuthError(res.error || 'Microsoft login failed')
      }
    } finally {
      setLoading(false)
    }
  }

  const handleComplete = async () => {
    setLoading(true)
    setAuthError('')
    try {
      if (authTab === 'offline') {
        const name = offlineUsername.trim() || 'Player'
        await window.api.accountsAddOffline(name)
      }

      const partial: Partial<AppConfig> = {
        firstRun: false, language: lang, theme,
        ...(theme === 'custom' ? { customTheme } : {})
      }
      const res = await window.api.configSet(partial)
      if (res.success && res.data) onComplete(res.data)
    } finally {
      setLoading(false)
    }
  }

  const containerStyle: React.CSSProperties = {
    flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
    justifyContent: 'center', background: 'var(--bg)', padding: 32, overflow: 'auto'
  }
  const cardStyle: React.CSSProperties = {
    width: '100%', maxWidth: 600, background: 'var(--surface)',
    border: '1px solid var(--border)', borderRadius: 10, padding: 36,
    display: 'flex', flexDirection: 'column', gap: 24
  }

  return (
    <div style={containerStyle}>
      {/* Step indicator */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 24 }}>
        {[1,2,3,4].map(s => (
          <div key={s} style={{
            width: 28, height: 4, borderRadius: 2,
            background: s <= step ? 'var(--accent)' : 'var(--border)',
            transition: 'background 0.3s'
          }} />
        ))}
      </div>

      <div style={cardStyle}>
        {/* ─── Step 1: Welcome + Language ─── */}
        {step === 1 && (
          <>
            <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
              <img src={logoUrl} alt="logo" style={{ width: 72, height: 72, imageRendering: 'pixelated' }} />
              <h1 className="mc-font" style={{ fontSize: 22 }}>Welcome to MultiColor Launcher</h1>
              <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>by IEB Studio</p>
            </div>
            <div className="form-group">
              <label className="form-label">Language</label>
              <select className="input" value={lang} onChange={e => setLang(e.target.value)}>
                {LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
              </select>
            </div>
            <button className="btn" style={{ alignSelf: 'flex-end' }} onClick={() => setStep(2)}>
              Continue
            </button>
          </>
        )}

        {/* ─── Step 2: Theme ─── */}
        {step === 2 && (
          <>
            <h2 className="mc-font" style={{ fontSize: 18 }}>Choose Your Theme</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, maxHeight: 360, overflow: 'auto' }}>
              {THEMES.map(t => (
                <button
                  key={t.id}
                  onClick={() => handleThemeSelect(t.id)}
                  style={{
                    border: `2px solid ${theme === t.id ? 'var(--accent)' : 'var(--border)'}`,
                    borderRadius: 6, padding: 10, background: 'var(--surface2)',
                    cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center',
                    transition: 'border-color 0.15s'
                  }}
                >
                  <div style={{ display: 'flex', gap: 3 }}>
                    {t.colors.map((c, i) => (
                      <div key={i} style={{ width: 14, height: 14, borderRadius: 3, background: c, border: '1px solid rgba(255,255,255,0.1)' }} />
                    ))}
                  </div>
                  <span style={{ fontSize: 10, color: 'var(--text)', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden', maxWidth: 80 }}>{t.label}</span>
                </button>
              ))}
            </div>
            {theme === 'custom' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, padding: 12, background: 'var(--surface2)', borderRadius: 6 }}>
                {(Object.keys(DEFAULT_CUSTOM) as (keyof CustomTheme)[]).map(key => (
                  <div key={key} className="form-group">
                    <label className="form-label" style={{ fontSize: 10 }}>{key}</label>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input type="color" value={customTheme[key]} onChange={e => setCustomTheme(p => ({ ...p, [key]: e.target.value }))}
                        style={{ width: 32, height: 28, border: 'none', padding: 0, background: 'none', cursor: 'pointer' }} />
                      <input className="input" style={{ fontSize: 11 }} value={customTheme[key]} onChange={e => setCustomTheme(p => ({ ...p, [key]: e.target.value }))} />
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <button className="btn btn-secondary" onClick={() => setStep(1)}>Back</button>
              <button className="btn" onClick={() => setStep(3)}>Continue</button>
            </div>
          </>
        )}

        {/* ─── Step 3: Sign In ─── */}
        {step === 3 && (
          <>
            <h2 className="mc-font" style={{ fontSize: 18 }}>Sign In</h2>
            <div style={{ display: 'flex', gap: 0, borderBottom: '1px solid var(--border)' }}>
              {(['elyby', 'microsoft', 'offline'] as const).map(tab => (
                <button key={tab} onClick={() => { setAuthTab(tab); setAuthError('') }}
                  style={{
                    flex: 1, padding: '9px 0', background: 'none', border: 'none',
                    borderBottom: `2px solid ${authTab === tab ? 'var(--accent)' : 'transparent'}`,
                    color: authTab === tab ? 'var(--accent)' : 'var(--text-muted)',
                    cursor: 'pointer', fontSize: 13, fontFamily: 'inherit', transition: 'all 0.15s'
                  }}
                >
                  {tab === 'elyby' ? 'ely.by Account' : tab === 'microsoft' ? 'Microsoft' : 'Play Offline'}
                </button>
              ))}
            </div>
            {authTab === 'elyby' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="banner banner-info" style={{ fontSize: 12 }}>
                  ely.by provides cracked Java accounts. Click below to log in securely via browser OAuth2.
                </div>
                {elybyAccount ? (
                  <div style={{ padding: '12px 16px', background: 'var(--surface2)', borderRadius: 8, border: '1px solid var(--accent)', display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 4, background: '#2a6db5', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, color: '#fff', fontSize: 16 }}>
                      {elybyAccount.username.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>{elybyAccount.username}</div>
                      <div style={{ fontSize: 11, color: 'var(--accent)' }}>Connected via ely.by OAuth</div>
                    </div>
                  </div>
                ) : (
                  <button className="btn btn-primary" onClick={handleElybyOAuth} disabled={loading} style={{ padding: '12px 20px', fontSize: 14 }}>
                    {loading ? 'Waiting for Browser...' : 'Log in with ely.by'}
                  </button>
                )}
                {authError && <div className="banner banner-error" style={{ fontSize: 12 }}>{authError}</div>}
              </div>
            ) : authTab === 'microsoft' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="banner banner-info" style={{ fontSize: 12 }}>
                  Sign in with your official Microsoft account (requires Minecraft). Unlocks official Java, Bedrock, and Preview editions.
                </div>
                {msAccount ? (
                  <div style={{ padding: '12px 16px', background: 'var(--surface2)', borderRadius: 8, border: '1px solid var(--accent)', display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 4, background: '#0078d4', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, color: '#fff', fontSize: 16 }}>
                      {msAccount.username.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>{msAccount.username}</div>
                      <div style={{ fontSize: 11, color: 'var(--accent)' }}>Connected via Microsoft</div>
                    </div>
                  </div>
                ) : (
                  <button className="btn btn-primary" onClick={handleMicrosoftOAuth} disabled={loading} style={{ padding: '12px 20px', fontSize: 14, background: '#0078d4' }}>
                    {loading ? 'Waiting for Microsoft...' : 'Log in with Microsoft'}
                  </button>
                )}
                {authError && <div className="banner banner-error" style={{ fontSize: 12 }}>{authError}</div>}
              </div>
            ) : (
              <div className="form-group">
                <label className="form-label">Username</label>
                <input className="input" value={offlineUsername} onChange={e => setOfflineUsername(e.target.value)} placeholder="Player" />
                <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>You can play offline or on cracked servers with just a username.</p>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <button className="btn btn-secondary" onClick={() => setStep(2)}>Back</button>
              <button className="btn" onClick={() => setStep(4)} disabled={(authTab === 'elyby' && !elybyAccount) || (authTab === 'microsoft' && !msAccount)}>
                Continue
              </button>
            </div>
          </>
        )}

        {/* ─── Step 4: Ready ─── */}
        {step === 4 && (
          <>
            <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
              <div style={{ fontSize: 36, marginBottom: 4 }}>
                <img src={logoUrl} alt="" style={{ width: 56, height: 56, imageRendering: 'pixelated' }} />
              </div>
              <h2 className="mc-font" style={{ fontSize: 20 }}>You are all set!</h2>
            </div>
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {[
                { label: 'Language', value: LANGUAGES.find(l => l.code === lang)?.label || lang },
                { label: 'Theme', value: THEMES.find(t => t.id === theme)?.label || theme },
                { label: 'Auth', value: authTab === 'elyby' ? `ely.by — ${username}` : `Offline — ${offlineUsername || 'Player'}` }
              ].map(row => (
                <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                  <span style={{ color: 'var(--text-muted)' }}>{row.label}</span>
                  <span style={{ fontWeight: 500 }}>{row.value}</span>
                </div>
              ))}
            </div>
            {authError && <div className="banner banner-error" style={{ fontSize: 12 }}>{authError}</div>}
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <button className="btn btn-secondary" onClick={() => setStep(3)}>Back</button>
              <button className="btn" onClick={handleComplete} disabled={loading}>
                {loading ? 'Setting up...' : 'Launch MultiColor Launcher'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
