import { app } from 'electron'
import { join } from 'path'
import fs from 'fs'
import https from 'https'
import { createWriteStream } from 'fs'
import { getInstance, getLoaderDir, createInstance } from './instance-manager'
import { getMainWindow } from './index'
import type { ModInfo, ModVersion, ModDependency } from '../../shared/types'

// Modrinth only — CurseForge patched their public API
const MODRINTH_BASE = 'https://api.modrinth.com/v2'

const PROJECT_TYPE_TO_FOLDER: Record<string, string> = {
  mod: 'mod',
  shader: 'shader',
  resourcepack: 'resourcepack',
  datapack: 'datapack',
  modpack: 'modpack'
}

// Modrinth project_type -> facet value
const FACET_TYPE: Record<string, string> = {
  mod: 'mod',
  shader: 'shader',
  resourcepack: 'resourcepack',
  datapack: 'datapack',
  modpack: 'modpack'
}

function sendProgress(label: string, percent: number) {
  getMainWindow()?.webContents.send('event:download-progress', { label, percent })
}

function httpGet(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const http = require('http') as typeof import('http')
    const request = (u: string, hops = 0) => {
      if (hops > 8) { reject(new Error('Too many redirects')); return }
      const mod = u.startsWith('http://') ? http : https
      mod.get(u, {
        headers: { 'User-Agent': 'MultiColor-Launcher/1.0 (contact@iebstudio.com)', 'Accept': 'application/json' }
      }, (res) => {
        if (res.statusCode && [301, 302, 307, 308].includes(res.statusCode) && res.headers.location) {
          const nextUrl = new URL(res.headers.location, u).toString()
          request(nextUrl, hops + 1)
          return
        }
        let d = ''
        res.on('data', (c: Buffer) => (d += c))
        res.on('end', () => resolve(d))
        res.on('error', reject)
      }).on('error', reject)
    }
    request(url)
  })
}

function downloadFile(url: string, dest: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const http = require('http') as typeof import('http')
    fs.mkdirSync(require('path').dirname(dest), { recursive: true })
    const file = createWriteStream(dest)
    const request = (u: string, hops = 0) => {
      if (hops > 8) { reject(new Error('Too many redirects')); return }
      const mod = u.startsWith('http://') ? http : https
      mod.get(u, { headers: { 'User-Agent': 'MultiColor-Launcher/1.0' } }, (res) => {
        if (res.statusCode && [301, 302, 307, 308].includes(res.statusCode) && res.headers.location) {
          const nextUrl = new URL(res.headers.location, u).toString()
          request(nextUrl, hops + 1)
          return
        }
        if (res.statusCode && res.statusCode >= 400) {
          file.destroy()
          reject(new Error(`HTTP error ${res.statusCode} downloading ${u}`))
          return
        }
        res.pipe(file)
        file.on('finish', () => file.close(() => resolve()))
        res.on('error', (e) => { file.destroy(); reject(e) })
      }).on('error', (e) => { file.destroy(); reject(e) })
    }
    request(url)
  })
}

// ---------------------------------------------------------------------------
// Modrinth API
// ---------------------------------------------------------------------------

export interface SearchParams {
  query: string
  projectType: string   // mod | shader | resourcepack | datapack | '' (all types)
  mcVersion?: string
  loader?: string
  offset?: number
  limit?: number
}

const CURSE_TOOLS_BASE = 'https://api.curse.tools/v1/cf'

export async function searchMods(params: SearchParams): Promise<{ hits: ModInfo[]; total: number }> {
  if (params.projectType === 'world') {
    const q = new URLSearchParams({
      gameId: '432',
      classId: '17',
      searchFilter: params.query || '',
      index: String(params.offset || 0),
      pageSize: String(params.limit || 20),
      sortField: '2',
      sortOrder: 'desc'
    })
    if (params.mcVersion) q.set('gameVersion', params.mcVersion)
    const raw = JSON.parse(await httpGet(`${CURSE_TOOLS_BASE}/mods/search?${q}`)) as {
      data?: Record<string, unknown>[]
      pagination?: { totalCount?: number }
    }
    const hits: ModInfo[] = (raw.data || []).map(w => ({
      id: String(w.id),
      slug: String(w.slug || w.id),
      name: String(w.name || 'World'),
      description: String(w.summary || ''),
      author: Array.isArray(w.authors) && w.authors[0] ? String((w.authors[0] as { name?: string }).name || 'Unknown') : 'Unknown',
      downloads: Number(w.downloadCount) || 0,
      icon: (w.logo as { thumbnailUrl?: string; url?: string } | undefined)?.thumbnailUrl || (w.logo as { url?: string } | undefined)?.url,
      versions: [],
      source: 'curseforge',
      categories: Array.isArray(w.categories) ? w.categories.map(c => String((c as { name?: string }).name || '')) : [],
      projectType: 'world'
    }))
    return { hits, total: raw.pagination?.totalCount || hits.length }
  }

  const facets: string[][] = []

  // Only add project_type facet if a specific type is requested (not empty = all types)
  if (params.projectType) {
    const projectType = FACET_TYPE[params.projectType] || params.projectType
    facets.push([`project_type:${projectType}`])
  }

  if (params.mcVersion) facets.push([`versions:${params.mcVersion}`])
  if (params.loader) facets.push([`categories:${params.loader}`])

  const q = new URLSearchParams({
    query: params.query || '',
    facets: JSON.stringify(facets),
    offset: String(params.offset || 0),
    limit: String(params.limit || 20)
  })

  const data = JSON.parse(await httpGet(`${MODRINTH_BASE}/search?${q}`)) as {
    hits: Record<string, unknown>[]
    total_hits: number
  }

  return {
    hits: data.hits.map(normalizeHit),
    total: data.total_hits
  }
}

function normalizeHit(h: Record<string, unknown>): ModInfo {
  return {
    id: String(h.project_id || h.slug),
    slug: String(h.slug),
    name: String(h.title),
    description: String(h.description),
    author: String(h.author),
    downloads: Number(h.downloads) || 0,
    icon: h.icon_url ? String(h.icon_url) : undefined,
    versions: [],
    source: 'modrinth',
    categories: Array.isArray(h.categories) ? h.categories.map(String) : [],
    projectType: String(h.project_type) as ModInfo['projectType']
  }
}

export async function getProjectVersions(
  projectId: string,
  mcVersions: string[],
  loaders: string[],
  source?: string
): Promise<ModVersion[]> {
  if (source === 'curseforge' || /^\d+$/.test(projectId)) {
    const raw = JSON.parse(await httpGet(`${CURSE_TOOLS_BASE}/mods/${projectId}/files?pageSize=25`)) as {
      data?: {
        id: number; displayName?: string; fileName?: string; downloadUrl?: string
        gameVersions?: string[]; releaseType?: number
      }[]
    }
    let files = (raw.data || []).filter(f => !!f.downloadUrl)
    if (mcVersions.length > 0 && mcVersions[0]) {
      const targetMc = mcVersions[0]
      files = files.filter(f => !f.gameVersions?.length || f.gameVersions.includes(targetMc))
    }
    return files.map(f => ({
      id: String(f.id),
      name: String(f.displayName || f.fileName || f.id),
      versionNumber: String(f.displayName || f.fileName || f.id),
      gameVersions: f.gameVersions || [],
      loaders: [],
      downloadUrl: String(f.downloadUrl),
      filename: String(f.fileName || `world-${f.id}.zip`),
      dependencies: [],
      releaseType: f.releaseType === 2 ? 'beta' : f.releaseType === 3 ? 'alpha' : 'release'
    }))
  }

  const q = new URLSearchParams()
  // Modrinth API v2 expects game_versions and loaders as JSON-encoded arrays
  if (mcVersions.length) q.set('game_versions', JSON.stringify(mcVersions))
  if (loaders.length) q.set('loaders', JSON.stringify(loaders))

  const data = JSON.parse(await httpGet(`${MODRINTH_BASE}/project/${projectId}/version?${q}`)) as Record<string, unknown>[]
  return data.map(normalizeVersion)
}

function normalizeVersion(v: Record<string, unknown>): ModVersion {
  const files = v.files as Record<string, unknown>[]
  const primary = files?.find((f: Record<string, unknown>) => f.primary) || files?.[0]
  const deps = (v.dependencies as Record<string, unknown>[] || []).map((d: Record<string, unknown>): ModDependency => ({
    projectId: String(d.project_id || ''),
    versionId: d.version_id ? String(d.version_id) : undefined,
    dependencyType: String(d.dependency_type) as ModDependency['dependencyType']
  }))

  return {
    id: String(v.id),
    name: String(v.name || v.version_number || v.id),
    versionNumber: String(v.version_number),
    gameVersions: Array.isArray(v.game_versions) ? v.game_versions.map(String) : [],
    loaders: Array.isArray(v.loaders) ? v.loaders.map(String) : [],
    downloadUrl: primary ? String((primary as Record<string, unknown>).url) : '',
    filename: primary ? String((primary as Record<string, unknown>).filename) : '',
    dependencies: deps,
    releaseType: String(v.version_type) as ModVersion['releaseType']
  }
}

export async function findCompatibleVersion(
  projectId: string,
  mcVersion: string,
  loader: string
): Promise<{ exact: ModVersion | null; nearest: ModVersion | null }> {
  // Try exact match first
  const exact = await getProjectVersions(projectId, [mcVersion], [loader])
  if (exact.length > 0) return { exact: exact[0], nearest: null }

  // Try without loader filter
  const anyLoader = await getProjectVersions(projectId, [mcVersion], [])
  if (anyLoader.length > 0) return { exact: null, nearest: anyLoader[0] }

  // Get all versions and find nearest by MC version
  const all = await getProjectVersions(projectId, [], [])
  if (all.length === 0) return { exact: null, nearest: null }

  // Sort by recency (they're already sorted), return first
  return { exact: null, nearest: all[0] }
}

export async function resolveDependencies(
  projectId: string,
  versionId: string,
  mcVersion: string,
  loader: string,
  instanceId?: string,
  visited = new Set<string>()
): Promise<ModVersion[]> {
  if (visited.has(versionId)) return []
  visited.add(versionId)

  try {
    const data = JSON.parse(await httpGet(`${MODRINTH_BASE}/version/${versionId}`)) as Record<string, unknown>
    const version = normalizeVersion(data)
    const result: ModVersion[] = []

    for (const dep of version.dependencies) {
      if (dep.dependencyType !== 'required') continue
      if (!dep.projectId) continue

      const mcFilter = mcVersion ? [mcVersion] : []
      const loaderFilter = loader && loader !== 'vanilla' ? [loader] : []

      let depVersions = await getProjectVersions(dep.projectId, mcFilter, loaderFilter)
      if (depVersions.length === 0 && loaderFilter.length) {
        depVersions = await getProjectVersions(dep.projectId, mcFilter, [])
      }
      if (depVersions.length === 0) {
        depVersions = await getProjectVersions(dep.projectId, [], [])
      }
      if (depVersions.length === 0) continue

      const depVersion = dep.versionId
        ? depVersions.find(v => v.id === dep.versionId) || depVersions[0]
        : depVersions[0]

      // Check if dependency is already installed
      if (depVersion && !isModInstalled(instanceId, depVersion.filename, dep.projectType || 'mod')) {
        result.push(depVersion)
        const subDeps = await resolveDependencies(dep.projectId, depVersion.id, mcVersion, loader, instanceId, visited)
        result.push(...subDeps)
      }
    }

    return result
  } catch {
    return []
  }
}

export async function installMod(
  instanceId: string,
  projectId: string,
  versionId: string,
  projectType: string,
  targetPath?: string
): Promise<string> {
  const instance = getInstance(instanceId)
  if (!instance) throw new Error('Instance not found')

  if (projectType === 'world') {
    const fileRes = JSON.parse(await httpGet(`${CURSE_TOOLS_BASE}/mods/${projectId}/files/${versionId}`)) as {
      data?: { fileName?: string; displayName?: string; downloadUrl?: string }
    }
    const dlUrl = fileRes.data?.downloadUrl
    if (!dlUrl) throw new Error('No download URL found for this map')
    const fileName = fileRes.data?.fileName || `map-${versionId}.zip`
    const tempZip = join(app.getPath('temp'), `mc-world-${versionId}.zip`)
    sendProgress(`Downloading ${fileName}...`, 15)
    await downloadFile(dlUrl, tempZip)
    sendProgress(`Extracting world ${fileName}...`, 75)

    const savesDir = join(instance.gamePath, 'saves')
    fs.mkdirSync(savesDir, { recursive: true })
    const folderName = fileName.replace(/\.zip$/i, '')
    const tempExtractDir = join(app.getPath('temp'), `mc-world-extract-${versionId}`)
    try { if (fs.existsSync(tempExtractDir)) fs.rmSync(tempExtractDir, { recursive: true, force: true }) } catch { /* ok */ }
    fs.mkdirSync(tempExtractDir, { recursive: true })

    // Use PowerShell Expand-Archive to avoid Node Buffer limits on large world zips
    const { execSync } = require('child_process') as typeof import('child_process')
    execSync(`powershell -NoProfile -Command "Expand-Archive -LiteralPath '${tempZip}' -DestinationPath '${tempExtractDir}' -Force"`, { timeout: 120000 })

    const extractedItems = fs.readdirSync(tempExtractDir)
    if (extractedItems.includes('level.dat')) {
      const destWorld = join(savesDir, folderName)
      fs.cpSync(tempExtractDir, destWorld, { recursive: true })
    } else {
      for (const item of extractedItems) {
        fs.cpSync(join(tempExtractDir, item), join(savesDir, item), { recursive: true })
      }
    }
    try { fs.rmSync(tempExtractDir, { recursive: true, force: true }) } catch { /* ok */ }
    try { fs.unlinkSync(tempZip) } catch { /* ok */ }
    sendProgress(`Installed ${folderName}`, 100)
    return folderName
  }

  const data = JSON.parse(await httpGet(`${MODRINTH_BASE}/version/${versionId}`)) as Record<string, unknown>
  const version = normalizeVersion(data)

  if (!version.downloadUrl) throw new Error('No download URL found for this version')

  const folderType = PROJECT_TYPE_TO_FOLDER[projectType] || 'mod'
  
  // Use custom target path for datapacks if provided (world-specific)
  let destDir: string
  if (targetPath) {
    destDir = targetPath
    fs.mkdirSync(destDir, { recursive: true })
  } else {
    destDir = getLoaderDir(instanceId, folderType)
  }

  // Check if mod already exists
  const destPath = join(destDir, version.filename)
  if (fs.existsSync(destPath)) {
    return version.filename // Already installed
  }

  const dest = join(destDir, version.filename)

  sendProgress(`Downloading ${version.filename}...`, 0)
  await downloadFile(version.downloadUrl, dest)
  sendProgress(`Installed ${version.filename}`, 100)

  return version.filename
}

// Check if a mod/dependency is already installed
export function isModInstalled(instanceId: string, filename: string, projectType: string): boolean {
  const instance = getInstance(instanceId)
  if (!instance) return false
  
  const folderType = PROJECT_TYPE_TO_FOLDER[projectType] || 'mod'
  const destDir = getLoaderDir(instanceId, folderType)
  const destPath = join(destDir, filename)
  return fs.existsSync(destPath)
}

// Modpack installation - creates new instance and installs all included mods
export async function installModpack(
  modpackId: string,
  versionId: string,
  name: string
): Promise<string> {
  // Get modpack version info from Modrinth
  const data = JSON.parse(await httpGet(`${MODRINTH_BASE}/version/${versionId}`)) as Record<string, unknown>
  const version = normalizeVersion(data)

  if (!version.downloadUrl) throw new Error('No download URL found for this modpack')

  // Download the mrpack file (it is a ZIP with modrinth.index.json inside)
  const tempDir = join(app.getPath('temp'), 'modpacks')
  fs.mkdirSync(tempDir, { recursive: true })
  const zipPath = join(tempDir, `${modpackId}.mrpack`)

  sendProgress('Downloading modpack...', 15)
  await downloadFile(version.downloadUrl, zipPath)

  // Parse mrpack (ZIP)
  const AdmZip = (await import('adm-zip')).default
  const zip = new AdmZip(zipPath)

  // Read modrinth.index.json from the archive
  const indexEntry = zip.getEntry('modrinth.index.json')
  if (!indexEntry) throw new Error('Invalid mrpack: missing modrinth.index.json')

  interface MrpackIndex {
    formatVersion: number
    game: string
    versionId: string
    name: string
    files: {
      path: string
      hashes: { sha1?: string; sha512?: string }
      downloads: string[]
      fileSize?: number
      env?: { client?: string; server?: string }
    }[]
    dependencies: Record<string, string>
  }

  const index = JSON.parse(indexEntry.getData().toString('utf8')) as MrpackIndex

  // Determine MC version and loader from dependencies
  const mcVersion = index.dependencies['minecraft'] || version.gameVersions[0] || '1.21.1'

  let loader = 'vanilla'
  let loaderVersion = ''

  if (index.dependencies['fabric-loader']) {
    loader = 'fabric'
    loaderVersion = index.dependencies['fabric-loader']
  } else if (index.dependencies['quilt-loader']) {
    loader = 'quilt'
    loaderVersion = index.dependencies['quilt-loader']
  } else if (index.dependencies['forge']) {
    loader = 'forge'
    loaderVersion = `${mcVersion}-${index.dependencies['forge']}`
  } else if (index.dependencies['neoforge']) {
    loader = 'neoforge'
    loaderVersion = index.dependencies['neoforge']
  } else {
    // Fallback: use Modrinth version loaders list
    const firstLoader = version.loaders?.[0]
    if (firstLoader && firstLoader !== 'minecraft') {
      loader = firstLoader
    }
  }

  // Determine correct Java version based on MC version
  const { getRecommendedJava } = await import('./java-manager')
  const javaVersion = getRecommendedJava(mcVersion)

  // Create the new instance
  const newInstance = createInstance({
    name,
    version: mcVersion,
    loader: loader as any,
    loaderVersion,
    javaVersion,
    gamePath: '',
    memory: { min: 2048, max: 4096 },
    jvmArgs: [],
    mods: [],
    shaders: [],
    texturePacks: [],
    datapacks: []
  })

  const gameDir = newInstance.gamePath
  fs.mkdirSync(gameDir, { recursive: true })

  sendProgress('Extracting modpack overrides...', 35)

  // Extract overrides folder to game directory
  const entries = zip.getEntries()
  for (const entry of entries) {
    const prefix = 'overrides/'
    if (entry.entryName.startsWith(prefix) && !entry.isDirectory) {
      const relativePath = entry.entryName.substring(prefix.length)
      if (!relativePath) continue
      const destPath = join(gameDir, relativePath)
      fs.mkdirSync(require('path').dirname(destPath), { recursive: true })
      try { fs.writeFileSync(destPath, entry.getData()) } catch (e) { console.warn('Override write failed:', relativePath, e) }
    }
  }

  // Clean up the downloaded mrpack
  try { fs.unlinkSync(zipPath) } catch { /* ok */ }

  // Download all mod files listed in modrinth.index.json
  // Only client-required files (skip server-only)
  const clientFiles = index.files.filter(f =>
    !f.env || f.env.client !== 'unsupported'
  )

  let done = 0
  for (const file of clientFiles) {
    if (!file.downloads || file.downloads.length === 0) { done++; continue }
    const destPath = join(gameDir, file.path)
    if (fs.existsSync(destPath)) { done++; continue } // already there from overrides
    fs.mkdirSync(require('path').dirname(destPath), { recursive: true })
    sendProgress(`Downloading mods (${done + 1}/${clientFiles.length})...`, 40 + Math.round((done / clientFiles.length) * 55))
    let success = false
    for (const url of file.downloads) {
      try { await downloadFile(url, destPath); success = true; break } catch { /* try next */ }
    }
    if (!success) console.warn('Failed to download modpack file:', file.path)
    done++
  }

  sendProgress('Modpack installed!', 100)
  return newInstance.id
}


export interface ProjectDetails {
  id: string
  name: string
  description: string
  body: string
  author: string
  downloads: number
  icon?: string
  gallery: { url: string; title?: string; description?: string }[]
  categories: string[]
  license?: string
  sourceUrl?: string
}

export async function getProjectDetails(projectId: string, source?: string): Promise<ProjectDetails> {
  if (source === 'curseforge' || /^\d+$/.test(projectId)) {
    const modRaw = JSON.parse(await httpGet(`${CURSE_TOOLS_BASE}/mods/${projectId}`)) as {
      data?: {
        id: number; name?: string; summary?: string; downloadCount?: number
        authors?: { name?: string }[]; logo?: { url?: string; thumbnailUrl?: string }
        screenshots?: { url?: string; title?: string; description?: string }[]
        categories?: { name?: string }[]
        links?: { websiteUrl?: string }
      }
    }
    let descHtml = ''
    try {
      const descRaw = JSON.parse(await httpGet(`${CURSE_TOOLS_BASE}/mods/${projectId}/description`)) as { data?: string }
      descHtml = descRaw.data || ''
    } catch { /* ok */ }
    const d = modRaw.data || { id: Number(projectId) }
    const plainBody = descHtml.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '').trim()
    return {
      id: String(d.id || projectId),
      name: String(d.name || 'Project'),
      description: String(d.summary || ''),
      body: plainBody || String(d.summary || ''),
      author: Array.isArray(d.authors) && d.authors[0] ? String(d.authors[0].name || 'Unknown') : 'Unknown',
      downloads: Number(d.downloadCount) || 0,
      icon: d.logo?.url || d.logo?.thumbnailUrl,
      gallery: (d.screenshots || []).filter(s => !!s.url).map(s => ({ url: String(s.url), title: s.title, description: s.description })),
      categories: (d.categories || []).map(c => String(c.name || '')).filter(Boolean),
      sourceUrl: d.links?.websiteUrl
    }
  }

  const p = JSON.parse(await httpGet(`${MODRINTH_BASE}/project/${projectId}`)) as {
    id: string; title?: string; description?: string; body?: string; downloads?: number
    icon_url?: string; gallery?: { url: string; title?: string; description?: string }[]
    categories?: string[]; license?: { id?: string; name?: string }; source_url?: string
  }
  return {
    id: String(p.id || projectId),
    name: String(p.title || 'Project'),
    description: String(p.description || ''),
    body: String(p.body || p.description || ''),
    author: '',
    downloads: Number(p.downloads) || 0,
    icon: p.icon_url,
    gallery: Array.isArray(p.gallery) ? p.gallery : [],
    categories: Array.isArray(p.categories) ? p.categories : [],
    license: p.license?.name || p.license?.id,
    sourceUrl: p.source_url
  }
}

export function toggleMod(instanceId: string, filename: string, type: string, targetPath?: string): string {
  const instance = getInstance(instanceId)
  if (!instance) throw new Error('Instance not found')
  const folderType = PROJECT_TYPE_TO_FOLDER[type] || 'mod'
  const dir = targetPath || getLoaderDir(instanceId, folderType)
  const filePath = join(dir, filename)
  if (!fs.existsSync(filePath)) throw new Error(`File not found: ${filename}`)

  const isDisabled = filename.endsWith('.deactivate')
  const newName = isDisabled ? filename.slice(0, -'.deactivate'.length) : `${filename}.deactivate`
  fs.renameSync(filePath, join(dir, newName))
  return newName
}

export function uninstallMod(instanceId: string, filename: string, type: string, targetPath?: string): void {
  const instance = getInstance(instanceId)
  if (!instance) throw new Error('Instance not found')
  if (type === 'world') {
    const worldDir = join(instance.gamePath, 'saves', filename)
    if (fs.existsSync(worldDir)) fs.rmSync(worldDir, { recursive: true, force: true })
    return
  }
  const folderType = PROJECT_TYPE_TO_FOLDER[type] || 'mod'
  const dir = targetPath || getLoaderDir(instanceId, folderType)
  const filePath = join(dir, filename)
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath)
}

export function listInstalledMods(instanceId: string) {
  const instance = getInstance(instanceId)
  if (!instance) return { mods: [], shaders: [], resourcepacks: [], datapacks: [], worlds: [] }
  const read = (dir: string) => fs.existsSync(dir) ? fs.readdirSync(dir) : []
  return {
    mods: read(join(instance.gamePath, 'mods')),
    shaders: read(join(instance.gamePath, 'shaderpacks')),
    resourcepacks: read(join(instance.gamePath, 'resourcepacks')),
    datapacks: [],
    worlds: read(join(instance.gamePath, 'saves'))
  }
}
