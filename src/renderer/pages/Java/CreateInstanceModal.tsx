import { useState, useEffect } from 'react'
import Modal from '../../components/Modal'
import type { JavaInstance, MCVersionManifest, LoaderType } from '../../../shared/types'

interface CreateInstanceModalProps {
  isOpen: boolean
  onClose: () => void
  onCreate: (instance: JavaInstance) => void
}

const LOADERS: LoaderType[] = ['vanilla', 'fabric', 'forge', 'neoforge', 'quilt', 'optifine']

export default function CreateInstanceModal({ isOpen, onClose, onCreate }: CreateInstanceModalProps) {
  const [name, setName] = useState('')
  const [manifest, setManifest] = useState<MCVersionManifest | null>(null)
  const [mcVersion, setMcVersion] = useState('')
  const [loader, setLoader] = useState<LoaderType>('vanilla')
  const [loaderVersions, setLoaderVersions] = useState<string[]>([])
  const [loaderVersion, setLoaderVersion] = useState('')
  const [javaRuntimeMajor, setJavaRuntimeMajor] = useState(17)
  const [memMin, setMemMin] = useState(512)
  const [memMax, setMemMax] = useState(2048)
  const [jvmArgs, setJvmArgs] = useState('')
  const [showSnapshots, setShowSnapshots] = useState(false)
  const [loadingVersions, setLoadingVersions] = useState(false)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')

  const resetForm = () => {
    setName('')
    setLoader('vanilla')
    setLoaderVersion('')
    setJavaRuntimeMajor(17)
    setMemMin(512)
    setMemMax(2048)
    setJvmArgs('')
    setError('')
    setLoadingVersions(false)
    setCreating(false)
  }

  useEffect(() => {
    if (!isOpen) return
    // Reset form when modal opens
    resetForm()
    // Force a re-render by updating state
    setTimeout(() => {
      window.api.mcVersionList().then(res => {
        if (res.success && res.data) {
          setManifest(res.data)
          const first = res.data.versions.find(v => v.type === 'release')
          if (first) setMcVersion(first.id)
        }
      })
    }, 100)
  }, [isOpen])

  // Force form reset when modal closes completely
  useEffect(() => {
    if (!isOpen) {
      const timer = setTimeout(() => {
        resetForm()
      }, 300)
      return () => clearTimeout(timer)
    }
  }, [isOpen])

  useEffect(() => {
    if (!mcVersion || loader === 'vanilla') {
      setLoaderVersions([]); setLoaderVersion(''); return
    }
    setLoadingVersions(true)
    const fetchers: Record<string, () => Promise<{ success: boolean; data?: string[] }>> = {
      fabric: () => window.api.mcFabricLoaders(mcVersion),
      forge: () => window.api.mcForgeVersions(mcVersion),
      neoforge: () => window.api.mcNeoforgeVersions(mcVersion),
      quilt: () => window.api.mcQuiltVersions(mcVersion),
      optifine: () => window.api.mcOptiFineVersions(mcVersion)
    }
    ;(fetchers[loader] || fetchers.fabric)().then(res => {
      const versions = res.data || []
      setLoaderVersions(versions)
      setLoaderVersion(versions[0] || '')
      setLoadingVersions(false)
    })
  }, [mcVersion, loader])

  // Auto-select Java based on Minecraft version
  useEffect(() => {
    if (!mcVersion) return
    const parts = mcVersion.replace(/[^0-9.]/g, '').split('.').map(p => parseInt(p, 10))
    const major = parts[0] || 0
    const minor = parts[1] || 0
    const patch = parts[2] || 0

    let recommendedJava = 8
    // Handle both 1.x and x version formats
    if (major >= 26 || (major === 26 && minor >= 1)) {
      recommendedJava = 25
    } else if (major >= 20 || (major === 1 && minor >= 21) || (major === 1 && minor === 20 && patch >= 5)) {
      recommendedJava = 21
    } else if ((major === 1 && minor >= 18) || (major === 1 && minor === 17)) {
      recommendedJava = 17
    } else if (major === 1 && minor >= 11) {
      recommendedJava = 8
    }

    setJavaRuntimeMajor(recommendedJava)
  }, [mcVersion])

  const handleCreate = async () => {
    if (!name.trim()) { setError('Name is required'); return }
    if (!mcVersion) { setError('Select a version'); return }
    setCreating(true); setError('')
    const res = await window.api.instanceCreate({
      name: name.trim(), version: mcVersion, loader, loaderVersion: loaderVersion || undefined,
      javaVersion: 17, // Legacy field, kept for compatibility
      javaRuntimeMajor, // New per-instance runtime selection
      gamePath: '',
      memory: { min: memMin, max: memMax },
      jvmArgs: jvmArgs.split(' ').filter(Boolean),
      mods: [], shaders: [], texturePacks: [], datapacks: []
    })
    setCreating(false)
    if (res.success && res.data) { onCreate(res.data); resetForm() }
    else setError(res.error || 'Failed to create instance')
  }

  const displayVersions = manifest?.versions.filter(v => showSnapshots || v.type === 'release') || []

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="New Instance" width={480}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn" onClick={handleCreate} disabled={creating}>{creating ? 'Creating...' : 'Create'}</button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {error && <div className="banner banner-error" style={{ fontSize: 12 }}>{error}</div>}

        <div className="form-group">
          <label className="form-label">Name</label>
          <input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="My Instance" />
        </div>

        <div className="form-group">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label className="form-label">Minecraft Version</label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)', cursor: 'pointer' }}>
              <input type="checkbox" checked={showSnapshots} onChange={e => setShowSnapshots(e.target.checked)} />
              Show snapshots
            </label>
          </div>
          {/* Latest version quick picks - shown as first items in the dropdown */}
          <select className="input" value={mcVersion} onChange={e => setMcVersion(e.target.value)}>
            {(() => {
              const latestRelease = manifest?.versions.find(v => v.type === 'release')
              const latestSnapshot = manifest?.versions.find(v => v.type === 'snapshot')
              return <>
                {latestRelease && (
                  <option value={latestRelease.id}>Latest Release: {latestRelease.id}</option>
                )}
                {latestSnapshot && (
                  <option value={latestSnapshot.id}>Latest Snapshot: {latestSnapshot.id}</option>
                )}
                {(latestRelease || latestSnapshot) && (
                  <option disabled>──────────────────</option>
                )}
                {displayVersions.map(v => (
                  <option key={v.id} value={v.id}>{v.id}{v.type !== 'release' ? ` (${v.type})` : ''}</option>
                ))}
              </>
            })()}
          </select>
        </div>

        <div className="form-row">
          <div className="form-group" style={{ flex: 1 }}>
            <label className="form-label">Loader</label>
            <select className="input" value={loader} onChange={e => setLoader(e.target.value as LoaderType)}>
              {LOADERS.map(l => <option key={l} value={l}>{l.charAt(0).toUpperCase() + l.slice(1)}</option>)}
            </select>
          </div>
          {loader !== 'vanilla' && (
            <div className="form-group" style={{ flex: 1 }}>
              <label className="form-label">Loader Version</label>
              {loadingVersions ? (
                <select className="input" disabled><option>Loading...</option></select>
              ) : loaderVersions.length > 0 ? (
                <>
                  <select className="input" value={loaderVersion} onChange={e => setLoaderVersion(e.target.value)}>
                    {loaderVersions.map(v => <option key={v} value={v}>{v}</option>)}
                  </select>
                  {loader === 'quilt' && loaderVersion && (() => {
                    const parts = loaderVersion.split('.')
                    const loaderMajor = parseInt(parts[0], 10)
                    const loaderMinor = parseInt(parts[1] || '0', 10)
                    const mcMaj = parseInt(mcVersion.split('.')[0], 10)
                    // For 0.x.y Quilt versions, minor must be >= 26 for MC 24+
                    const isTooOld = !isNaN(mcMaj) && mcMaj >= 24 && loaderMajor === 0 && loaderMinor < 26
                    if (isTooOld) {
                      return <div style={{ fontSize: 11, color: '#f59e0b', marginTop: 4 }}>
                        Quilt {loaderVersion} is too old for MC {mcVersion}. Select 0.26.x or newer.
                      </div>
                    }
                    return null
                  })()}
                </>
              ) : (
                <>
                  <input
                    className="input"
                    value={loaderVersion}
                    onChange={e => setLoaderVersion(e.target.value)}
                    placeholder={`${loader} version not found — enter manually`}
                    style={{ borderColor: loaderVersion ? undefined : '#f59e0b' }}
                  />
                  <div style={{ fontSize: 11, color: '#f59e0b', marginTop: 4 }}>
                    {loader.charAt(0).toUpperCase() + loader.slice(1)} could not be found automatically for MC {mcVersion}. Enter manually or choose another loader.
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        <div className="form-group">
          <label className="form-label">Java Runtime</label>
          <select className="input" value={javaRuntimeMajor} onChange={e => setJavaRuntimeMajor(+e.target.value)}>
            <option value={8}>Java 8 (Legacy)</option>
            <option value={11}>Java 11</option>
            <option value={17}>Java 17 (Recommended)</option>
            <option value={21}>Java 21 (Latest)</option>
            <option value={25}>Java 25 (For 26.1+)</option>
          </select>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
            The launcher will automatically download this Java version if not installed.
          </div>
        </div>

        <div className="form-group">
          <label className="form-label">Memory (MB) — Min: {memMin} / Max: {memMax}</label>
          <div style={{ display: 'flex', gap: 12 }}>
            <div style={{ flex: 1 }}>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Min</span>
              <input type="range" min={256} max={4096} step={256} value={memMin} onChange={e => setMemMin(+e.target.value)} style={{ width: '100%', accentColor: 'var(--accent)' }} />
            </div>
            <div style={{ flex: 1 }}>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Max</span>
              <input type="range" min={512} max={16384} step={512} value={memMax} onChange={e => setMemMax(+e.target.value)} style={{ width: '100%', accentColor: 'var(--accent)' }} />
            </div>
          </div>
        </div>

        <div className="form-group">
          <label className="form-label">JVM Arguments (optional)</label>
          <input className="input" style={{ fontFamily: 'monospace', fontSize: 12 }} value={jvmArgs} onChange={e => setJvmArgs(e.target.value)} placeholder="-XX:+UseG1GC -XX:MaxGCPauseMillis=100" />
        </div>
      </div>
    </Modal>
  )
}
