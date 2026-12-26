import { useState, useEffect } from 'react'
import { useConfig } from '../../hooks/useConfig'
import { useTheme } from '../../hooks/useTheme'
import type { CustomTheme } from '../../../shared/types'
import AccountManager from './AccountManager'
import { t } from '../../i18n'

const THEMES = [
  { value: 'dark',             label: 'Dark', colors: ['#1a1a1a', '#4a90e2', '#ffffff'] },
  { value: 'light',            label: 'Light', colors: ['#ffffff', '#4a90e2', '#1a1a1a'] },
  { value: 'gruvbox',          label: 'Gruvbox', colors: ['#282828', '#ebdbb2', '#fb4934'] },
  { value: 'midnight',         label: 'Midnight', colors: ['#191970', '#4169e1', '#f0f8ff'] },
  { value: 'catppuccin-mocha', label: 'Catppuccin Mocha', colors: ['#1e1e2e', '#cba6f7', '#f5c2e7'] },
  { value: 'catppuccin-latte', label: 'Catppuccin Latte', colors: ['#eff1f5', '#dc8a78', '#8839ef'] },
  { value: 'nord',             label: 'Nord', colors: ['#2e3440', '#88c0d0', '#eceff4'] },
  { value: 'dracula',          label: 'Dracula', colors: ['#282a36', '#bd93f9', '#f8f8f2'] },
  { value: 'tokyo-night',      label: 'Tokyo Night', colors: ['#1a1b26', '#7aa2f7', '#c0caf5'] },
  { value: 'one-dark',         label: 'One Dark', colors: ['#282c34', '#61afef', '#abb2bf'] },
  { value: 'solarized',        label: 'Solarized Dark', colors: ['#002b36', '#268bd2', '#839496'] },
  { value: 'material',         label: 'Material Dark', colors: ['#263238', '#80cbc4', '#eceff1'] },
  { value: 'high-contrast',    label: 'High Contrast', colors: ['#000000', '#ffffff', '#ffff00'] },
  { value: 'cobalt',           label: 'Cobalt', colors: ['#0047ab', '#87ceeb', '#ffffff'] },
  { value: 'rose-pine',        label: 'Rose Pine', colors: ['#191724', '#ebbcba', '#e0def4'] },
  { value: 'custom',           label: 'Custom', colors: ['#1a1a1a', '#4a90e2', '#ffffff'] }
]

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

type Section = 'general' | 'themes' | 'java' | 'accounts' | 'ai' | 'about'

export default function Settings() {
  const { config, updateConfig } = useConfig()
  const [section, setSection] = useState<Section>('general')
  const [javaRuntimes, setJavaRuntimes] = useState<{ major: number; path: string }[]>([])
  const [downloadingJava, setDownloadingJava] = useState<number | null>(null)
  const [appVersion, setAppVersion] = useState('')
  const [saved, setSaved] = useState(false)
  const [groqKey, setGroqKey] = useState(config?.groqApiKey || '')
  const [groqModel, setGroqModel] = useState(config?.groqModel || 'llama3-70b-8192')
  const [customTheme, setCustomTheme] = useState<CustomTheme>(config?.customTheme || {
    bg:'#1a1a1a',surface:'#2d2d2d',surface2:'#3a3a3a',text:'#e0e0e0',textMuted:'#888',
    accent:'#4a9eff',accentHover:'#6db3ff',border:'#3d3d3d',danger:'#e74c3c',success:'#2ecc71'
  })
  const [resetting, setResetting] = useState(false)
  const [logoSource, setLogoSource] = useState<'builtin' | 'file'>(config?.customLauncherLogo ? 'file' : 'builtin')
  const [selectedBuiltinLogo, setSelectedBuiltinLogo] = useState('multicolor')
  const [aiMaxTokens, setAiMaxTokens] = useState(config?.aiMaxTokens || 4096)
  const [aiMemoryLimit, setAiMemoryLimit] = useState(config?.aiMemoryLimit || 50)
  const [aiAutoFix, setAiAutoFix] = useState(config?.aiAutoFix || false)
  
  const lang = config?.language || 'en'

  useTheme(config?.theme || 'dark', config?.customTheme)

  useEffect(() => {
    window.api.javaListVersions().then(res => {
      if (res.success && res.data) setJavaRuntimes(res.data as { major: number; path: string }[])
    })
    window.api.appVersion().then(res => { if (res.success) setAppVersion(res.data || '') })
  }, [])

  const save = async (partial: Parameters<typeof updateConfig>[0]) => {
    await updateConfig(partial)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  const SECTIONS: { id: Section; label: string }[] = [
    { id: 'general',  label: t('settings_general', lang) },
    { id: 'themes',   label: t('settings_themes', lang) },
    { id: 'java',     label: t('settings_java', lang) },
    { id: 'accounts', label: t('settings_accounts', lang) },
    { id: 'ai',       label: t('settings_ai', lang) },
    { id: 'about',    label: t('settings_about', lang) }
  ]

  if (!config) return <div style={{ padding: 20 }}><div className="spinner" /></div>

  return (
    <div style={{ display: 'flex', height: '100%' }}>
      {/* Settings sidebar */}
      <div style={{ width: 160, background: 'var(--sidebar-bg)', borderRight: '1px solid var(--border)', padding: '12px 0', flexShrink: 0 }}>
        <div style={{ padding: '0 14px 10px', fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Settings</div>
        {SECTIONS.map(s => (
          <button key={s.id} onClick={() => setSection(s.id)}
            style={{
              width: '100%', display: 'block', textAlign: 'left', padding: '8px 14px',
              background: section === s.id ? 'var(--surface2)' : 'none',
              border: 'none', borderLeft: `2px solid ${section === s.id ? 'var(--accent)' : 'transparent'}`,
              color: section === s.id ? 'var(--text)' : 'var(--text-muted)',
              cursor: 'pointer', fontSize: 13, fontFamily: 'inherit', transition: 'all 0.12s'
            }}
          >{s.label}</button>
        ))}
      </div>

      {/* Content */}
      <div style={{ flex: 1, overflow: 'auto', padding: 28 }}>
        {saved && <div className="banner banner-success" style={{ marginBottom: 16, fontSize: 13 }}>Settings saved</div>}

        {/* General */}
        {section === 'general' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 480 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600 }}>{t('settings_general', lang)}</h2>
            <div className="form-group">
              <label className="form-label">{t('settings_language', lang)}</label>
              <select className="input" value={config.language} onChange={e => save({ language: e.target.value })}>
                {LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
              </select>
              <span style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>Language changes will apply after restart</span>
            </div>

            {/* Launcher Logo Selection */}
            <div className="form-group">
              <label className="form-label">Launcher Logo</label>
              <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                <button
                  className={`btn btn-sm ${logoSource === 'builtin' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => { setLogoSource('builtin'); save({ customLauncherLogo: undefined }) }}
                >
                  Built-in
                </button>
                <button
                  className={`btn btn-sm ${logoSource === 'file' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setLogoSource('file')}
                >
                  Custom File
                </button>
              </div>
              
              {logoSource === 'builtin' ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                  {['multicolor', 'java', 'bedrock', 'education'].map(logo => (
                    <button
                      key={logo}
                      onClick={() => { setSelectedBuiltinLogo(logo); save({ customLauncherLogo: `builtin:${logo}` }) }}
                      style={{
                        padding: '8px',
                        border: `2px solid ${config.customLauncherLogo === `builtin:${logo}` ? 'var(--accent)' : 'var(--border)'}`,
                        borderRadius: 6,
                        background: 'var(--surface2)',
                        cursor: 'pointer',
                        fontSize: 11,
                        textAlign: 'center'
                      }}
                    >
                      {logo.charAt(0).toUpperCase() + logo.slice(1)}
                    </button>
                  ))}
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    className="btn btn-sm btn-secondary"
                    onClick={async () => {
                      const res = await window.api.pickLauncherLogo()
                      if (res.success && res.data) {
                        save({ customLauncherLogo: res.data })
                      }
                    }}
                  >
                    Select Image
                  </button>
                  {config.customLauncherLogo && !config.customLauncherLogo.startsWith('builtin:') && (
                    <button
                      className="btn btn-sm btn-danger"
                      onClick={() => { setLogoSource('builtin'); save({ customLauncherLogo: undefined }) }}
                    >
                      Clear
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="form-group">
              <label className="form-label">Default Memory Min (MB): {config.defaultMemoryMin}</label>
              <input type="range" min={256} max={4096} step={256} value={config.defaultMemoryMin}
                onChange={e => save({ defaultMemoryMin: +e.target.value })}
                style={{ width: '100%', accentColor: 'var(--accent)' }} />
            </div>
            <div className="form-group">
              <label className="form-label">Default Memory Max (MB): {config.defaultMemoryMax}</label>
              <input type="range" min={512} max={16384} step={512} value={config.defaultMemoryMax}
                onChange={e => save({ defaultMemoryMax: +e.target.value })}
                style={{ width: '100%', accentColor: 'var(--accent)' }} />
            </div>

            {/* Close launcher when game launches */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', background: 'var(--bg-tertiary)', borderRadius: 8 }}>
              <input
                type="checkbox"
                id="close-launcher-on-launch"
                checked={config.closeLauncherOnLaunch ?? false}
                onChange={e => save({ closeLauncherOnLaunch: e.target.checked })}
                style={{ width: 16, height: 16, accentColor: 'var(--accent)', cursor: 'pointer' }}
              />
              <label htmlFor="close-launcher-on-launch" style={{ cursor: 'pointer', flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 500 }}>{t('settings_close_on_launch', lang)}</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                  MultiColor Launcher will hide when you start a game and reopen automatically when you close it.
                </div>
              </label>
            </div>

            {/* Auto update launcher */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', background: 'var(--bg-tertiary)', borderRadius: 8 }}>
              <input
                type="checkbox"
                id="auto-update-launcher"
                checked={config.autoUpdateLauncher ?? false}
                onChange={e => save({ autoUpdateLauncher: e.target.checked })}
                style={{ width: 16, height: 16, accentColor: 'var(--accent)', cursor: 'pointer' }}
              />
              <label htmlFor="auto-update-launcher" style={{ cursor: 'pointer', flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 500 }}>Auto update launcher</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                  Check for updates every 30 minutes and notify when a new version is available
                </div>
              </label>
            </div>

            {/* Background downloads */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', background: 'var(--bg-tertiary)', borderRadius: 8 }}>
              <input
                type="checkbox"
                id="background-downloads"
                checked={config.backgroundDownloads ?? false}
                onChange={e => save({ backgroundDownloads: e.target.checked })}
                style={{ width: 16, height: 16, accentColor: 'var(--accent)', cursor: 'pointer' }}
              />
              <label htmlFor="background-downloads" style={{ cursor: 'pointer', flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 500 }}>Background Downloads</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                  Downloads will continue when launcher is closed. Requires a background service (not yet implemented).
                </div>
              </label>
            </div>

            {/* Reset Launcher */}
            <div style={{ padding: '14px', background: 'rgba(231, 76, 60, 0.1)', borderRadius: 8, border: '1px solid var(--danger)' }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--danger)', marginBottom: 8 }}>{t('settings_reset', lang)}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 12 }}>
                This will reset all settings, accounts, and instances to their default values. This action cannot be undone.
              </div>
              <button
                className="btn btn-danger"
                onClick={async () => {
                  if (confirm('Are you sure you want to reset MultiColor Launcher? This will delete all your settings, accounts, and instances.')) {
                    setResetting(true)
                    // Clear all local state before reset
                    setGroqKey('')
                    setGroqModel('llama3-70b-8192')
                    setCustomTheme({
                      bg:'#1a1a1a',surface:'#2d2d2d',surface2:'#3a3a3a',text:'#e0e0e0',textMuted:'#888',
                      accent:'#6c5ce7',border:'#444',success:'#2ecc71',warning:'#f1c40f',error:'#e74c3c'
                    })
                    await window.api.configReset()
                    // Force reload after a short delay to ensure state is cleared
                    setTimeout(() => {
                      window.location.reload()
                    }, 1500)
                  }
                }}
                disabled={resetting}
                style={{ minWidth: 140 }}
              >
                {resetting ? 'Resetting...' : t('settings_reset', lang)}
              </button>
            </div>
          </div>
        )}

        {/* Themes */}
        {section === 'themes' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 560 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600 }}>Themes</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
              {THEMES.map(t => (
                <button
                  key={t.value}
                  onClick={() => save({ theme: t.value })}
                  style={{
                    padding: 12,
                    border: `2px solid ${config.theme === t.value ? 'var(--accent)' : 'var(--border)'}`,
                    borderRadius: 8,
                    background: 'var(--surface2)',
                    cursor: 'pointer',
                    textAlign: 'center',
                    transition: 'all 0.15s'
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 8 }}>{t.label}</div>
                  <div style={{ display: 'flex', gap: 4, justifyContent: 'center' }}>
                    <div style={{ width: 20, height: 20, borderRadius: 4, background: t.colors[0] }} />
                    <div style={{ width: 20, height: 20, borderRadius: 4, background: t.colors[1] }} />
                    <div style={{ width: 20, height: 20, borderRadius: 4, background: t.colors[2] }} />
                  </div>
                </button>
              ))}
            </div>
            {config.theme === 'custom' && (
              <div className="card" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                {(Object.keys(customTheme) as (keyof CustomTheme)[]).map(key => (
                  <div key={key} className="form-group">
                    <label className="form-label" style={{ fontSize: 10 }}>{key}</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        type="color"
                        value={customTheme[key]}
                        onChange={e => setCustomTheme(prev => ({ ...prev, [key]: e.target.value }))}
                        style={{ width: 40, height: 32, border: '1px solid var(--border)', borderRadius: 4, cursor: 'pointer' }}
                      />
                      <input
                        type="text"
                        value={customTheme[key]}
                        onChange={e => setCustomTheme(prev => ({ ...prev, [key]: e.target.value }))}
                        className="input"
                        style={{ flex: 1, padding: '6px 10px', fontSize: 12 }}
                      />
                    </div>
                  </div>
                ))}
                <button className="btn btn-primary" onClick={() => save({ customTheme })}>
                  Apply Custom Theme
                </button>
              </div>
            )}
          </div>
        )}

        {/* Java */}
        {section === 'java' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 480 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600 }}>Java Runtimes</h2>
            <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>MultiColor Launcher automatically downloads the correct Java version per instance. You can also manually download specific versions.</p>
            {([8, 11, 17, 21, 25] as const).map(major => {
              const runtime = javaRuntimes.find(r => r.major === major)
              return (
                <div key={major} className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px' }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>Java {major}</div>
                    {runtime ? <div style={{ fontSize: 11, color: 'var(--success)', marginTop: 2 }}>Installed</div>
                      : <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>Not installed</div>}
                  </div>
                  {!runtime && (
                    <button className="btn btn-sm btn-secondary" disabled={downloadingJava !== null}
                      onClick={async () => {
                        setDownloadingJava(major)
                        await window.api.javaDownloadRuntime(major)
                        const res = await window.api.javaListVersions()
                        if (res.success && res.data) setJavaRuntimes(res.data as { major: number; path: string }[])
                        setDownloadingJava(null)
                      }}
                    >
                      {downloadingJava === major ? 'Downloading...' : 'Download'}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* Accounts */}
        {section === 'accounts' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 520 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600 }}>Accounts</h2>
            <AccountManager />
          </div>
        )}

        {/* AI */}
        {section === 'ai' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 480 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600 }}>AI Assistant</h2>
            <div className="form-group">
              <label className="form-label">Groq API Key</label>
              <input className="input" type="password" value={groqKey} onChange={e => setGroqKey(e.target.value)} placeholder="gsk_..." />
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Get a free key at console.groq.com</span>
            </div>
            <div className="form-group">
              <label className="form-label">Default Model</label>
              <input className="input" value={groqModel} onChange={e => setGroqModel(e.target.value)} placeholder="llama3-70b-8192" />
            </div>
            <div className="form-group">
              <label className="form-label">Max Tokens: {aiMaxTokens}</label>
              <input type="range" min={1024} max={8192} step={512} value={aiMaxTokens}
                onChange={e => setAiMaxTokens(+e.target.value)}
                style={{ width: '100%', accentColor: 'var(--accent)' }} />
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Higher values allow longer responses but may be slower</span>
            </div>
            <div className="form-group">
              <label className="form-label">Memory Limit (messages): {aiMemoryLimit}</label>
              <input type="range" min={10} max={200} step={5} value={aiMemoryLimit}
                onChange={e => setAiMemoryLimit(+e.target.value)}
                style={{ width: '100%', accentColor: 'var(--accent)' }} />
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>How many messages AI remembers in conversation history</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', background: 'var(--bg-tertiary)', borderRadius: 8 }}>
              <input
                type="checkbox"
                id="ai-autofix"
                checked={aiAutoFix}
                onChange={e => setAiAutoFix(e.target.checked)}
                style={{ width: 16, height: 16, accentColor: 'var(--accent)', cursor: 'pointer' }}
              />
              <label htmlFor="ai-autofix" style={{ cursor: 'pointer', flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 500 }}>Allow AI to fix it for you (Beta)</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                  AI can modify launcher settings when explicitly requested. May cause issues.
                </div>
              </label>
            </div>
            <button className="btn" onClick={() => save({ groqApiKey: groqKey, groqModel, aiMaxTokens, aiMemoryLimit, aiAutoFix })}>Save AI Settings</button>
          </div>
        )}

        {/* About */}
        {section === 'about' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 520 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600 }}>{t('settings_about', lang)}</h2>
            <div className="card">
              <div className="mc-font" style={{ fontSize: 16, marginBottom: 4 }}>MultiColor Launcher</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>Version {appVersion} — by IEB Studio</div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.7 }}>
                A free, open-source Minecraft launcher supporting Java, Bedrock, Preview, and Education editions.
              </div>
            </div>
            
            {/* Community Links */}
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4 }}>{t('about_community', lang)}</div>
              <div 
                onClick={() => window.api.openExternal('https://instagram.com/ieb_software')}
                style={{ 
                  display: 'flex', 
                  alignItems: 'center', 
                  gap: 8, 
                  padding: '8px 12px', 
                  background: 'var(--surface2)', 
                  borderRadius: 6, 
                  cursor: 'pointer',
                  color: 'var(--text)',
                  transition: 'background 0.15s'
                }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--accent)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'var(--surface2)'}
              >
                <span style={{ fontSize: 14 }}>📸</span>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{t('about_instagram', lang)}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('about_instagram_desc', lang)}</div>
                </div>
              </div>
            </div>
            
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4 }}>Credits</div>
              {[
                { name: 'CoelhoFZ', desc: 'Minecraft-Bedrock-Free & MinecraftBedrockUnlocker (GPLv3)' },
                { name: 'MCMrARM / dktapps', desc: 'mc-w10-version-launcher — Bedrock version API' },
                { name: 'ely.by', desc: 'Cracked Java authentication service' },
                { name: 'Modrinth', desc: 'Open-source mod hosting platform' },
                { name: 'Adoptium', desc: 'Eclipse Temurin Java runtimes' },
                { name: 'yushijinhun', desc: 'authlib-injector — ely.by Java auth' },
                { name: 'IEB Studio', desc: 'MultiColor Launcher' }
              ].map(c => (
                <div key={c.name} style={{ display: 'flex', gap: 10, fontSize: 13 }}>
                  <span style={{ fontWeight: 500, minWidth: 140 }}>{c.name}</span>
                  <span style={{ color: 'var(--text-muted)' }}>{c.desc}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
