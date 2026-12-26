import { useState, useEffect, useRef } from 'react'
import type { JavaInstance, Account } from '../../../../shared/types'
import InstanceCard from './InstanceCard'
import CreateInstanceModal from './CreateInstanceModal'
import CoverArt from '../../components/CoverArt'

export default function JavaSection() {
  const [instances, setInstances] = useState<JavaInstance[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)
  const [search, setSearch] = useState('')
  const [runningIds, setRunningIds] = useState<Set<string>>(new Set())
  const [activeAccount, setActiveAccount] = useState<Account | null>(null)
  const [hasAccount, setHasAccount] = useState(true)

  // Console state: { instanceId -> lines[] }, visible instanceId
  const [consoleLogs, setConsoleLogs] = useState<Record<string, string[]>>({})
  const [visibleConsole, setVisibleConsole] = useState<string | null>(null)
  const consoleRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    loadInstances()
    checkAccount()

    // Listen for game output
    const offOutput = window.api.onLaunchOutput((data) => {
      setConsoleLogs(prev => {
        const lines = [...(prev[data.instanceId] || []), data.line]
        return { ...prev, [data.instanceId]: lines.slice(-500) }
      })
      // Auto-scroll console
      setTimeout(() => {
        if (consoleRef.current) consoleRef.current.scrollTop = consoleRef.current.scrollHeight
      }, 10)
    })

    // Listen for game exit → re-enable Play button
    const offExit = window.api.onLaunchExit((data) => {
      setRunningIds(prev => {
        const next = new Set(prev)
        next.delete(data.instanceId)
        return next
      })
    })

    // Listen for crash — always mark as stopped and show crash banner
    const offCrash = window.api.onLaunchCrash((data) => {
      setRunningIds(prev => {
        const next = new Set(prev)
        next.delete(data.instanceId)
        return next
      })
      // Show the console for the crashed instance so user can see what happened
      // (Main process already appends '--- GAME CRASHED ---' via sendOutput/event:launch-output)
      setVisibleConsole(data.instanceId)
    })

    return () => { offOutput(); offExit(); offCrash() }
  }, [])

  async function checkAccount() {
    const res = await window.api.accountsList()
    if (res.success) {
      const { accounts, activeAccountId } = res.data as { accounts: Account[]; activeAccountId: string | null }
      const active = accounts.find(a => a.id === activeAccountId) || null
      setActiveAccount(active)
      setHasAccount(accounts.length > 0)
    }
  }

  async function loadInstances() {
    setLoading(true)
    const res = await window.api.instanceList()
    if (res.success) setInstances(res.data as JavaInstance[])
    setLoading(false)
  }

  async function handleLaunch(id: string) {
    // For cracked mode, allow launch without account
    if (!hasAccount) {
      if (!confirm('No account configured. Launch in offline mode?')) return
    }
    if (runningIds.has(id)) {
      // Already running, don't allow duplicate launch
      return
    }
    setRunningIds(prev => new Set(prev).add(id))
    setConsoleLogs(prev => ({ ...prev, [id]: [] }))
    setVisibleConsole(id)
    const res = await window.api.instanceLaunch(id)
    if (!res.success) {
      setRunningIds(prev => { const n = new Set(prev); n.delete(id); return n })
      alert(`Launch failed: ${res.error}`)
    }
  }

  async function handleStop(id: string) {
    await window.api.instanceKill(id)
    setRunningIds(prev => { const n = new Set(prev); n.delete(id); return n })
  }

  async function handleDelete(id: string) {
    if (!confirm('Delete this instance?')) return
    await window.api.instanceDelete(id)
    loadInstances()
  }

  async function handleUninstall(id: string) {
    if (!confirm('Uninstall this instance? This will remove all files.')) return
    await window.api.instanceDelete(id)
    loadInstances()
  }

  function toggleConsole(id: string) {
    setVisibleConsole(prev => prev === id ? null : id)
  }

  const filtered = instances.filter(i =>
    i.name.toLowerCase().includes(search.toLowerCase())
  )

  const consoleLines = visibleConsole ? consoleLogs[visibleConsole] || [] : []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <CoverArt edition="java" />

      {/* No account warning */}
      {!hasAccount && (
        <div style={{ margin: '8px 16px 0', padding: '10px 14px', background: 'rgba(255,165,0,0.15)', border: '1px solid rgba(255,165,0,0.4)', borderRadius: 6, fontSize: 13, color: '#fa0' }}>
          <strong>Offline Mode:</strong> No account configured. Launch in offline mode (cracked) or add an account in Settings.
        </div>
      )}

      {/* Active account badge */}
      {activeAccount && (
        <div style={{ margin: '8px 16px 0', padding: '6px 12px', background: 'var(--bg-tertiary)', borderRadius: 6, fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 22, height: 22, borderRadius: 4, overflow: 'hidden', background: 'var(--surface2)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--border)' }}>
            <img
              src={activeAccount.type === 'microsoft' ? `https://minotar.net/helm/${activeAccount.username}/36.png` : `https://ely.by/services/skins-system/helm/${activeAccount.username}/36.png`}
              alt={activeAccount.username}
              style={{ width: '100%', height: '100%', imageRendering: 'pixelated', objectFit: 'cover' }}
              onError={(e) => {
                const target = e.currentTarget
                if (!target.dataset.fallback && activeAccount.type !== 'microsoft') {
                  target.dataset.fallback = 'true'
                  target.src = `https://minotar.net/helm/${activeAccount.username}/36.png`
                } else {
                  target.style.display = 'none'
                }
              }}
            />
          </div>
          <span style={{ fontWeight: 600, color: 'var(--text)' }}>{activeAccount.username}</span>
          <span style={{ opacity: 0.6 }}>({activeAccount.type === 'elyby' ? 'ely.by' : activeAccount.type === 'microsoft' ? 'Microsoft' : 'Offline'})</span>
        </div>
      )}

      {/* Toolbar */}
      <div style={{ display: 'flex', gap: 8, padding: '12px 16px 8px', alignItems: 'center' }}>
        <input
          className="input"
          placeholder="Search instances..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          style={{ flex: 1, maxWidth: 280 }}
        />
        <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
          New Instance
        </button>
      </div>

      {/* Main content: instance list + console */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        {/* Instance grid */}
        <div style={{ flex: 1, overflow: 'auto', padding: '0 16px 16px' }}>
          {loading ? (
            <div style={{ color: 'var(--text-secondary)', padding: 20, textAlign: 'center' }}>Loading instances...</div>
          ) : filtered.length === 0 ? (
            <div style={{ color: 'var(--text-secondary)', padding: 40, textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
              <div>{instances.length === 0 ? 'No instances yet. Click "New Instance" to create one.' : 'No instances match your search.'}</div>
              {instances.length === 0 && (
                <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
                  + New Instance
                </button>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {filtered.map(inst => (
                <InstanceCard
                  key={inst.id}
                  instance={inst}
                  isRunning={runningIds.has(inst.id)}
                  hasAccount={hasAccount}
                  consoleVisible={visibleConsole === inst.id}
                  onPlay={() => handleLaunch(inst.id)}
                  onStop={() => handleStop(inst.id)}
                  onDelete={() => handleDelete(inst.id)}
                  onToggleConsole={() => toggleConsole(inst.id)}
                  onRefresh={loadInstances}
                />
              ))}
            </div>
          )}
        </div>

        {/* Console panel */}
        {visibleConsole && (
          <div style={{
            width: 420, borderLeft: '1px solid var(--border)',
            display: 'flex', flexDirection: 'column', background: '#0d0d0d'
          }}>
            <div style={{
              padding: '8px 12px', borderBottom: '1px solid var(--border)',
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              background: 'var(--bg-secondary)', flexShrink: 0
            }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                Console — {instances.find(i => i.id === visibleConsole)?.name || visibleConsole}
              </span>
              <button
                onClick={() => setVisibleConsole(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', fontSize: 16, padding: '0 4px' }}
                title="Hide console (can reopen via instance button)"
              >
                ×
              </button>
            </div>
            <div
              ref={consoleRef}
              style={{
                flex: 1, overflow: 'auto', padding: '8px 10px',
                fontFamily: 'Courier New, monospace', fontSize: 11,
                lineHeight: 1.5, color: '#b0b0b0', whiteSpace: 'pre-wrap', wordBreak: 'break-all'
              }}
            >
              {consoleLines.length === 0
                ? <span style={{ color: '#555' }}>Waiting for output...</span>
                : consoleLines.map((l, i) => (
                  <div key={i} style={{ color: l.includes('ERROR') || l.includes('FATAL') ? '#ff6b6b' : l.includes('WARN') ? '#ffa94d' : '#b0b0b0' }}>
                    {l}
                  </div>
                ))
              }
            </div>
            <div style={{ padding: '6px 10px', borderTop: '1px solid var(--border)', flexShrink: 0 }}>
              <button
                className="btn btn-sm btn-secondary"
                onClick={() => setConsoleLogs(prev => ({ ...prev, [visibleConsole]: [] }))}
                style={{ fontSize: 11 }}
              >
                Clear
              </button>
            </div>
          </div>
        )}
      </div>

      {showCreate && (
        <CreateInstanceModal
          isOpen={showCreate}
          onClose={() => setShowCreate(false)}
          onCreate={() => { setShowCreate(false); loadInstances() }}
        />
      )}
    </div>
  )
}
