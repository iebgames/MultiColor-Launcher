import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { JavaInstance } from '../../../../shared/types'

// Built-in icons imported via Vite (same approach as CoverArt.tsx)
import multicolorIcon from '../../../../assets/multicolorlogo.png'
import javaIcon from '../../../../assets/logos/java.png'
import bedrockIcon from '../../../../assets/logos/bedrock.png'
import previewIcon from '../../../../assets/logos/preview.png'
import educationIcon from '../../../../assets/logos/education.png'

// Built-in icon options
const BUILTIN_ICONS = [
  { label: 'MultiColor', key: 'multicolor' },
  { label: 'Java',       key: 'java' },
  { label: 'Bedrock',    key: 'bedrock' },
  { label: 'Preview',    key: 'preview' },
  { label: 'Education',  key: 'education' }
]

const BUILTIN_ICON_MAP: Record<string, string> = {
  multicolor: multicolorIcon,
  java:       javaIcon,
  bedrock:    bedrockIcon,
  preview:    previewIcon,
  education:  educationIcon
}

function getIconSrc(iconUrl?: string): string | undefined {
  if (!iconUrl) return undefined
  if (iconUrl.startsWith('builtin:')) {
    const key = iconUrl.replace('builtin:', '')
    return BUILTIN_ICON_MAP[key]
  }
  return iconUrl // file:// url from picker
}

interface Props {
  instance: JavaInstance
  isRunning: boolean
  hasAccount: boolean
  consoleVisible: boolean
  onPlay: () => void
  onStop: () => void
  onDelete: () => void
  onToggleConsole: () => void
  onRefresh: () => void
}

const LOADER_COLORS: Record<string, string> = {
  vanilla: '#4caf50',
  fabric:  '#c5ae7d',
  forge:   '#c86928',
  neoforge:'#e07b39',
  quilt:   '#9c59d1'
}

export default function InstanceCard({
  instance, isRunning, hasAccount, consoleVisible,
  onPlay, onStop, onDelete, onToggleConsole, onRefresh
}: Props) {
  const navigate = useNavigate()
  const [showIconPicker, setShowIconPicker] = useState(false)
  const [editingName, setEditingName] = useState(false)
  const [editName, setEditName] = useState(instance.name)
  // Track hover state only for the icon area
  const [iconHovered, setIconHovered] = useState(false)

  const iconSrc = getIconSrc(instance.iconUrl)
  const loaderColor = LOADER_COLORS[instance.loader || 'vanilla'] || '#4caf50'

  async function pickIcon(type: 'builtin' | 'file', key?: string) {
    let newIconUrl: string | null = null
    if (type === 'builtin' && key) {
      newIconUrl = `builtin:${key}`
    } else {
      const res = await window.api.pickIcon()
      if (res.success && res.data) newIconUrl = res.data as string
    }
    if (newIconUrl) {
      await window.api.instanceUpdate(instance.id, { iconUrl: newIconUrl })
      onRefresh()
    }
    setShowIconPicker(false)
  }

  async function saveName() {
    const name = editName.trim()
    if (name && name !== instance.name) {
      await window.api.instanceUpdate(instance.id, { name })
      onRefresh()
    }
    setEditingName(false)
  }

  const lastPlayed = instance.lastPlayed
    ? `Last played: ${new Date(instance.lastPlayed).toLocaleDateString()}`
    : 'Last played: Never'

  return (
    <div style={{
      background: 'var(--bg-secondary)',
      borderRadius: 8,
      border: `1px solid ${isRunning ? 'var(--accent)' : 'var(--border)'}`,
      padding: '12px 14px',
      display: 'flex',
      flexDirection: 'column',
      gap: 8,
      transition: 'border-color 0.2s'
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {/* Icon — clickable to open picker, hover overlay ONLY on this element */}
        <div
          style={{
            width: 44, height: 44, borderRadius: 6,
            background: 'var(--bg-tertiary)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', position: 'relative', overflow: 'hidden',
            flexShrink: 0, border: '1px solid var(--border)'
          }}
          onClick={() => setShowIconPicker(!showIconPicker)}
          title="Click to change icon"
          onMouseEnter={() => setIconHovered(true)}
          onMouseLeave={() => setIconHovered(false)}
        >
          {iconSrc ? (
            <img src={iconSrc} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 5 }} />
          ) : (
            <div style={{ width: 24, height: 24, background: loaderColor, borderRadius: 3 }} />
          )}
          {/* Hover overlay: only shown when iconHovered = true */}
          <div style={{
            position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.5)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            opacity: iconHovered ? 1 : 0,
            transition: 'opacity 0.15s', fontSize: 11, color: '#fff', textAlign: 'center',
            pointerEvents: 'none'
          }}>
            Change
          </div>
        </div>

        {/* Instance info */}
        <div style={{ flex: 1, minWidth: 0 }}>
          {editingName ? (
            <input
              className="input"
              value={editName}
              onChange={e => setEditName(e.target.value)}
              onBlur={saveName}
              onKeyDown={e => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape') setEditingName(false) }}
              autoFocus
              style={{ fontSize: 14, fontWeight: 600, padding: '2px 6px', width: '100%' }}
            />
          ) : (
            <div
              style={{ fontSize: 15, fontWeight: 700, cursor: 'pointer', color: 'var(--text-primary)' }}
              onDoubleClick={() => { setEditName(instance.name); setEditingName(true) }}
              title="Double-click to rename"
            >
              {instance.name}
            </div>
          )}
          <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{instance.version}</span>
            <span style={{
              fontSize: 10, padding: '1px 6px', borderRadius: 3, fontWeight: 600,
              background: loaderColor + '33', color: loaderColor, textTransform: 'capitalize'
            }}>
              {instance.loader || 'vanilla'}
            </span>
            {isRunning && (
              <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 3, background: 'rgba(76,175,80,0.2)', color: '#4caf50', fontWeight: 600 }}>
                Running
              </span>
            )}
          </div>
        </div>

        {/* Memory */}
        <div style={{ fontSize: 11, color: 'var(--text-secondary)', textAlign: 'right', flexShrink: 0 }}>
          {(instance.memoryMax || instance.memory?.max || 0)}MB
        </div>
      </div>

      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{lastPlayed}</div>

      {/* Icon picker popup */}
      {showIconPicker && (
        <div style={{
          background: 'var(--bg-tertiary)',
          border: '1px solid var(--border)',
          borderRadius: 8,
          padding: 12,
          display: 'flex',
          flexDirection: 'column',
          gap: 10
        }}>
          <div style={{ fontSize: 11, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: 1 }}>Choose Icon</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {BUILTIN_ICONS.map(icon => (
              <div
                key={icon.key}
                onClick={() => pickIcon('builtin', icon.key)}
                title={icon.label}
                style={{
                  width: 40, height: 40, borderRadius: 6,
                  background: 'var(--bg-secondary)',
                  border: `2px solid ${instance.iconUrl === `builtin:${icon.key}` ? 'var(--accent)' : 'var(--border)'}`,
                  cursor: 'pointer', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}
              >
                <img
                  src={BUILTIN_ICON_MAP[icon.key]}
                  alt={icon.label}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              </div>
            ))}
          </div>
          <button className="btn btn-sm btn-secondary" onClick={() => pickIcon('file')}>
            Browse from PC...
          </button>
          <button className="btn btn-sm" onClick={() => setShowIconPicker(false)}>Cancel</button>
        </div>
      )}

      {/* Action buttons */}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        {isRunning ? (
          <button
            className="btn btn-danger"
            onClick={onStop}
            style={{ minWidth: 90 }}
          >
            Stop
          </button>
        ) : (
          <button
            className="btn btn-primary"
            onClick={onPlay}
            disabled={!hasAccount}
            style={{ minWidth: 90 }}
            title={!hasAccount ? 'Add an account in Settings > Accounts to play' : 'Play'}
          >
            Play
          </button>
        )}

        {/* Console toggle button */}
        <button
          className={`btn btn-sm ${consoleVisible ? 'btn-secondary' : 'btn-secondary'}`}
          onClick={onToggleConsole}
          title={consoleVisible ? 'Hide console' : 'Show console'}
          style={{
            background: consoleVisible ? 'var(--accent)' : undefined,
            color: consoleVisible ? '#fff' : undefined
          }}
        >
          Console
        </button>

        {/* Mods & Shaders Browser button */}
        <button
          className="btn btn-sm btn-secondary"
          onClick={() => navigate(`/mods/${instance.id}`)}
          title="Browse & install Mods, Shaders & Resource Packs"
        >
          Mods & Shaders
        </button>

        <div style={{ flex: 1 }} />

        {/* Edit (rename) */}
        <button
          className="btn btn-sm btn-secondary"
          onClick={() => { setEditName(instance.name); setEditingName(true) }}
          title="Rename instance"
        >
          Rename
        </button>

        <button
          className="btn btn-sm btn-danger"
          onClick={onDelete}
          title="Delete instance"
        >
          Delete
        </button>
      </div>
    </div>
  )
}
