import logoUrl from '../../../assets/multicolorlogo.png'

export default function TitleBar() {
  return (
    <div style={{
      height: 36,
      background: 'var(--sidebar-bg)',
      borderBottom: '1px solid var(--border)',
      display: 'flex',
      alignItems: 'center',
      padding: '0 12px',
      userSelect: 'none',
      WebkitAppRegion: 'drag' as unknown as undefined,
      flexShrink: 0,
      zIndex: 100
    } as React.CSSProperties}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
        <img src={logoUrl} alt="logo" style={{ width: 18, height: 18, imageRendering: 'pixelated' }} />
        <span className="mc-font" style={{ fontSize: 12, color: 'var(--text-muted)', letterSpacing: '0.1em' }}>
          MultiColor Launcher
        </span>
      </div>
      <div style={{ display: 'flex', gap: 0, WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
        {[
          { label: '─', action: () => window.api.windowMinimize(), color: 'transparent' },
          { label: '□', action: () => window.api.windowMaximize(), color: 'transparent' },
          { label: '✕', action: () => window.api.windowClose(), color: 'transparent', hover: 'var(--danger)' }
        ].map((btn) => (
          <button
            key={btn.label}
            onClick={btn.action}
            style={{
              width: 40, height: 36,
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              fontSize: 12,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              transition: 'background 0.1s, color 0.1s'
            }}
            onMouseEnter={e => {
              ;(e.currentTarget as HTMLButtonElement).style.background = btn.label === '✕' ? 'var(--danger)' : 'var(--surface2)'
              ;(e.currentTarget as HTMLButtonElement).style.color = 'var(--text)'
            }}
            onMouseLeave={e => {
              ;(e.currentTarget as HTMLButtonElement).style.background = 'transparent'
              ;(e.currentTarget as HTMLButtonElement).style.color = 'var(--text-muted)'
            }}
          >
            {btn.label}
          </button>
        ))}
      </div>
    </div>
  )
}
