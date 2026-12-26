import { useState, useEffect } from 'react'
import CoverArt from '../../components/CoverArt'
import type { EditionType } from '../../../shared/types'

interface BedrockStatus {
  installed: boolean
  contentPath: string | null
  bypassInstalled: boolean
}

interface BedrockSectionBaseProps {
  edition: EditionType
  label: string
  isBeta?: boolean
  isExperimental?: boolean
}

export function BedrockSectionBase({ edition, label, isBeta, isExperimental }: BedrockSectionBaseProps) {
  const [status, setStatus] = useState<BedrockStatus | null>(null)
  const [versions, setVersions] = useState<unknown[]>([])
  const [loadingStatus, setLoadingStatus] = useState(true)
  const [loadingAction, setLoadingAction] = useState(false)
  const [downloadingVersion, setDownloadingVersion] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [showOlderVersions, setShowOlderVersions] = useState(false)
  const [showLegacyBetaVersions, setShowLegacyBetaVersions] = useState(false)
  const [isMicrosoftAccount, setIsMicrosoftAccount] = useState(false)

  const refresh = () => {
    setLoadingStatus(true)
    window.api.bedrockStatus(edition).then(res => {
      if (res.success && res.data) setStatus(res.data)
      setLoadingStatus(false)
    })
    window.api.configGet().then(res => {
      if (res.success && res.data) {
        const cfg = res.data as { auth?: { type?: string } }
        setIsMicrosoftAccount(cfg.auth?.type === 'microsoft')
      }
    }).catch(() => {})
  }

  useEffect(() => {
    refresh()
    loadVersions()
  }, [edition, showOlderVersions, showLegacyBetaVersions])

  const loadVersions = () => {
    window.api.bedrockVersionList(showOlderVersions, showLegacyBetaVersions).then(res => {
      if (res.success && res.data) {
        const filtered = (res.data as { type: string }[]).filter(v =>
          edition === 'preview' ? v.type === 'preview' : v.type === 'release'
        )
        setVersions(filtered)
      }
    })
  }

  const handleInstallBypass = async () => {
    setLoadingAction(true); setError(null); setSuccess(null)
    const res = await window.api.bedrockInstallBypass(edition)
    if (res.success) { setSuccess('Bypass installed successfully!'); refresh() }
    else setError(res.error || 'Installation failed')
    setLoadingAction(false)
  }

  const handleInstallBypassScript = async () => {
    setLoadingAction(true); setError(null); setSuccess(null)
    const res = await window.api.bedrockInstallBypassScript(edition)
    if (res.success) { setSuccess('Bypass installed successfully using script method!'); refresh() }
    else setError(res.error || 'Installation failed')
    setLoadingAction(false)
  }

  const handleRemoveBypass = async () => {
    if (!confirm('Remove bypass? The game will revert to Trial mode.')) return
    setLoadingAction(true); setError(null); setSuccess(null)
    const res = await window.api.bedrockRemoveBypass(edition)
    if (res.success) { setSuccess('Bypass removed.'); refresh() }
    else setError(res.error || 'Removal failed')
    setLoadingAction(false)
  }

  const handleLaunch = async () => {
    setError(null)
    const res = await window.api.bedrockLaunch(edition)
    if (!res.success) setError(res.error || 'Launch failed')
  }

  const handleDeleteInstallation = async () => {
    if (!confirm(`Delete ${label} installation? This will remove the game files and uninstall the app. This action cannot be undone.`)) return
    setLoadingAction(true); setError(null); setSuccess(null)
    const res = await window.api.bedrockDeleteInstallation(edition)
    if (res.success) {
      setSuccess(`${label} installation deleted successfully.`)
      refresh()
    } else {
      setError(res.error || 'Deletion failed')
    }
    setLoadingAction(false)
  }

  const handleDownloadVersion = async (version: { name: string; type: string; downloadUrls: string[] }) => {
    if (!confirm(`Download and install ${version.name}? This will replace your current installation.`)) return
    setDownloadingVersion(version.name)
    setError(null)
    setSuccess(null)
    const res = await window.api.bedrockDownloadInstall(edition, version)
    if (res.success) {
      setSuccess(`Successfully installed ${version.name}. Please wait a moment for installation to complete, then click Refresh.`)
      // Don't refresh immediately - let the installation complete
      setTimeout(() => refresh(), 5000) // Auto refresh after 5 seconds
    } else {
      setError(res.error || 'Download/install failed')
    }
    setDownloadingVersion(null)
  }

  const handleAutoDownload = async () => {
    if (!versions.length) return
    const latestVersion = versions[0] as { name: string; type: string; downloadUrls: string[] }
    await handleDownloadVersion(latestVersion)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <CoverArt edition={edition} />

      <div style={{ flex: 1, overflow: 'auto', padding: '20px' }}>
        {/* Labels */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 16, alignItems: 'center' }}>
          {isBeta && <span className="tag tag-accent" style={{ fontSize: 11, fontWeight: 700 }}>BETA</span>}
          {isExperimental && (
            <span className="tag tag-danger" style={{ fontSize: 11, fontWeight: 700 }}>EXPERIMENTAL</span>
          )}
        </div>

        {isExperimental && (
          <div className="banner banner-warning" style={{ marginBottom: 16, fontSize: 13 }}>
            Education Edition bypass is experimental. The same winmm.dll method is attempted but may not work depending on how EE is installed.
          </div>
        )}

        {/* Microsoft Account Notice */}
        {isMicrosoftAccount ? (
          <div className="banner banner-success" style={{ marginBottom: 16, fontSize: 13 }}>
            Signed in with Microsoft account. {label} can be launched officially without bypass.
          </div>
        ) : (
          <div className="banner banner-info" style={{ marginBottom: 16, fontSize: 13 }}>
            You can launch {label} directly (if owned via Microsoft/Xbox) or sign in with your Microsoft account in Settings &gt; Accounts. Note: the legacy bypass may be patched.
          </div>
        )}

        {/* Status card */}
        <div className="card" style={{ marginBottom: 16 }}>
          {loadingStatus ? (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}><div className="spinner" /><span style={{ color: 'var(--text-muted)' }}>Checking installation...</span></div>
          ) : status ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', gap: 16 }}>
                {/* Game installed */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ width: 10, height: 10, borderRadius: '50%', background: status.installed ? 'var(--success)' : 'var(--danger)', flexShrink: 0 }} />
                  <span style={{ fontSize: 13 }}>{status.installed ? 'Game installed' : 'Game not found'}</span>
                </div>
                {/* Bypass */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ width: 10, height: 10, borderRadius: '50%', background: status.bypassInstalled ? 'var(--success)' : 'var(--text-muted)', flexShrink: 0 }} />
                  <span style={{ fontSize: 13 }}>{status.bypassInstalled ? 'Bypass active' : 'Bypass not installed'}</span>
                </div>
              </div>
              {status.contentPath && (
                <span style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'monospace' }}>{status.contentPath}</span>
              )}
              {!status.installed && (
                <div className="banner banner-info" style={{ fontSize: 12 }}>
                  <div style={{ marginBottom: 8 }}>Install {label} via the Xbox App and run it once, or download automatically below.</div>
                  {versions.length > 0 && (
                    <button 
                      className="btn btn-sm btn-primary" 
                      onClick={handleAutoDownload}
                      disabled={downloadingVersion !== null}
                      style={{ marginTop: 8 }}
                    >
                      {downloadingVersion ? 'Downloading...' : `Auto-Download Latest ${label}`}
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* Error / Success */}
        {error && <div className="banner banner-error" style={{ marginBottom: 12, fontSize: 13 }}>{error}</div>}
        {success && <div className="banner banner-success" style={{ marginBottom: 12, fontSize: 13 }}>{success}</div>}

        {/* Action buttons */}
        <div style={{ display: 'flex', gap: 10, marginBottom: 24, flexWrap: 'wrap' }}>
          {status && !status.bypassInstalled && (
            <>
              <button className="btn" onClick={handleInstallBypass} disabled={loadingAction || !status.installed}>
                {loadingAction ? 'Installing...' : 'Install Bypass'}
              </button>
              <button className="btn btn-secondary" onClick={handleInstallBypassScript} disabled={loadingAction || !status.installed}>
                {loadingAction ? 'Installing...' : 'Install (Script Method)'}
              </button>
            </>
          )}
          {status?.bypassInstalled && (
            <>
              <button className="btn btn-danger" onClick={handleRemoveBypass} disabled={loadingAction}>Remove Bypass</button>
              <button className="btn" onClick={handleInstallBypass} disabled={loadingAction} style={{ background: 'var(--success)' }}>Reinstall</button>
              <button className="btn btn-secondary" onClick={handleInstallBypassScript} disabled={loadingAction}>Reinstall (Script)</button>
            </>
          )}
          <button className="btn btn-secondary" onClick={handleLaunch} disabled={loadingAction}>
            Launch {label}
          </button>
          <button className="btn btn-ghost" onClick={refresh}>Refresh</button>
          {status?.installed && (
            <button className="btn btn-danger" onClick={handleDeleteInstallation} disabled={loadingAction}>
              Delete Installation
            </button>
          )}
        </div>

        {/* Version list */}
        {versions.length > 0 && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 12 }}>
              <h3 style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>Available Versions</h3>
              {/* Checkboxes for version filtering */}
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={showOlderVersions}
                  onChange={(e) => setShowOlderVersions(e.target.checked)}
                  style={{ cursor: 'pointer' }}
                />
                Show older versions
              </label>
              {edition === 'preview' && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={showLegacyBetaVersions}
                    onChange={(e) => setShowLegacyBetaVersions(e.target.checked)}
                    style={{ cursor: 'pointer' }}
                  />
                  Show legacy beta versions
                </label>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {(versions as { name: string; type: string; downloadUrls: string[] }[]).map(v => (
                <div key={v.name} className="card" style={{ padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <span style={{ fontWeight: 500, fontSize: 13 }}>{v.name}</span>
                    <span className="tag" style={{ marginLeft: 8, fontSize: 10 }}>{v.type}</span>
                  </div>
                  <button 
                    className="btn btn-sm btn-secondary" 
                    onClick={() => handleDownloadVersion(v)}
                    disabled={downloadingVersion !== null}
                  >
                    {downloadingVersion === v.name ? 'Installing...' : 'Download'}
                  </button>
                </div>
              ))}
            </div>
            <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 8 }}>
              Click a version to download and install it. This will replace your current installation.
            </p>
          </div>
        )}

        {/* Credits */}
        <div style={{ marginTop: 24, padding: '12px 0', borderTop: '1px solid var(--border)' }}>
          <p style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Bypass powered by <strong>Minecraft-Bedrock-Free</strong> by CoelhoFZ (GPLv3)
          </p>
        </div>
      </div>
    </div>
  )
}
