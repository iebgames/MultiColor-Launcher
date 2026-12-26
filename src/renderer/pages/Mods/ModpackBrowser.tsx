import { useState, useEffect } from 'react'
import Modal from '../../components/Modal'
import type { ModInfo } from '../../../shared/types'

export default function ModpackBrowser() {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<ModInfo[]>([])
  const [loading, setLoading] = useState(false)
  const [selectedModpack, setSelectedModpack] = useState<ModInfo | null>(null)
  const [selectedVersion, setSelectedVersion] = useState<string | null>(null)
  const [versions, setVersions] = useState<any[]>([])
  const [modpackName, setModpackName] = useState('')
  const [installing, setInstalling] = useState(false)
  const [installMsg, setInstallMsg] = useState<string | null>(null)

  // Load popular modpacks on mount
  useEffect(() => {
    loadPopularModpacks()
  }, [])

  const loadPopularModpacks = async () => {
    setLoading(true)
    try {
      const res = await window.api.modSearch({
        query: '',
        projectType: 'modpack',
        mcVersion: '',
        loader: '',
        offset: 0,
        limit: 20
      })
      if (res.success && res.data) {
        setResults(res.data.hits)
      }
    } catch (e) {
      console.error('Failed to load popular modpacks:', e)
    } finally {
      setLoading(false)
    }
  }

  const searchModpacks = async () => {
    if (!query.trim()) return
    setLoading(true)
    try {
      const res = await window.api.modSearch({
        query,
        projectType: 'modpack',
        mcVersion: '',
        loader: '',
        offset: 0,
        limit: 20
      })
      if (res.success && res.data) {
        setResults(res.data.hits)
      }
    } catch (e) {
      console.error('Failed to search modpacks:', e)
    } finally {
      setLoading(false)
    }
  }

  const handleSelectModpack = async (modpack: ModInfo) => {
    setSelectedModpack(modpack)
    setLoading(true)
    try {
      console.log('Fetching versions for modpack:', modpack.id, modpack.title || modpack.name)
      // Try with empty parameters first to get all versions
      const res = await window.api.modGetVersions(modpack.id, 'modrinth', '', '')
      console.log('Versions response:', res)
      const versionList = res.data || []
      console.log('Version list:', versionList, 'Length:', versionList.length)

      if (versionList.length === 0) {
        console.warn('No versions found with empty params, trying without filtering')
        // Try with the actual Minecraft version
        const mcVersion = '1.20.1' // Default to a common version
        const altRes = await window.api.modGetVersions(modpack.id, 'modrinth', mcVersion, '')
        const altList = altRes.data || []
        console.log('Alternative version list:', altList)
        setVersions(altList)
        if (altList.length > 0) {
          setSelectedVersion(altList[0].id)
        }
      } else {
        setVersions(versionList)
        if (versionList.length > 0) {
          setSelectedVersion(versionList[0].id)
        }
      }
    } catch (e) {
      console.error('Failed to get versions:', e)
      alert('Failed to load modpack versions. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const handleInstall = async () => {
    if (!selectedModpack || !selectedVersion || !modpackName.trim()) {
      alert('Please select a modpack, version, and enter a name for the new instance.')
      return
    }

    setInstalling(true)
    setInstallMsg('Installing modpack and creating instance...')

    try {
      const res = await window.api.modInstallModpack(selectedModpack.id, selectedVersion, modpackName.trim())
      if (res.success) {
        setInstallMsg(`Modpack installed successfully! New instance ID: ${res.data}`)
        // Navigate to the new instance
        setTimeout(() => {
          window.location.hash = `/mods/${res.data}`
        }, 2000)
      } else {
        setInstallMsg(`Failed to install: ${res.error}`)
      }
    } catch (e) {
      setInstallMsg(`Installation error: ${e}`)
    } finally {
      setInstalling(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '20px' }}>
      <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 16 }}>Modpack Browser</h2>
      
      {/* Search */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        <input
          className="input"
          style={{ flex: 1, fontSize: 14 }}
          placeholder="Search modpacks on Modrinth..."
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') searchModpacks() }}
        />
        <button className="btn" onClick={searchModpacks} disabled={loading}>
          {loading ? 'Searching...' : 'Search'}
        </button>
      </div>

      {/* Results */}
      {results.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12, marginBottom: 20 }}>
          {results.map(modpack => (
            <div
              key={modpack.id}
              className="card"
              style={{
                padding: '16px',
                cursor: 'pointer',
                border: selectedModpack?.id === modpack.id ? '2px solid var(--accent)' : '1px solid var(--border)',
                transition: 'all 0.15s'
              }}
              onClick={() => handleSelectModpack(modpack)}
            >
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>{modpack.title || modpack.name}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>
                by {modpack.author}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {modpack.description}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Installation */}
      {selectedModpack && (
        <div className="card" style={{ padding: '20px', maxWidth: 600 }}>
          <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>Install Modpack</h3>
          
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Selected Modpack:</label>
            <div style={{ padding: '12px', background: 'var(--surface2)', borderRadius: 6 }}>
              <strong>{selectedModpack.title || selectedModpack.name}</strong> by {selectedModpack.author}
            </div>
          </div>

          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Version:</label>
            <select
              className="input"
              value={selectedVersion || ''}
              onChange={e => setSelectedVersion(e.target.value)}
              disabled={loading}
            >
              <option value="">Select a version...</option>
              {versions.map((v: any) => (
                <option key={v.id} value={v.id}>
                  {v.versionNumber || v.version_number || v.name || v.id}
                </option>
              ))}
            </select>
          </div>

          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Instance Name:</label>
            <input
              className="input"
              value={modpackName}
              onChange={e => setModpackName(e.target.value)}
              placeholder="My Modpack Instance"
            />
          </div>

          {installMsg && (
            <div className={`banner ${installMsg.includes('Failed') ? 'banner-error' : 'banner-success'}`} style={{ marginBottom: 16, fontSize: 13 }}>
              {installMsg}
            </div>
          )}

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn"
              onClick={handleInstall}
              disabled={installing || !selectedVersion || !modpackName.trim()}
            >
              {installing ? 'Installing...' : 'Install Modpack'}
            </button>
            <button
              className="btn btn-secondary"
              onClick={() => { setSelectedModpack(null); setSelectedVersion(null); setModpackName('') }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Instructions */}
      <div className="card" style={{ padding: '16px', marginTop: 20 }}>
        <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>How Modpacks Work</h3>
        <ul style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.6, paddingLeft: 20 }}>
          <li>Search for modpacks on Modrinth (CurseForge modpacks are not supported due to API limitations)</li>
          <li>Select a modpack and version to install</li>
          <li>The launcher will create a new instance with the modpack's mods, shaders, and resource packs</li>
          <li>All files are automatically extracted to the correct directories</li>
          <li>Each modpack becomes a separate instance with its own configuration</li>
        </ul>
      </div>
    </div>
  )
}
