import { useState, useEffect, useCallback } from 'react'
import { useParams } from 'react-router-dom'
import ModCard from './ModCard'
import Modal from '../../components/Modal'
import type { ModInfo, ModVersion, JavaInstance } from '../../../shared/types'

const PROJECT_TYPES = ['mod', 'shader', 'resourcepack', 'datapack', 'world'] as const
type ProjectType = typeof PROJECT_TYPES[number]

const TYPE_LABELS: Record<ProjectType, string> = {
  mod: 'Mods', shader: 'Shaders', resourcepack: 'Texture Packs', datapack: 'Datapacks', world: 'Maps (Worlds)'
}

function renderFormattedBody(raw: string): string {
  if (!raw) return ''
  // Strip unsafe script/style tags and convert YouTube iframes to clickable links
  let text = raw
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[^>]*src=["']([^"']+)["'][^>]*>[\s\S]*?<\/iframe>/gi, '\n[Watch Video]($1)\n')

  // Preserve fenced code blocks before inline markdown transforms
  const codeBlocks: string[] = []
  text = text.replace(/```(?:\w+)?\r?\n([\s\S]*?)```/g, (_m, code) => {
    const idx = codeBlocks.length
    const esc = String(code).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    codeBlocks.push(`<pre style="background:rgba(0,0,0,0.35);padding:10px 12px;border-radius:6px;overflow-x:auto;font-family:monospace;font-size:12px;margin:10px 0;"><code>${esc}</code></pre>`)
    return `@@CODEBLOCK_${idx}@@`
  })

  // Markdown images inside links: [![alt](img)](href)
  text = text.replace(/\[!\[([^\]]*)\]\(([^)]+)\)\]\(([^)]+)\)/g, '<a href="$3" target="_blank" rel="noreferrer"><img src="$2" alt="$1" style="max-width:100%;height:auto;border-radius:6px;vertical-align:middle;margin:4px 2px;" /></a>')
  // Markdown images: ![alt](url)
  text = text.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" style="max-width:100%;height:auto;border-radius:6px;margin:8px 0;" />')
  // Markdown links: [text](url)
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer" style="color:var(--accent);text-decoration:underline;">$1</a>')
  // Inline code
  text = text.replace(/`([^`\n]+)`/g, '<code style="background:rgba(0,0,0,0.28);padding:2px 5px;border-radius:4px;font-family:monospace;font-size:12px;">$1</code>')
  // Horizontal rules
  text = text.replace(/^(?:---+|___+|\*\*\*+)$/gm, '<hr style="border:none;border-top:1px solid var(--border);margin:14px 0;" />')
  // Headings
  text = text.replace(/^### (.+)$/gm, '<h3 style="font-size:15px;font-weight:700;margin:14px 0 6px;">$1</h3>')
  text = text.replace(/^## (.+)$/gm, '<h2 style="font-size:17px;font-weight:700;margin:16px 0 8px;border-bottom:1px solid var(--border);padding-bottom:4px;">$1</h2>')
  text = text.replace(/^# (.+)$/gm, '<h1 style="font-size:20px;font-weight:700;margin:16px 0 8px;">$1</h1>')
  // Bold / Italic
  text = text.replace(/\*\*([^*\n]+)\*\*|__([^_\n]+)__/g, '<strong>$1$2</strong>')
  text = text.replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
  // Blockquotes & lists
  text = text.replace(/^>\s*(.+)$/gm, '<blockquote style="border-left:3px solid var(--accent);padding:4px 12px;margin:6px 0;color:var(--text-muted);background:rgba(255,255,255,0.03);">$1</blockquote>')
  text = text.replace(/^[-*]\s+(.+)$/gm, '<li style="margin-left:18px;margin-bottom:3px;">$1</li>')
  // Simple markdown tables
  text = text.replace(/(?:^\|.+\|\r?\n)+/gm, (block) => {
    const rows = block.trim().split(/\r?\n/).filter(r => !/^\|[\s:-|]+\|$/.test(r))
    const trs = rows.map((r, ri) => {
      const cells = r.replace(/^\||\|$/g, '').split('|').map(c => c.trim())
      const tag = ri === 0 ? 'th' : 'td'
      return `<tr>${cells.map(c => `<${tag} style="border:1px solid var(--border);padding:6px 10px;text-align:left;">${c}</${tag}>`).join('')}</tr>`
    }).join('')
    return `<table style="border-collapse:collapse;width:100%;margin:10px 0;font-size:12px;">${trs}</table>`
  })
  // Style existing HTML imgs/details/summary/links cleanly
  text = text
    .replace(/<img\s+/gi, '<img style="max-width:100%;height:auto;border-radius:6px;" ')
    .replace(/<details>/gi, '<details style="border:1px solid var(--border);border-radius:6px;padding:8px 12px;margin:8px 0;background:var(--surface2);">')
    .replace(/<summary>/gi, '<summary style="cursor:pointer;font-weight:600;">')
    .replace(/\r?\n/g, '<br />')

  codeBlocks.forEach((html, i) => {
    text = text.replace(`@@CODEBLOCK_${i}@@`, html)
  })
  return text
}

export default function ModBrowser() {
  const { instanceId } = useParams<{ instanceId: string }>()
  const [instance, setInstance] = useState<JavaInstance | null>(null)
  const [tab, setTab] = useState<ProjectType>('mod')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<ModInfo[]>([])
  const [total, setTotal] = useState(0)
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(false)
  const [installed, setInstalled] = useState<{ mods: string[]; shaders: string[]; resourcepacks: string[]; datapacks: string[]; worlds?: string[] }>({ mods: [], shaders: [], resourcepacks: [], datapacks: [], worlds: [] })
  const [worlds, setWorlds] = useState<string[]>([])
  const [selectedWorld, setSelectedWorld] = useState<string | null>(null)

  // Version selection modal
  const [versionModal, setVersionModal] = useState<{
    mod: ModInfo; versions: ModVersion[]; notFoundForCurrent: boolean
  } | null>(null)
  const [installing, setInstalling] = useState<string | null>(null)
  const [installingProjectId, setInstallingProjectId] = useState<string | null>(null)
  const [installMsg, setInstallMsg] = useState<string | null>(null)

  // Detail page state
  const [selectedMod, setSelectedMod] = useState<ModInfo | null>(null)
  const [modDetails, setModDetails] = useState<{
    body: string; gallery: { url: string; title?: string; description?: string }[]; categories: string[]; license?: string; sourceUrl?: string
  } | null>(null)
  const [detailVersions, setDetailVersions] = useState<ModVersion[]>([])
  const [detailTab, setDetailTab] = useState<'overview' | 'versions'>('overview')
  const [loadingDetails, setLoadingDetails] = useState(false)
  const [galleryIndex, setGalleryIndex] = useState(0)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [verMcFilter, setVerMcFilter] = useState('')
  const [verLoaderFilter, setVerLoaderFilter] = useState('')

  // Filter checkboxes — default to showing all projects so nothing is hidden
  const [showAllVersions, setShowAllVersions] = useState(true)
  const [allowAllTypes, setAllowAllTypes] = useState(false)

  useEffect(() => {
    if (!instanceId) return
    window.api.instanceList().then(res => {
      const inst = res.data?.find(i => i.id === instanceId)
      if (inst) {
        setInstance(inst)
        void loadWorlds(inst.gamePath)
      }
    })
    refreshInstalled()
  }, [instanceId])

  useEffect(() => {
    if (tab === 'datapack' && instance) {
      void loadWorlds(instance.gamePath)
    }
  }, [tab, instance])

  const loadWorlds = async (gamePath: string) => {
    try {
      const sep = gamePath.includes('\\') ? '\\' : '/'
      const savesPath = `${gamePath}${sep}saves`
      const res = await window.api.listDirectory(savesPath)
      if (res.success && res.data) {
        setWorlds(res.data as string[])
      }
    } catch {
      setWorlds([])
    }
  }

  const getDatapackDir = () => {
    if (!instance || tab !== 'datapack' || !selectedWorld) return undefined
    const sep = instance.gamePath.includes('\\') ? '\\' : '/'
    return `${instance.gamePath}${sep}saves${sep}${selectedWorld}${sep}datapacks`
  }

  const refreshInstalled = useCallback(() => {
    if (!instanceId) return
    window.api.modListInstalled(instanceId).then(res => {
      if (res.success && res.data) {
        const base = res.data as { mods: string[]; shaders: string[]; resourcepacks: string[]; datapacks: string[]; worlds?: string[] }
        if (instance && selectedWorld) {
          const sep = instance.gamePath.includes('\\') ? '\\' : '/'
          const dpDir = `${instance.gamePath}${sep}saves${sep}${selectedWorld}${sep}datapacks`
          window.api.listDirectory(dpDir).then(dpRes => {
            setInstalled({ ...base, datapacks: dpRes.success && dpRes.data ? (dpRes.data as string[]) : [] })
          }).catch(() => setInstalled(base))
        } else {
          setInstalled(base)
        }
      }
    })
  }, [instanceId, instance, selectedWorld])

  useEffect(() => {
    refreshInstalled()
  }, [refreshInstalled])

  const handleUninstall = async (filename: string) => {
    try {
      const targetPath = getDatapackDir()
      const res = await window.api.modUninstall(instanceId, filename, tab, targetPath)
      if (res.success) {
        refreshInstalled()
      }
    } catch (e) {
      console.error('Failed to uninstall:', e)
    }
  }

  const handleToggleMod = async (filename: string) => {
    if (!instanceId) return
    try {
      const targetPath = getDatapackDir()
      const res = await window.api.modToggle(instanceId, filename, tab, targetPath)
      if (res.success) refreshInstalled()
    } catch (e) {
      console.error('Failed to toggle mod:', e)
    }
  }

  const openDetails = async (mod: ModInfo) => {
    setSelectedMod(mod)
    setDetailTab('overview')
    setGalleryIndex(0)
    setLightboxOpen(false)
    setVerMcFilter('')
    setVerLoaderFilter('')
    setModDetails(null)
    setDetailVersions([])
    setLoadingDetails(true)
    try {
      const [detRes, verRes] = await Promise.all([
        window.api.modGetDetails(mod.id, mod.source),
        window.api.modGetVersions(mod.id, mod.source, '', '')
      ])
      if (detRes.success && detRes.data) setModDetails(detRes.data as typeof modDetails)
      if (verRes.success && verRes.data) setDetailVersions(verRes.data)
    } finally {
      setLoadingDetails(false)
    }
  }

  const search = useCallback(async (q: string, type: ProjectType, off: number) => {
    if (!instance) return
    setLoading(true)
    const isModTab = type === 'mod'
    const res = await window.api.modSearch({
      query: q,
      projectType: type === 'world' ? 'world' : (allowAllTypes ? '' : type),
      mcVersion: (showAllVersions || type === 'shader') ? '' : instance.version,
      loader: (isModTab && !showAllVersions && !allowAllTypes && instance.loader !== 'vanilla') ? instance.loader : undefined,
      offset: off, limit: 20
    })
    if (res.success && res.data) {
      if (off === 0) setResults(res.data.hits)
      else setResults(prev => [...prev, ...res.data!.hits])
      setTotal(res.data.total)
    }
    setLoading(false)
  }, [instance, showAllVersions, allowAllTypes])

  useEffect(() => {
    const t = setTimeout(() => { setOffset(0); search(query, tab, 0) }, 350)
    return () => clearTimeout(t)
  }, [query, tab, search, showAllVersions, allowAllTypes])

  const handleInstall = async (mod: ModInfo) => {
    if (!instance || !instanceId) return
    if (tab === 'datapack' && !selectedWorld) {
      alert('Please select a world first to install datapacks.')
      return
    }
    setLoading(true)
    try {
      // Shaders: no MC version or loader check — directly install latest version
      if (tab === 'shader') {
        const allRes = await window.api.modGetVersions(mod.id, mod.source, '', '')
        const allVersions = allRes.data || []
        if (allVersions.length > 0) {
          await doInstall(mod, allVersions[0])
        } else {
          setInstallMsg(`No downloadable versions found for ${mod.name}.`)
        }
        return
      }

      // Mods check MC version + loader; Resource Packs, Datapacks, Maps check MC version only
      const loaderFilter = (tab === 'mod' && instance.loader !== 'vanilla') ? instance.loader : ''
      const res = await window.api.modGetVersions(mod.id, mod.source, instance.version, loaderFilter)
      const compatible = res.data || []
      if (compatible.length > 0) {
        // Automatically install the latest compatible version (and its dependencies)
        await doInstall(mod, compatible[0])
      } else {
        // No compatible version: fetch all versions and let user choose from the full list
        const allRes = await window.api.modGetVersions(mod.id, mod.source, '', '')
        const allVersions = allRes.data || []
        setVersionModal({ mod, versions: allVersions, notFoundForCurrent: true })
      }
    } finally {
      setLoading(false)
    }
  }

  const doInstall = async (mod: ModInfo, version: ModVersion) => {
    if (!instanceId) return
    setInstalling(version.id)
    setInstallingProjectId(mod.id)
    setInstallMsg(`Resolving dependencies for ${mod.name}...`)

    try {
      const effectiveType = tab === 'datapack' ? 'datapack' : mod.projectType
      let deps: ModVersion[] = []
      if (effectiveType === 'mod') {
        // Resolve required dependencies matching instance MC version and loader
        const depsRes = await window.api.modGetDependencies(mod.id, version.id, instance?.version || '', instance?.loader || '', instanceId)
        deps = depsRes.data || []

        for (const dep of deps) {
          if (!dep.downloadUrl) continue
          setInstallMsg(`Installing dependency ${dep.filename}...`)
          await window.api.modInstall(instanceId, '', dep.id, 'mod')
        }
      }

      setInstallMsg(`Installing ${version.filename}...`)
      // For datapacks, pass the selected world's datapacks folder
      const targetPath = getDatapackDir()
      
      const res = await window.api.modInstall(instanceId, mod.id, version.id, effectiveType, targetPath)
      if (res.success) {
        const count = deps.length
        setInstallMsg(`Installed ${mod.name} (${version.filename})${count > 0 ? ` + ${count} dependencies` : ''}`)
        refreshInstalled()
      } else {
        setInstallMsg(`Failed to install: ${res.error}`)
      }
    } catch (e: any) {
      setInstallMsg(`Installation error: ${e?.message || e}`)
    } finally {
      setInstalling(null)
      setInstallingProjectId(null)
      setVersionModal(null)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Header */}
      <div style={{ padding: '12px 20px', borderBottom: '1px solid var(--border)', background: 'var(--surface)', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => window.location.hash = '/java'}
            style={{ padding: '4px 8px', fontSize: 16, lineHeight: 1 }}
            title="Back to Java"
          >
            ×
          </button>
          <span style={{ fontWeight: 600 }}>{instance?.name || 'Instance'}</span>
          <span className="tag" style={{ fontSize: 11 }}>{instance?.version}</span>
          <span className="tag" style={{ fontSize: 11 }}>{instance?.loader}</span>
        </div>
        {/* Tabs */}
        <div style={{ display: 'flex', gap: 0, borderBottom: '1px solid var(--border)', marginBottom: -1 }}>
          {PROJECT_TYPES.map(t => (
            <button key={t} onClick={() => { setTab(t); setSelectedMod(null); setResults([]); setQuery(''); setOffset(0) }}
              style={{
                padding: '7px 16px', background: 'none', border: 'none',
                borderBottom: `2px solid ${tab === t ? 'var(--accent)' : 'transparent'}`,
                color: tab === t ? 'var(--accent)' : 'var(--text-muted)',
                cursor: 'pointer', fontSize: 13, fontFamily: 'inherit', transition: 'all 0.15s'
              }}
            >{TYPE_LABELS[t]}</button>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        {/* Results or Detail View */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {installing && (
            <div className="banner banner-info" style={{ margin: '8px 16px 0', fontSize: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="spinner" style={{ width: 14, height: 14 }} />
              <span>{installMsg || 'Installing...'}</span>
            </div>
          )}
          {!installing && installMsg && <div className="banner banner-success" style={{ margin: '8px 16px 0', fontSize: 12 }}>{installMsg}</div>}

          {selectedMod ? (
            <div style={{ flex: 1, overflow: 'auto', padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <button className="btn btn-secondary btn-sm" onClick={() => setSelectedMod(null)}>Back to list</button>
                <button className="btn btn-primary" disabled={installing !== null} onClick={() => void handleInstall(selectedMod)}>
                  {installing ? 'Installing...' : 'Install Compatible Version'}
                </button>
              </div>

              {/* Cover / Header */}
              <div className="card" style={{ padding: 18, display: 'flex', gap: 16, alignItems: 'center' }}>
                {selectedMod.icon && (
                  <img src={selectedMod.icon} alt="" style={{ width: 72, height: 72, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }} />
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h2 style={{ margin: 0, fontSize: 20 }}>{selectedMod.name}</h2>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                    by {selectedMod.author || 'Unknown'} &middot; {selectedMod.downloads.toLocaleString()} downloads
                    {modDetails?.license ? ` · ${modDetails.license}` : ''}
                  </div>
                  <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 8, marginBottom: 0 }}>{selectedMod.description}</p>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                    {(modDetails?.categories || selectedMod.categories || []).slice(0, 8).map(c => (
                      <span key={c} className="tag" style={{ fontSize: 10 }}>{c}</span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Detail Sub-tabs */}
              <div style={{ display: 'flex', gap: 8, borderBottom: '1px solid var(--border)' }}>
                <button onClick={() => setDetailTab('overview')} style={{
                  padding: '8px 14px', background: 'none', border: 'none', cursor: 'pointer',
                  borderBottom: `2px solid ${detailTab === 'overview' ? 'var(--accent)' : 'transparent'}`,
                  color: detailTab === 'overview' ? 'var(--accent)' : 'var(--text-muted)', fontSize: 13, fontWeight: 600
                }}>Overview & Gallery</button>
                <button onClick={() => setDetailTab('versions')} style={{
                  padding: '8px 14px', background: 'none', border: 'none', cursor: 'pointer',
                  borderBottom: `2px solid ${detailTab === 'versions' ? 'var(--accent)' : 'transparent'}`,
                  color: detailTab === 'versions' ? 'var(--accent)' : 'var(--text-muted)', fontSize: 13, fontWeight: 600
                }}>Versions ({detailVersions.length})</button>
              </div>

              {loadingDetails ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: 32 }}><div className="spinner" /></div>
              ) : detailTab === 'overview' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  {modDetails?.gallery && modDetails.gallery.length > 0 && (() => {
                    const imgs = modDetails.gallery
                    const safeIdx = Math.min(galleryIndex, imgs.length - 1)
                    const currentImg = imgs[safeIdx]
                    return (
                      <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.3)', borderRadius: 8, overflow: 'hidden', height: 280 }}>
                          <img
                            src={currentImg.url}
                            alt={currentImg.title || ''}
                            onClick={() => setLightboxOpen(true)}
                            style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', cursor: 'zoom-in' }}
                          />
                          {imgs.length > 1 && (
                            <>
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => setGalleryIndex((safeIdx - 1 + imgs.length) % imgs.length)}
                                style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.9 }}
                              >
                                &lsaquo;
                              </button>
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => setGalleryIndex((safeIdx + 1) % imgs.length)}
                                style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.9 }}
                              >
                                &rsaquo;
                              </button>
                            </>
                          )}
                          <span style={{ position: 'absolute', bottom: 8, right: 10, background: 'rgba(0,0,0,0.7)', color: '#fff', fontSize: 11, padding: '2px 8px', borderRadius: 4 }}>
                            {safeIdx + 1} / {imgs.length} (Click for fullscreen)
                          </span>
                        </div>
                        {imgs.length > 1 && (
                          <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
                            {imgs.map((g, i) => (
                              <img
                                key={i}
                                src={g.url}
                                alt={g.title || ''}
                                onClick={() => setGalleryIndex(i)}
                                style={{
                                  width: 72, height: 48, objectFit: 'cover', borderRadius: 5, cursor: 'pointer', flexShrink: 0,
                                  border: i === safeIdx ? '2px solid var(--accent)' : '1px solid var(--border)',
                                  opacity: i === safeIdx ? 1 : 0.65
                                }}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })()}
                  <div
                    className="card"
                    style={{ padding: 18, fontSize: 13, lineHeight: 1.65, color: 'var(--text)', overflowWrap: 'anywhere' }}
                    dangerouslySetInnerHTML={{ __html: renderFormattedBody(modDetails?.body || selectedMod.description) }}
                  />
                </div>
              ) : (() => {
                const mcOpts = Array.from(new Set(detailVersions.flatMap(v => v.gameVersions)))
                const loaderOpts = Array.from(new Set(detailVersions.flatMap(v => v.loaders)))
                const filteredVers = detailVersions.filter(v =>
                  (!verMcFilter || v.gameVersions.includes(verMcFilter)) &&
                  (!verLoaderFilter || v.loaders.includes(verLoaderFilter))
                )
                return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <select className="input" style={{ width: 'auto', minWidth: 160, fontSize: 12 }} value={verMcFilter} onChange={e => setVerMcFilter(e.target.value)}>
                      <option value="">All MC Versions</option>
                      {mcOpts.map(mc => <option key={mc} value={mc}>{mc}</option>)}
                    </select>
                    {loaderOpts.length > 0 && (
                      <select className="input" style={{ width: 'auto', minWidth: 140, fontSize: 12 }} value={verLoaderFilter} onChange={e => setVerLoaderFilter(e.target.value)}>
                        <option value="">All Loaders</option>
                        {loaderOpts.map(ld => <option key={ld} value={ld}>{ld}</option>)}
                      </select>
                    )}
                  </div>
                  {filteredVers.map(v => (
                    <div key={v.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px' }}>
                      <div>
                        <span style={{ fontWeight: 600, fontSize: 13 }}>{v.versionNumber}</span>
                        <span className="tag" style={{ marginLeft: 8, fontSize: 10 }}>{v.releaseType}</span>
                        {v.loaders.length > 0 && <span className="tag" style={{ marginLeft: 6, fontSize: 10 }}>{v.loaders.join(', ')}</span>}
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                          MC: {v.gameVersions.slice(0, 5).join(', ') || 'Any'}
                        </div>
                      </div>
                      <button className="btn btn-sm" disabled={installing !== null} onClick={() => void doInstall(selectedMod, v)}>
                        {installing === v.id ? 'Installing...' : 'Install'}
                      </button>
                    </div>
                  ))}
                </div>
                )
              })()}
            </div>
          ) : (
          <>
          {/* World selection for datapacks */}
          {tab === 'datapack' && (
            <div style={{ padding: '10px 16px', flexShrink: 0, borderBottom: '1px solid var(--border)', background: 'var(--surface2)' }}>
              <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 6 }}>Select World:</label>
              {worlds.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '8px 0' }}>
                  No worlds found. Please enter the game and create at least one world to install datapacks.
                </div>
              ) : (
                <select 
                  className="input" 
                  style={{ fontSize: 12 }} 
                  value={selectedWorld || ''} 
                  onChange={e => setSelectedWorld(e.target.value || null)}
                >
                  <option value="">Select a world...</option>
                  {worlds.map(world => (
                    <option key={world} value={world}>{world}</option>
                  ))}
                </select>
              )}
            </div>
          )}
          
          <div style={{ padding: '8px 16px 10px', flexShrink: 0, borderBottom: '1px solid var(--border)' }}>
            <input className="input" style={{ fontSize: 13, marginBottom: 8 }} placeholder={`Search ${TYPE_LABELS[tab].toLowerCase()}...`}
              value={query} onChange={e => setQuery(e.target.value)} />
            <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted)', cursor: 'pointer' }}>
                <input type="checkbox" checked={showAllVersions} onChange={e => setShowAllVersions(e.target.checked)} />
                Show all versions
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted)', cursor: 'pointer' }}>
                <input type="checkbox" checked={allowAllTypes} onChange={e => setAllowAllTypes(e.target.checked)} />
                Allow all content types
              </label>
            </div>
          </div>

          <div style={{ flex: 1, overflow: 'auto', padding: '12px 16px' }}>
            {loading && results.length === 0 ? (
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: 40 }}><div className="spinner" /></div>
            ) : results.length === 0 ? (
              <div className="empty-state"><p>No results found. Try a different search term.</p></div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
                {results.map(mod => (
                  <ModCard key={mod.id} mod={mod} onSelect={() => void openDetails(mod)} onInstall={() => void handleInstall(mod)} installing={installingProjectId === mod.id} />
                ))}
              </div>
            )}
            {results.length < total && !loading && (
              <div style={{ textAlign: 'center', marginTop: 16 }}>
                <button className="btn btn-ghost" onClick={() => { const o = offset + 20; setOffset(o); search(query, tab, o) }}>Load more</button>
              </div>
            )}
          </div>
          </>
          )}
        </div>

        {/* Installed panel */}
        <div style={{ width: 220, borderLeft: '1px solid var(--border)', background: 'var(--surface)', overflow: 'auto', padding: 12, flexShrink: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 10, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Installed</div>
          {(tab === 'mod' ? installed.mods : tab === 'shader' ? installed.shaders : tab === 'datapack' ? installed.datapacks : tab === 'world' ? (installed.worlds || []) : installed.resourcepacks).map(f => {
            const isDeactivated = f.endsWith('.deactivate')
            return (
            <div key={f} style={{ fontSize: 11, padding: '6px 0', borderBottom: '1px solid var(--border)', wordBreak: 'break-all', color: isDeactivated ? 'var(--text-muted)' : 'var(--text)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
              <span style={{ flex: 1, opacity: isDeactivated ? 0.6 : 1, textDecoration: isDeactivated ? 'line-through' : 'none' }}>{f}</span>
              {tab !== 'world' && (
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => void handleToggleMod(f)}
                  style={{ padding: '2px 6px', fontSize: 10, fontWeight: 600, color: isDeactivated ? 'var(--text-muted)' : 'var(--success)' }}
                  title={isDeactivated ? 'Click to enable' : 'Click to disable'}
                >
                  {isDeactivated ? 'OFF' : 'ON'}
                </button>
              )}
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => handleUninstall(f)}
                style={{ padding: '2px 6px', fontSize: 10, color: 'var(--error)' }}
                title="Delete"
              >
                ×
              </button>
            </div>
            )
          })}
        </div>
      </div>

      {/* Fullscreen gallery lightbox */}
      {lightboxOpen && modDetails?.gallery && modDetails.gallery.length > 0 && (() => {
        const imgs = modDetails.gallery
        const safeIdx = Math.min(galleryIndex, imgs.length - 1)
        return (
          <div
            onClick={() => setLightboxOpen(false)}
            style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.9)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
          >
            <button
              className="btn btn-secondary"
              onClick={() => setLightboxOpen(false)}
              style={{ position: 'absolute', top: 18, right: 20, fontSize: 16 }}
            >
              ×
            </button>
            {imgs.length > 1 && (
              <button
                className="btn btn-secondary"
                onClick={(e) => { e.stopPropagation(); setGalleryIndex((safeIdx - 1 + imgs.length) % imgs.length) }}
                style={{ position: 'absolute', left: 20, fontSize: 20 }}
              >
                &lsaquo;
              </button>
            )}
            <img
              src={imgs[safeIdx].url}
              alt={imgs[safeIdx].title || ''}
              onClick={(e) => e.stopPropagation()}
              style={{ maxWidth: '90vw', maxHeight: '88vh', objectFit: 'contain', borderRadius: 8 }}
            />
            {imgs.length > 1 && (
              <button
                className="btn btn-secondary"
                onClick={(e) => { e.stopPropagation(); setGalleryIndex((safeIdx + 1) % imgs.length) }}
                style={{ position: 'absolute', right: 20, fontSize: 20 }}
              >
                &rsaquo;
              </button>
            )}
          </div>
        )
      })()}

      {/* Version selection modal */}
      {versionModal && (
        <Modal isOpen title={versionModal.notFoundForCurrent ? `No Compatible Version - ${versionModal.mod.name}` : `Install ${versionModal.mod.name}`}
          onClose={() => setVersionModal(null)}
          footer={<button className="btn btn-secondary" onClick={() => setVersionModal(null)}>Cancel</button>}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {versionModal.notFoundForCurrent && (
              <div className="banner banner-warning" style={{ fontSize: 13 }}>
                No version of <strong>{versionModal.mod.name}</strong> is available for MC {instance?.version}{tab === 'mod' && instance?.loader !== 'vanilla' ? ` (${instance?.loader})` : ''}. You can choose another version below:
              </div>
            )}
            {versionModal.versions.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No versions found on Modrinth.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 360, overflowY: 'auto' }}>
                <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 4 }}>Select a version to install:</p>
                {versionModal.versions.map(v => (
                  <button key={v.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', padding: '10px 14px', border: '1px solid var(--border)', textAlign: 'left' }}
                    onClick={() => { setVersionModal(null); void doInstall(versionModal.mod, v) }}
                  >
                    <div>
                      <span style={{ fontWeight: 500, fontSize: 13 }}>{v.versionNumber}</span>
                      <span className="tag" style={{ marginLeft: 8, fontSize: 10 }}>{v.releaseType}</span>
                      {v.loaders.length > 0 && <span className="tag" style={{ marginLeft: 6, fontSize: 10 }}>{v.loaders.join(', ')}</span>}
                    </div>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{v.gameVersions.slice(0, 3).join(', ')}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
