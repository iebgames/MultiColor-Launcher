import { useConfig } from '../hooks/useConfig'
import { t } from '../i18n'
import logoUrl from '../../../assets/multicolorlogo.png'
import javaLogoUrl from '../../../assets/logos/java.png'
import bedrockLogoUrl from '../../../assets/logos/bedrock.png'
import previewLogoUrl from '../../../assets/logos/preview.png'
import educationLogoUrl from '../../../assets/logos/education.png'
import { useState, useEffect } from 'react'

interface SidebarProps {
  currentSection: string
  onNavigate: (section: string) => void
}

export default function Sidebar({ currentSection, onNavigate }: SidebarProps) {
  const { config } = useConfig()
  const lang = config?.language || 'en'
  const [currentLogo, setCurrentLogo] = useState(logoUrl)

  useEffect(() => {
    if (config?.customLauncherLogo) {
      if (config.customLauncherLogo.startsWith('builtin:')) {
        const logoName = config.customLauncherLogo.replace('builtin:', '')
        const builtinLogos: Record<string, string> = {
          java: javaLogoUrl,
          bedrock: bedrockLogoUrl,
          preview: previewLogoUrl,
          education: educationLogoUrl,
          multicolor: logoUrl
        }
        setCurrentLogo(builtinLogos[logoName] || logoUrl)
      } else {
        setCurrentLogo(config.customLauncherLogo)
      }
    } else {
      setCurrentLogo(logoUrl)
    }
  }, [config?.customLauncherLogo])

  const NAV_ITEMS = [
    { id: 'java',      label: t('nav_java', lang),      icon: javaLogoUrl },
    { id: 'bedrock',   label: t('nav_bedrock', lang),   icon: bedrockLogoUrl },
    { id: 'preview',   label: t('nav_preview', lang),   icon: previewLogoUrl,   badge: 'BETA' },
    { id: 'education', label: t('nav_education', lang), icon: educationLogoUrl },
    { id: 'modpacks',  label: t('nav_modpacks', lang),  icon: javaLogoUrl }
  ]

  return (
    <div style={{
      width: 200,
      background: 'var(--sidebar-bg)',
      borderRight: '1px solid var(--border)',
      display: 'flex',
      flexDirection: 'column',
      flexShrink: 0,
      overflow: 'hidden'
    }}>
      {/* Logo */}
      <div style={{ padding: '14px 16px 10px', display: 'flex', alignItems: 'center', gap: 10, borderBottom: '1px solid var(--border)' }}>
        <img src={currentLogo} alt="MCL" style={{ width: 26, height: 26, imageRendering: 'pixelated' }} />
        <span className="mc-font" style={{ fontSize: 11, color: 'var(--text)', letterSpacing: '0.06em' }}>MULTICOLOR</span>
      </div>

      {/* Nav items */}
      <nav style={{ flex: 1, padding: '8px 0' }}>
        {NAV_ITEMS.map(item => {
          const active = currentSection === item.id
          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '9px 14px',
                background: active ? 'var(--surface2)' : 'transparent',
                border: 'none',
                borderLeft: `3px solid ${active ? 'var(--accent)' : 'transparent'}`,
                color: active ? 'var(--text)' : 'var(--text-muted)',
                cursor: 'pointer',
                fontSize: 13,
                fontFamily: 'inherit',
                textAlign: 'left',
                transition: 'background 0.12s, color 0.12s',
                marginBottom: 2
              }}
              onMouseEnter={e => {
                if (!active) {
                  ;(e.currentTarget as HTMLElement).style.background = 'var(--surface)'
                  ;(e.currentTarget as HTMLElement).style.color = 'var(--text)'
                }
              }}
              onMouseLeave={e => {
                if (!active) {
                  ;(e.currentTarget as HTMLElement).style.background = 'transparent'
                  ;(e.currentTarget as HTMLElement).style.color = 'var(--text-muted)'
                }
              }}
            >
              <img src={item.icon} alt="" style={{ width: 18, height: 18, imageRendering: 'pixelated', flexShrink: 0 }} />
              <span style={{ flex: 1, fontWeight: active ? 600 : 400 }}>{item.label}</span>
              {item.badge && (
                <span style={{
                  fontSize: 9, fontWeight: 700, padding: '1px 5px',
                  background: 'var(--accent)', color: '#fff', borderRadius: 3,
                  letterSpacing: '0.05em'
                }}>
                  {item.badge}
                </span>
              )}
            </button>
          )
        })}
      </nav>

      {/* Settings at bottom */}
      <div style={{ borderTop: '1px solid var(--border)', padding: '8px 0' }}>
        <button
          onClick={() => onNavigate('settings')}
          style={{
            width: '100%', display: 'flex', alignItems: 'center', gap: 10,
            padding: '9px 14px', background: currentSection === 'settings' ? 'var(--surface2)' : 'transparent',
            border: 'none', borderLeft: `3px solid ${currentSection === 'settings' ? 'var(--accent)' : 'transparent'}`,
            color: currentSection === 'settings' ? 'var(--text)' : 'var(--text-muted)',
            cursor: 'pointer', fontSize: 13, fontFamily: 'inherit', textAlign: 'left', transition: 'background 0.12s'
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style={{ flexShrink: 0 }}>
            <path d="M12 15.5A3.5 3.5 0 0 1 8.5 12 3.5 3.5 0 0 1 12 8.5a3.5 3.5 0 0 1 3.5 3.5 3.5 3.5 0 0 1-3.5 3.5m7.43-2.92c.04-.32.07-.64.07-.97 0-.33-.03-.66-.07-1l2.14-1.63c.19-.15.24-.42.12-.64l-2.03-3.5c-.12-.22-.39-.3-.61-.22l-2.49 1.01c-.52-.4-1.08-.73-1.69-.98l-.38-2.65C14.46 2.18 14.25 2 14 2h-4c-.25 0-.46.18-.49.42l-.38 2.65c-.61.25-1.17.59-1.69.98L5.02 5.04c-.22-.08-.49 0-.61.22l-2.03 3.5c-.13.22-.07.49.12.64l2.14 1.63c-.04.34-.07.67-.07 1 0 .33.03.65.07.97l-2.14 1.66c-.19.15-.24.42-.12.64l2.03 3.5c.12.22.39.3.61.22l2.49-1c.52.4 1.08.73 1.69.98l.38 2.65c.03.24.24.42.49.42h4c.25 0 .46-.18.49-.42l.38-2.65c.61-.25 1.17-.58 1.69-.98l2.49 1c.23.09.49 0 .61-.22l2.03-3.5c.12-.22.07-.49-.12-.64l-2.14-1.66z"/>
          </svg>
          {t('nav_settings', lang)}
        </button>
      </div>
    </div>
  )
}
