import type { ModInfo } from '../../../shared/types'

function formatDownloads(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`
  return String(n)
}

interface ModCardProps {
  mod: ModInfo
  onSelect: () => void
  onInstall: () => void
  installing: boolean
}

export default function ModCard({ mod, onSelect, onInstall, installing }: ModCardProps) {
  return (
    <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8, transition: 'border-color 0.15s', cursor: 'pointer' }}
      onClick={onSelect}
      onMouseEnter={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--accent)'}
      onMouseLeave={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--border)'}
    >
      {/* Top */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        {mod.icon ? (
          <img src={mod.icon} alt="" style={{ width: 40, height: 40, borderRadius: 6, flexShrink: 0, objectFit: 'cover' }}
            onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />
        ) : (
          <div style={{ width: 40, height: 40, background: 'var(--surface2)', borderRadius: 6, flexShrink: 0 }} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{mod.name}</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>by {mod.author}</div>
        </div>
      </div>

      {/* Description */}
      <p style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5,
        display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
        {mod.description}
      </p>

      {/* Footer */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto' }}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            {formatDownloads(mod.downloads)} downloads
          </span>
          <span className="tag" style={{ fontSize: 9, background: mod.source === 'curseforge' ? '#f1643622' : '#1bd96a22', color: mod.source === 'curseforge' ? '#f16436' : '#1bd96a' }}>
            {mod.source === 'curseforge' ? 'CurseForge' : 'Modrinth'}
          </span>
        </div>
        <button className="btn btn-sm" onClick={(e) => { e.stopPropagation(); onInstall() }} disabled={installing} style={{ fontSize: 11, padding: '4px 10px' }}>
          {installing ? 'Installing...' : 'Install'}
        </button>
      </div>
    </div>
  )
}
