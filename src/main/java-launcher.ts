import { app } from 'electron'
import { join } from 'path'
import fs from 'fs'
import https from 'https'
import { createWriteStream } from 'fs'
import { createHash } from 'crypto'
import { spawn, execSync, ChildProcess } from 'child_process'
import { getInstance, updateInstance } from './instance-manager'
import { getRuntimePath, downloadRuntime, getRecommendedJava } from './java-manager'
import { getConfig } from './config-manager'
import { getMainWindow } from './index'
import type { JavaInstance, MCVersionManifest, MCVersionDetails, MCLibrary } from '../../shared/types'

// Fabric ASM library for compatibility (using multiple versions)
const FABRIC_ASM_URLS = [
  'https://maven.fabricmc.net/net/fabricmc/asm/9.6/asm-9.6.jar',
  'https://repo1.maven.org/maven2/org/ow2/asm/asm/9.6/asm-9.6.jar',
  'https://repo1.maven.org/maven2/org/ow2/asm/asm/9.5/asm-9.5.jar',
  'https://repo1.maven.org/maven2/org/ow2/asm/asm/9.4/asm-9.4.jar'
]

const MANIFEST_URL = 'https://launchermeta.mojang.com/mc/game/version_manifest_v2.json'
const AUTHLIB_URL = 'https://github.com/yushijinhun/authlib-injector/releases/latest/download/authlib-injector.jar'

const runningProcesses = new Map<string, ChildProcess>()

// Generate offline UUID from username (standard for cracked launchers)
function generateOfflineUUID(username: string): string {
  const crypto = require('crypto')
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${username}`).digest('hex')
  // Convert to UUID format
  return `${hash.substring(0, 8)}-${hash.substring(8, 12)}-${hash.substring(12, 16)}-${hash.substring(16, 20)}-${hash.substring(20, 32)}`
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------
function httpGetString(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = (u: string, hops = 0) => {
      if (hops > 5) { reject(new Error('Too many redirects')); return }
      https.get(u, { headers: { 'User-Agent': 'MultiColor-Launcher/1.0' } }, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302) { request(res.headers.location!, hops + 1); return }
        let d = ''
        res.on('data', (c: Buffer) => (d += c))
        res.on('end', () => resolve(d))
        res.on('error', reject)
      }).on('error', reject)
    }
    request(url)
  })
}

function downloadFile(url: string, dest: string, onProgress?: (p: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(require('path').dirname(dest), { recursive: true })
    const file = createWriteStream(dest)
    let downloaded = 0; let total = 0
    const request = (u: string, hops = 0) => {
      if (hops > 5) { reject(new Error('Too many redirects')); return }
      https.get(u, { headers: { 'User-Agent': 'MultiColor-Launcher/1.0' } }, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302) { request(res.headers.location!, hops + 1); return }
        total = parseInt(res.headers['content-length'] || '0', 10)
        res.on('data', (c: Buffer) => { downloaded += c.length; if (total > 0 && onProgress) onProgress(Math.round((downloaded / total) * 100)) })
        res.pipe(file)
        file.on('finish', () => file.close(() => resolve()))
        res.on('error', (e) => { file.destroy(); reject(e) })
      }).on('error', (e) => { file.destroy(); reject(e) })
    }
    request(url)
  })
}

function sha1File(filePath: string): string {
  return createHash('sha1').update(fs.readFileSync(filePath)).digest('hex')
}

/** Check if a file is a valid ZIP/JAR (PK magic bytes 0x50 0x4B) */
function isValidJar(filePath: string): boolean {
  try {
    if (!fs.existsSync(filePath)) return false
    const size = fs.statSync(filePath).size
    if (size < 4) return false
    const buf = Buffer.alloc(4)
    const fd = fs.openSync(filePath, 'r')
    fs.readSync(fd, buf, 0, 4, 0)
    fs.closeSync(fd)
    return buf[0] === 0x50 && buf[1] === 0x4B // PK magic bytes
  } catch { return false }
}

/** Download a file and validate it as a JAR — deletes and throws if corrupt */
async function downloadAndValidateJar(url: string, dest: string): Promise<void> {
  // Delete any existing corrupt file
  try { if (fs.existsSync(dest)) fs.unlinkSync(dest) } catch { /* ignore */ }
  await downloadFile(url, dest)
  if (!isValidJar(dest)) {
    try { fs.unlinkSync(dest) } catch { /* ignore */ }
    throw new Error(`Downloaded file is not a valid JAR: ${url}`)
  }
}

function sendProgress(label: string, percent: number) {
  getMainWindow()?.webContents.send('event:download-progress', { label, percent })
}

function sendOutput(instanceId: string, line: string) {
  getMainWindow()?.webContents.send('event:launch-output', { instanceId, line })
}

// ---------------------------------------------------------------------------
// Version manifest
// ---------------------------------------------------------------------------
export async function fetchVersionManifest(): Promise<MCVersionManifest> {
  const cacheFile = join(app.getPath('userData'), 'version_manifest.json')
  try {
    const data = await httpGetString(MANIFEST_URL)
    fs.writeFileSync(cacheFile, data)
    return JSON.parse(data)
  } catch {
    if (fs.existsSync(cacheFile)) return JSON.parse(fs.readFileSync(cacheFile, 'utf8'))
    throw new Error('Failed to fetch version manifest and no cache available')
  }
}

async function fetchVersionDetails(url: string, versionId: string): Promise<MCVersionDetails> {
  const cacheFile = join(app.getPath('userData'), 'versions', `${versionId}.json`)
  fs.mkdirSync(require('path').dirname(cacheFile), { recursive: true })
  if (fs.existsSync(cacheFile)) return JSON.parse(fs.readFileSync(cacheFile, 'utf8'))
  const data = await httpGetString(url)
  fs.writeFileSync(cacheFile, data)
  return JSON.parse(data)
}

// ---------------------------------------------------------------------------
// Library resolution
// ---------------------------------------------------------------------------
function libraryAllowed(lib: MCLibrary): boolean {
  if (!lib.rules) return true
  let allowed = false
  for (const rule of lib.rules) {
    const matches = !rule.os || rule.os.name === 'windows'
    if (rule.action === 'allow' && matches) allowed = true
    if (rule.action === 'disallow' && matches) allowed = false
  }
  return allowed
}

// Maven repos to try when artifact has no download URL
const MAVEN_REPOS = [
  'https://maven.minecraftforge.net/',
  'https://maven.neoforged.net/releases/',
  'https://maven.fabricmc.net/',
  'https://maven.quiltmc.org/repository/release/',
  'https://repo1.maven.org/maven2/',
  'https://libraries.minecraft.net/',
]

function mavenCoordToPath(name: string): string | null {
  // group:artifact:version[:classifier][@ext]
  const parts = name.split(':')
  if (parts.length < 3) return null
  const groupPath = parts[0].replace(/\./g, '/')
  const artifact = parts[1]
  const version = parts[2].split('@')[0]
  const classifier = parts[3] ? `-${parts[3].split('@')[0]}` : ''
  const ext = name.includes('@') ? name.split('@').pop() : 'jar'
  return `${groupPath}/${artifact}/${version}/${artifact}-${version}${classifier}.${ext}`
}

async function downloadLibraries(libs: MCLibrary[], libsDir: string, total: number, done: { n: number }): Promise<string[]> {
  const classpath: string[] = []
  for (const lib of libs) {
    if (!libraryAllowed(lib)) continue

    const artifact = lib.downloads?.artifact

    if (!artifact && lib.name) {
      // Fabric/Quilt/NeoForge format: only Maven coordinate + optional base URL in lib.url
      const relPath = mavenCoordToPath(lib.name)
      if (!relPath) { done.n++; continue }
      const dest = join(libsDir, relPath)

      // Use isValidJar instead of size > 0 to catch corrupt/HTML cached downloads
      if (isValidJar(dest)) {
        classpath.push(dest)
        done.n++
        sendProgress('Downloading libraries', Math.round((done.n / total) * 100))
        continue
      }

      // File is missing or corrupt — delete and redownload
      try { if (fs.existsSync(dest)) fs.unlinkSync(dest) } catch { /* ignore */ }
      fs.mkdirSync(require('path').dirname(dest), { recursive: true })
      let downloaded = false

      // Priority 1: use lib.url (base Maven URL provided by the profile)
      const reposToTry: string[] = []
      if (lib.url) reposToTry.push(lib.url.endsWith('/') ? lib.url : lib.url + '/')
      reposToTry.push(...MAVEN_REPOS)

      for (const repo of reposToTry) {
        try {
          await downloadFile(repo + relPath, dest)
          if (isValidJar(dest)) {
            classpath.push(dest)
            downloaded = true
            break
          } else {
            // Delete corrupt download before trying next repo
            try { fs.unlinkSync(dest) } catch { /* ignore */ }
          }
        } catch { /* try next repo */ }
      }

      if (!downloaded) console.warn(`Could not download valid JAR from any repo: ${lib.name}`)
      done.n++
      sendProgress('Downloading libraries', Math.round((done.n / total) * 100))
      continue
    }

    if (!artifact) continue
    const dest = join(libsDir, artifact.path)

    // Validate existing cached artifact
    const isArtifactValid = isValidJar(dest) && (!artifact.sha1 || sha1File(dest) === artifact.sha1)
    if (isArtifactValid) {
      classpath.push(dest)
      done.n++
      continue
    }

    // Delete corrupt/stale file before redownload
    try { if (fs.existsSync(dest)) fs.unlinkSync(dest) } catch { /* ignore */ }
    fs.mkdirSync(require('path').dirname(dest), { recursive: true })
    if (artifact.url) {
      try { await downloadFile(artifact.url, dest) } catch (e) { console.warn('Failed to download artifact:', artifact.url, e) }
    } else {
      // No URL — construct from Maven coordinate and try repos
      const relPath = mavenCoordToPath(lib.name || '')
      if (relPath) {
        const reposToTry: string[] = []
        if (lib.url) reposToTry.push(lib.url.endsWith('/') ? lib.url : lib.url + '/')
        reposToTry.push(...MAVEN_REPOS)
        for (const repo of reposToTry) {
          try {
            await downloadFile(repo + relPath, dest)
            if (isValidJar(dest)) break
            try { fs.unlinkSync(dest) } catch { /* ignore */ }
          } catch { /* try next */ }
        }
      }
    }

    if (isValidJar(dest)) classpath.push(dest)
    else if (fs.existsSync(dest)) {
      // Not a valid JAR but something was saved — check if at least it has sha1 match (e.g. native .so files)
      if (artifact.sha1 && sha1File(dest) === artifact.sha1) classpath.push(dest)
    }
    done.n++
    sendProgress('Downloading libraries', Math.round((done.n / total) * 100))
  }
  return classpath
}



async function downloadNatives(libs: MCLibrary[], libsDir: string, nativesDir: string): Promise<void> {
  const AdmZip = (await import('adm-zip')).default
  let extractedCount = 0
  const totalNatives = libs.filter(l => libraryAllowed(l) && l.natives).length
  
  for (const lib of libs) {
    if (!libraryAllowed(lib) || !lib.natives) continue
    const nativeKey = lib.natives.windows?.replace('${arch}', '64') || lib.natives.windows
    if (!nativeKey || !lib.downloads?.classifiers) continue
    const nativeArtifact = lib.downloads.classifiers[nativeKey]
    if (!nativeArtifact) continue
    const dest = join(libsDir, nativeArtifact.path)
    
    // Download only if missing or corrupted
    if (!fs.existsSync(dest) || sha1File(dest) !== nativeArtifact.sha1) {
      await downloadFile(nativeArtifact.url, dest)
    }
    
    // Check if natives are already extracted
    const zip = new AdmZip(dest)
    const exclude = lib.extract?.exclude || []
    let needsExtraction = false
    
    for (const entry of zip.getEntries()) {
      if (exclude.some(e => entry.entryName.startsWith(e))) continue
      if (entry.isDirectory) continue
      const outPath = join(nativesDir, entry.entryName)
      if (!fs.existsSync(outPath)) {
        needsExtraction = true
        break
      }
    }
    
    // Only extract if needed
    if (needsExtraction) {
      for (const entry of zip.getEntries()) {
        if (exclude.some(e => entry.entryName.startsWith(e))) continue
        if (entry.isDirectory) continue
        const outPath = join(nativesDir, entry.entryName)
        if (fs.existsSync(outPath)) continue
        fs.mkdirSync(require('path').dirname(outPath), { recursive: true })
        fs.writeFileSync(outPath, entry.getData())
      }
    }
    
    extractedCount++
    if (extractedCount % 2 === 0) {
      sendProgress('Preparing natives', Math.round((extractedCount / totalNatives) * 100))
    }
  }
}

async function downloadAssets(details: MCVersionDetails, assetsDir: string): Promise<void> {
  const indexDir = join(assetsDir, 'indexes')
  fs.mkdirSync(indexDir, { recursive: true })
  const indexFile = join(indexDir, `${details.assetIndex.id}.json`)
  if (!fs.existsSync(indexFile) || sha1File(indexFile) !== details.assetIndex.sha1) {
    await downloadFile(details.assetIndex.url, indexFile)
  }
  const index = JSON.parse(fs.readFileSync(indexFile, 'utf8')) as { objects: Record<string, { hash: string; size: number }> }
  const objectsDir = join(assetsDir, 'objects')
  const entries = Object.values(index.objects)
  
  // Filter to only download missing assets
  const missingAssets = entries.filter(obj => {
    const prefix = obj.hash.substring(0, 2)
    const dest = join(objectsDir, prefix, obj.hash)
    return !fs.existsSync(dest)
  })
  
  // If all assets exist, skip download
  if (missingAssets.length === 0) {
    sendProgress('Assets verified', 100)
    return
  }
  
  let done = 0
  for (const obj of missingAssets) {
    const prefix = obj.hash.substring(0, 2)
    const dest = join(objectsDir, prefix, obj.hash)
    fs.mkdirSync(join(objectsDir, prefix), { recursive: true })
    await downloadFile(`https://resources.download.minecraft.net/${prefix}/${obj.hash}`, dest)
    done++
    if (done % 50 === 0) sendProgress('Downloading assets', Math.round((done / missingAssets.length) * 100))
  }
  sendProgress('Assets complete', 100)
}

// ---------------------------------------------------------------------------
// Fabric
// ---------------------------------------------------------------------------
export async function fetchFabricLoaders(mcVersion: string): Promise<string[]> {
  const data = await httpGetString(`https://meta.fabricmc.net/v2/versions/loader/${mcVersion}`)
  const list = JSON.parse(data) as { loader: { version: string } }[]
  return list.map(e => e.loader.version)
}

async function fetchFabricProfile(mcVersion: string, loaderVersion: string): Promise<MCVersionDetails> {
  const data = await httpGetString(
    `https://meta.fabricmc.net/v2/versions/loader/${mcVersion}/${loaderVersion}/profile/json`
  )
  const profile = JSON.parse(data) as MCVersionDetails
  
  // Log Fabric profile structure for debugging
  console.log('Fabric profile:', JSON.stringify({
    mainClass: profile.mainClass,
    librariesCount: profile.libraries?.length,
    libraries: profile.libraries?.map(l => ({
      name: l.name,
      hasDownloads: !!l.downloads,
      hasArtifact: !!l.downloads?.artifact
    }))
  }, null, 2))
  
  return profile
}

// ---------------------------------------------------------------------------
// Forge
// ---------------------------------------------------------------------------
export async function fetchForgeVersions(mcVersion: string): Promise<string[]> {
  try {
    const data = await httpGetString('https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.json')
    const meta = JSON.parse(data) as Record<string, string[]>
    return (meta[mcVersion] || []).reverse()
  } catch { return [] }
}

async function fetchForgeProfile(mcVersion: string, forgeVersion: string): Promise<MCVersionDetails> {
  const AdmZip = (await import('adm-zip')).default
  const cacheDir = join(app.getPath('userData'), 'forge-cache')
  fs.mkdirSync(cacheDir, { recursive: true })

  // The full forge build string: handle both formats returned by the API.
  // The API for newer MC versions returns "26.2-65.1.3" (already includes mcVersion prefix).
  // For older MC versions it may return just "52.0.0" (without prefix).
  // Avoid double-prefix like "26.2-26.2-65.1.3".
  const forgeBuild = forgeVersion.startsWith(`${mcVersion}-`) ? forgeVersion : `${mcVersion}-${forgeVersion}`

  // Installer JAR URL (this is the canonical source)
  const installerUrls = [
    `https://maven.minecraftforge.net/net/minecraftforge/forge/${forgeBuild}/forge-${forgeBuild}-installer.jar`,
    `https://files.minecraftforge.net/net/minecraftforge/forge/${forgeBuild}/forge-${forgeBuild}-installer.jar`,
  ]

  const installerJar = join(cacheDir, `forge-${forgeBuild}-installer.jar`)

  // Download installer JAR if not cached
  if (!fs.existsSync(installerJar) || fs.statSync(installerJar).size < 50 * 1024) {
    let downloaded = false
    for (const url of installerUrls) {
      try {
        console.log('Downloading Forge installer from:', url)
        await downloadFile(url, installerJar)
        if (fs.existsSync(installerJar) && fs.statSync(installerJar).size > 50 * 1024) {
          downloaded = true
          break
        }
      } catch (e) {
        console.warn('Failed to download Forge installer from', url, e)
      }
    }
    if (!downloaded) {
      // Last resort: construct minimal profile with known main class
      console.warn('Could not download Forge installer, using minimal fallback profile')
      return {
        id: forgeBuild,
        mainClass: 'net.minecraftforge.fml.loading.FMLClientLaunchProvider',
        libraries: []
      } as MCVersionDetails
    }
  }

  // Extract version.json / install_profile.json from the installer JAR (it's a ZIP)
  try {
    const zip = new AdmZip(installerJar)

    // Try version.json first (newer Forge), then install_profile.json (older Forge)
    const versionEntry = zip.getEntry('version.json') || zip.getEntry('install_profile.json')
    if (!versionEntry) {
      throw new Error('No version.json or install_profile.json found in Forge installer JAR')
    }

    const jsonStr = versionEntry.getData().toString('utf8')
    const profileData = JSON.parse(jsonStr)

    // install_profile.json has a "versionInfo" sub-object in older Forge
    const profile: MCVersionDetails = profileData.versionInfo || profileData

    console.log('Forge profile extracted from installer. Main class:', profile.mainClass)
    console.log('Forge profile libraries count:', profile.libraries?.length)

    // Ensure main class is set
    if (!profile.mainClass) {
      profile.mainClass = 'net.minecraftforge.fml.loading.FMLClientLaunchProvider'
    }

    // Patch library URLs: for libraries that use "${mc.version}" or "${forge.version}" placeholders
    if (profile.libraries) {
      profile.libraries = profile.libraries.map((lib: MCLibrary) => {
        if (lib.downloads?.artifact?.url === '') {
          // Some Forge libs have empty URL — they're bundled in the installer
          // Extract them from the JAR if possible
          const relPath = lib.downloads.artifact.path
          if (relPath) {
            const bundledEntry = zip.getEntry(`maven/${relPath}`)
            if (bundledEntry) {
              const libDest = join(app.getPath('userData'), 'libraries', relPath)
              if (!fs.existsSync(libDest) || fs.statSync(libDest).size === 0) {
                fs.mkdirSync(require('path').dirname(libDest), { recursive: true })
                fs.writeFileSync(libDest, bundledEntry.getData())
                console.log('Extracted bundled Forge library from installer:', relPath)
              }
            }
          }
        }
        return lib
      })
    }

    // Extract ALL maven/* entries from installer to ensure all Forge JARs are present
    try {
      const allEntries = zip.getEntries()
      for (const entry of allEntries) {
        if (entry.entryName.startsWith('maven/') && !entry.isDirectory) {
          const relPath = entry.entryName.slice('maven/'.length)
          const libDest = join(app.getPath('userData'), 'libraries', relPath)
          if (!fs.existsSync(libDest) || fs.statSync(libDest).size === 0) {
            try {
              fs.mkdirSync(require('path').dirname(libDest), { recursive: true })
              fs.writeFileSync(libDest, entry.getData())
              console.log('[Forge] Extracted from installer:', relPath)
            } catch { /* ok */ }
          }
        }
      }
    } catch (extractErr) {
      console.warn('[Forge] Bulk maven extraction error:', extractErr)
    }

    return profile
  } catch (e) {
    console.error('Failed to extract Forge profile from installer JAR:', e)
    return {
      id: forgeBuild,
      mainClass: 'net.minecraftforge.fml.loading.FMLClientLaunchProvider',
      libraries: []
    } as MCVersionDetails
  }
}

// ---------------------------------------------------------------------------
// NeoForge
// ---------------------------------------------------------------------------
export async function fetchNeoForgeVersions(mcVersion: string): Promise<string[]> {
  try {
    const data = await httpGetString('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge')
    const json = JSON.parse(data) as { versions: string[] }
    // NeoForge version naming:
    //   MC 1.21.1 → NeoForge 21.1.x  (strips the "1." prefix)
    //   MC 26.2   → NeoForge 26.2.x  (uses full version as prefix)
    const prefix = mcVersion.startsWith('1.') 
      ? mcVersion.split('.').slice(1).join('.')   // "1.21.1" → "21.1"
      : mcVersion                                  // "26.2" → "26.2"
    return (json.versions || []).filter((v: string) => v.startsWith(prefix + '.')).reverse()
  } catch { return [] }
}

async function fetchNeoForgeProfile(mcVersion: string, neoforgeVersion: string): Promise<MCVersionDetails> {
  const AdmZip = (await import('adm-zip')).default
  const cacheDir = join(app.getPath('userData'), 'neoforge-cache')
  fs.mkdirSync(cacheDir, { recursive: true })

  // NeoForge installer JAR URL
  const installerUrls = [
    `https://maven.neoforged.net/releases/net/neoforged/neoforge/${neoforgeVersion}/neoforge-${neoforgeVersion}-installer.jar`,
    `https://maven.neoforged.net/net/neoforged/neoforge/${neoforgeVersion}/neoforge-${neoforgeVersion}-installer.jar`,
  ]

  const installerJar = join(cacheDir, `neoforge-${neoforgeVersion}-installer.jar`)

  // Download installer JAR if not cached
  if (!fs.existsSync(installerJar) || fs.statSync(installerJar).size < 50 * 1024) {
    let downloaded = false
    for (const url of installerUrls) {
      try {
        console.log('Downloading NeoForge installer from:', url)
        await downloadFile(url, installerJar)
        if (fs.existsSync(installerJar) && fs.statSync(installerJar).size > 50 * 1024) {
          downloaded = true
          break
        }
      } catch (e) {
        console.warn('Failed to download NeoForge installer from', url, e)
      }
    }
    if (!downloaded) {
      console.warn('Could not download NeoForge installer, using minimal fallback profile')
      return {
        id: `neoforge-${neoforgeVersion}`,
        mainClass: 'net.neoforged.fml.loading.FMLClientLaunchProvider',
        libraries: []
      } as MCVersionDetails
    }
  }

  // Extract version.json from the installer JAR
  try {
    const zip = new AdmZip(installerJar)

    const versionEntry = zip.getEntry('version.json')
    if (!versionEntry) {
      throw new Error('No version.json found in NeoForge installer JAR')
    }

    const jsonStr = versionEntry.getData().toString('utf8')
    const profile = JSON.parse(jsonStr) as MCVersionDetails

    console.log('NeoForge profile extracted from installer. Main class:', profile.mainClass)
    console.log('NeoForge profile libraries count:', profile.libraries?.length)

    if (!profile.mainClass) {
      profile.mainClass = 'net.neoforged.fml.loading.FMLClientLaunchProvider'
    }

    // Extract any bundled libraries from the installer JAR
    if (profile.libraries) {
      profile.libraries = profile.libraries.map((lib: MCLibrary) => {
        if (lib.downloads?.artifact?.url === '') {
          const relPath = lib.downloads.artifact.path
          if (relPath) {
            const bundledEntry = zip.getEntry(`maven/${relPath}`)
            if (bundledEntry) {
              const libDest = join(app.getPath('userData'), 'libraries', relPath)
              if (!fs.existsSync(libDest) || fs.statSync(libDest).size === 0) {
                fs.mkdirSync(require('path').dirname(libDest), { recursive: true })
                fs.writeFileSync(libDest, bundledEntry.getData())
                console.log('Extracted bundled NeoForge library from installer:', relPath)
              }
            }
          }
        }
        return lib
      })
    }

    // Extract ALL maven/* entries from installer
    try {
      const allEntries = zip.getEntries()
      for (const entry of allEntries) {
        if (entry.entryName.startsWith('maven/') && !entry.isDirectory) {
          const relPath = entry.entryName.slice('maven/'.length)
          const libDest = join(app.getPath('userData'), 'libraries', relPath)
          if (!fs.existsSync(libDest) || fs.statSync(libDest).size === 0) {
            try {
              fs.mkdirSync(require('path').dirname(libDest), { recursive: true })
              fs.writeFileSync(libDest, entry.getData())
              console.log('[NeoForge] Extracted from installer:', relPath)
            } catch { /* ok */ }
          }
        }
      }
    } catch (extractErr) {
      console.warn('[NeoForge] Bulk maven extraction error:', extractErr)
    }

    return profile
  } catch (e) {
    console.error('Failed to extract NeoForge profile from installer JAR:', e)
    return {
      id: `neoforge-${neoforgeVersion}`,
      mainClass: 'net.neoforged.fml.loading.FMLClientLaunchProvider',
      libraries: []
    } as MCVersionDetails
  }
}


// ---------------------------------------------------------------------------
// Quilt
// ---------------------------------------------------------------------------
export async function fetchQuiltVersions(mcVersion: string): Promise<string[]> {
  try {
    const data = await httpGetString(`https://meta.quiltmc.org/v3/versions/loader/${mcVersion}`)
    const list = JSON.parse(data) as { loader: { version: string } }[]
    const versions = list.map(e => e.loader.version)

    // Sort: stable releases first (no -beta/-pre suffix), then betas; both groups newest first
    function parseSemver(v: string): { nums: number[], pre: string } {
      const [main, ...preParts] = v.split('-')
      const nums = main.split('.').map(n => parseInt(n, 10) || 0)
      return { nums, pre: preParts.join('-') }
    }
    function compareSemver(a: string, b: string): number {
      const pa = parseSemver(a), pb = parseSemver(b)
      // Stable (no pre) beats pre-release
      const aStable = pa.pre === '', bStable = pb.pre === ''
      if (aStable !== bStable) return aStable ? -1 : 1
      // Compare numeric parts descending (newest first)
      const len = Math.max(pa.nums.length, pb.nums.length)
      for (let i = 0; i < len; i++) {
        const diff = (pb.nums[i] ?? 0) - (pa.nums[i] ?? 0)
        if (diff !== 0) return diff
      }
      // Compare pre-release strings descending
      return pb.pre.localeCompare(pa.pre)
    }

    return versions.sort(compareSemver)
  } catch { return [] }
}

async function fetchQuiltProfile(mcVersion: string, quiltVersion: string): Promise<MCVersionDetails> {
  try {
    const data = await httpGetString(
      `https://meta.quiltmc.org/v3/versions/loader/${mcVersion}/${quiltVersion}/profile/json`
    )
    const profile = JSON.parse(data) as MCVersionDetails
    console.log('Quilt profile:', JSON.stringify({
      mainClass: profile.mainClass,
      librariesCount: profile.libraries?.length,
      libraries: profile.libraries?.slice(0, 5).map(l => l.name)
    }, null, 2))
    
    // Ensure the main class is correct
    if (!profile.mainClass) {
      console.log('Quilt profile missing main class, setting default')
      profile.mainClass = 'org.quiltmc.loader.impl.launch.knot.KnotClient'
    }
    
    return profile
  } catch (e) {
    console.error('Quilt profile fetch error:', e)
    // Try alternative endpoint
    try {
      const altData = await httpGetString(
        `https://meta.quiltmc.org/v3/versions/loader/${mcVersion}/${quiltVersion}/hash/sha256`
      )
      console.log('Quilt hash endpoint response:', altData.substring(0, 100))
    } catch (altError) {
      console.error('Quilt alternative endpoint also failed:', altError)
    }
    
    // Fallback: construct minimal profile
    console.log('Constructing minimal Quilt profile as fallback')
    return {
      id: `${mcVersion}-quilt-${quiltVersion}`,
      mainClass: 'org.quiltmc.loader.impl.launch.knot.KnotClient',
      libraries: [
        {
          name: `org.quiltmc:quilt-loader:${quiltVersion}`,
          downloads: {
            artifact: {
              url: `https://maven.quiltmc.org/repository/release/org/quiltmc/quilt-loader/${quiltVersion}/quilt-loader-${quiltVersion}.jar`,
              path: `org/quiltmc/quilt-loader/${quiltVersion}/quilt-loader-${quiltVersion}.jar`,
              sha1: '',
              size: 0
            }
          }
        }
      ]
    } as MCVersionDetails
  }
}

// ---------------------------------------------------------------------------
// OptiFine
// ---------------------------------------------------------------------------
async function findOptiFineDownloadsForMc(mcVersion: string): Promise<{ version: string; filename: string }[]> {
  try {
    const html = await httpGetString('https://optifine.net/downloads')
    const escaped = mcVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`adloadx\\?f=((?:preview_)?OptiFine_${escaped}_HD_U_([^"'&]+)\\.jar)`, 'g')
    const results: { version: string; filename: string }[] = []
    const seen = new Set<string>()
    let m: RegExpExecArray | null
    while ((m = re.exec(html)) !== null) {
      const filename = m[1]
      const version = m[2]
      if (!seen.has(version)) {
        seen.add(version)
        results.push({ version, filename })
      }
    }
    return results
  } catch { return [] }
}

export async function fetchOptiFineVersions(mcVersion: string): Promise<string[]> {
  const scraped = await findOptiFineDownloadsForMc(mcVersion)
  if (scraped.length > 0) return scraped.map(s => s.version)
  try {
    const data = await httpGetString('https://files.minecraftforge.net/optifine/optifine/maven-metadata.json')
    const meta = JSON.parse(data) as Record<string, string[]>
    return (meta[mcVersion] || []).reverse()
  } catch { return [] }
}

async function downloadOptiFineInstaller(mcVersion: string, optifineVersion: string): Promise<string> {
  const cacheDir = join(app.getPath('userData'), 'optifine-cache')
  fs.mkdirSync(cacheDir, { recursive: true })
  const scraped = await findOptiFineDownloadsForMc(mcVersion)
  const match = scraped.find(s => s.version === optifineVersion) || scraped[0]
  const filename = match?.filename || `OptiFine_${mcVersion}_HD_U_${optifineVersion}.jar`
  const dest = join(cacheDir, filename)
  if (isValidJar(dest)) return dest

  const mirrorHtml = await httpGetString(`https://optifine.net/adloadx?f=${encodeURIComponent(filename)}`)
  const dlMatch = mirrorHtml.match(/downloadx\?f=[^"'\s<>]+/)
  if (!dlMatch) throw new Error(`Could not resolve OptiFine download link for ${filename}`)
  const dlUrl = `https://optifine.net/${dlMatch[0].replace(/&amp;/g, '&')}`
  await downloadFile(dlUrl, dest)
  if (!isValidJar(dest)) throw new Error(`Downloaded OptiFine installer is invalid: ${filename}`)
  return dest
}

// ---------------------------------------------------------------------------
// Authlib-Injector
// ---------------------------------------------------------------------------
const AUTHLIB_EXPECTED_VERSION = '1.2.8'

async function getAuthlibInjector(): Promise<string> {
  const dest = join(app.getPath('userData'), 'authlib-injector.jar')
  const versionFile = join(app.getPath('userData'), 'authlib-injector.version')

  // Check cached version — if outdated or invalid, force re-download
  if (fs.existsSync(dest)) {
    const cachedVersion = fs.existsSync(versionFile)
      ? fs.readFileSync(versionFile, 'utf8').trim() : ''
    if (cachedVersion === AUTHLIB_EXPECTED_VERSION) {
      try {
        const size = fs.statSync(dest).size
        if (size > 100 * 1024) {
          const fd = fs.openSync(dest, 'r')
          const magic = Buffer.alloc(4)
          fs.readSync(fd, magic, 0, 4, 0)
          fs.closeSync(fd)
          if (magic[0] === 0x50 && magic[1] === 0x4B) {
            return dest // Valid and up-to-date
          }
        }
      } catch { /* fall through */ }
    }
    console.log(`[authlib] cached=${cachedVersion}, expected=${AUTHLIB_EXPECTED_VERSION} — re-downloading`)
    try { fs.unlinkSync(dest) } catch { /* ok */ }
    try { fs.unlinkSync(versionFile) } catch { /* ok */ }
  }

  sendProgress('Downloading authlib-injector...', 0)

  const downloadUrls = [
    `https://github.com/yushijinhun/authlib-injector/releases/download/v${AUTHLIB_EXPECTED_VERSION}/authlib-injector-${AUTHLIB_EXPECTED_VERSION}.jar`,
    'https://github.com/yushijinhun/authlib-injector/releases/latest/download/authlib-injector.jar',
    'https://github.com/yushijinhun/authlib-injector/releases/download/v1.2.7/authlib-injector-1.2.7.jar',
    'https://github.com/yushijinhun/authlib-injector/releases/download/v1.2.6/authlib-injector-1.2.6.jar',
    'https://github.com/yushijinhun/authlib-injector/releases/download/v1.2.5/authlib-injector-1.2.5.jar',
  ]

  let lastError: Error | null = null
  for (const url of downloadUrls) {
    try {
      console.log('Downloading authlib-injector from:', url)
      await downloadFile(url, dest, (p) => sendProgress('Downloading authlib-injector...', p))
      if (fs.existsSync(dest) && fs.statSync(dest).size > 100 * 1024) {
        const fd = fs.openSync(dest, 'r')
        const magic = Buffer.alloc(4)
        fs.readSync(fd, magic, 0, 4, 0)
        fs.closeSync(fd)
        if (magic[0] === 0x50 && magic[1] === 0x4B) {
          // Write version marker so next launch skips re-download
          const ver = url.match(/v(\d+\.\d+\.\d+)/)
          fs.writeFileSync(versionFile, ver ? ver[1] : AUTHLIB_EXPECTED_VERSION)
          console.log('authlib-injector downloaded and verified successfully from:', url)
          sendProgress('authlib-injector ready', 100)
          return dest
        }
      }
      try { fs.unlinkSync(dest) } catch { /* ok */ }
    } catch (e) {
      lastError = e as Error
      console.warn('Failed to download authlib-injector from', url, e)
      try { if (fs.existsSync(dest)) fs.unlinkSync(dest) } catch { /* ok */ }
    }
  }

  throw new Error(`Failed to download authlib-injector.jar. Last error: ${lastError?.message}`)
}


// ---------------------------------------------------------------------------
// Argument builder
// ---------------------------------------------------------------------------
// Windows short path helper — avoids Java 8 unicode issues in java.library.path
// Java 8 on Windows can fail to load zip.dll when the path contains non-ASCII chars (e.g. İ)
// ---------------------------------------------------------------------------
function getWindowsShortPath(longPath: string): string {
  if (process.platform !== 'win32') return longPath
  try {
    const { execSync } = require('child_process') as { execSync: (cmd: string, opts: { encoding: string }) => string }
    const safe = longPath.replace(/"/g, '')
    const raw = execSync(`cmd /c for %f in ("${safe}") do @echo %~sf`, { encoding: 'utf8' })
    const sp = raw.trim().split(/\r?\n/).pop()?.trim() || ''
    return (sp && !sp.includes('%') && sp.length > 2) ? sp : longPath
  } catch { return longPath }
}

// ---------------------------------------------------------------------------
function buildArgs(
  details: MCVersionDetails,
  opts: {
    gameDir: string; nativesDir: string; assetsDir: string; javaBinDir: string
    classpath: string; username: string; uuid: string; accessToken: string
    memMin: number; memMax: number; jvmArgs: string[]; authlibPath?: string
    fabricProfile?: MCVersionDetails; forgeProfile?: MCVersionDetails; neoforgeProfile?: MCVersionDetails; quiltProfile?: MCVersionDetails; optifineProfile?: MCVersionDetails; userType?: string
    neoforgeVersion?: string; forgeVersion?: string; mcVersion?: string
  }
): { jvmArgs: string[]; gameArgs: string[] } {
  const profile = opts.fabricProfile || opts.forgeProfile || opts.neoforgeProfile || opts.quiltProfile || opts.optifineProfile || details
  const mainClass = profile.mainClass || details.mainClass

  // java.library.path: for Java 8, Unicode chars in the path can prevent zip.dll from being found.
  // Use Windows 8.3 short paths to avoid this. Also add jre\bin if this is a JDK (JDK outer bin\ lacks zip.dll).
  const shortBin = getWindowsShortPath(opts.javaBinDir)
  const shortNatives = getWindowsShortPath(opts.nativesDir)
  // Detect JDK structure: jdk8u...\bin\ has jdk8u...\jre\bin\zip.dll sibling
  const potentialJreBin = join(opts.javaBinDir, '..', 'jre', 'bin')
  let javaLibPath: string
  if (fs.existsSync(join(potentialJreBin, 'zip.dll'))) {
    const shortJreBin = getWindowsShortPath(potentialJreBin)
    javaLibPath = `${shortBin};${shortJreBin};${shortNatives}`
  } else {
    javaLibPath = `${shortBin};${shortNatives}`
  }

  const jvmArgs: string[] = [
    `-Xms${opts.memMin}m`,
    `-Xmx${opts.memMax}m`,
    `-Djava.library.path=${javaLibPath}`,
    '-Dos.name=Windows 10',
    '-Dos.version=10.0',
    '-Dfile.encoding=UTF-8',
    '-Dminecraft.launcher.brand=multicolor-launcher',
    '-Dminecraft.launcher.version=1.0.0',
    `-cp`, opts.classpath
  ]

  // NeoForge FML system properties — without these FML fails with "version is null"
  if (opts.neoforgeVersion) {
    const libDir = getWindowsShortPath(join(app.getPath('userData'), 'libraries'))
    jvmArgs.push(
      `-Dneoforge.version=${opts.neoforgeVersion}`,
      `-Dfml.neoForgeVersion=${opts.neoforgeVersion}`,
      `-DlibraryDirectory=${libDir}`,
      opts.mcVersion ? `-Dfml.mcVersion=${opts.mcVersion}` : '',
    )
  }
  // Forge FML system properties
  if (opts.forgeVersion) {
    const libDir = getWindowsShortPath(join(app.getPath('userData'), 'libraries'))
    // Strip MC prefix from forge version if needed (e.g. "26.2-65.1.3" -> "65.1.3")
    const pureForgeVersion = opts.mcVersion && opts.forgeVersion.startsWith(`${opts.mcVersion}-`)
      ? opts.forgeVersion.slice(opts.mcVersion.length + 1)
      : opts.forgeVersion
    jvmArgs.push(
      `-Dforge.version=${pureForgeVersion}`,
      `-Dfml.forgeVersion=${pureForgeVersion}`,
      `-DlibraryDirectory=${libDir}`,
      opts.mcVersion ? `-Dfml.mcVersion=${opts.mcVersion}` : '',
    )
  }

  // NeoForge / Forge profile JVM args (e.g. --add-opens, --add-exports, -XX:+UseCompactObjectHeaders)
  const loaderJvmProfile = opts.neoforgeProfile || opts.forgeProfile
  if (loaderJvmProfile?.arguments?.jvm) {
    const shortLibDir = getWindowsShortPath(join(app.getPath('userData'), 'libraries'))
    for (const arg of loaderJvmProfile.arguments.jvm) {
      if (typeof arg === 'string') {
        const sub = arg.replaceAll('${library_directory}', shortLibDir)
        if (sub && !sub.startsWith('${') && !jvmArgs.includes(sub)) {
          jvmArgs.push(sub)
        }
      }
    }
  }

  if (opts.authlibPath) {
    jvmArgs.unshift(`-javaagent:${opts.authlibPath}=ely.by`)
  }

  jvmArgs.push(...opts.jvmArgs.filter(Boolean))

  const vars: Record<string, string> = {
    '${auth_player_name}': opts.username,
    '${version_name}': details.id,
    '${game_directory}': opts.gameDir,
    '${assets_root}': opts.assetsDir,
    '${assets_index_name}': details.assetIndex.id,
    '${auth_uuid}': opts.uuid,
    '${auth_access_token}': opts.accessToken,
    '${user_type}': opts.userType || 'legacy',
    '${version_type}': details.type,
    '${resolution_width}': '854',
    '${resolution_height}': '480'
  }

  function substituteVars(s: string): string {
    return Object.entries(vars).reduce((acc, [k, v]) => acc.replaceAll(k, v), s)
  }

  const gameArgs: string[] = []

  // For 1.21+, use only new-style arguments to avoid "Only one quick play option can be specified" error
  const isNewStyle = details.arguments?.game && details.arguments.game.length > 0

  if (isNewStyle) {
    let quickPlayOption: string | null = null

    for (const arg of details.arguments.game) {
      if (typeof arg === 'string') {
        const substituted = substituteVars(arg)
        // Skip demo-related quick play options to prevent demo mode
        if (substituted.includes('demo')) continue
        // Only keep the first quick play option, skip others
        if (substituted.startsWith('--quickPlay')) {
          if (!quickPlayOption) {
            quickPlayOption = substituted
            gameArgs.push(substituted)
          }
        } else {
          gameArgs.push(substituted)
        }
      } else if (arg && typeof arg === 'object') {
        const a = arg as { rules?: { action: string; features?: Record<string, boolean> }[]; value: string | string[] }
        // Skip feature-gated args (is_demo_user, has_quick_plays_support, has_custom_resolution, etc.)
        // because we don't populate ${quickPlayPath}, ${quickPlaySingleplayer}, etc.
        const allowed = !a.rules || a.rules.every(r => r.action === 'allow' && !r.features)
        if (allowed) {
          const vals = Array.isArray(a.value) ? a.value : [a.value]
          for (const val of vals) {
            const substituted = substituteVars(val)
            if (substituted.includes('demo')) continue
            gameArgs.push(substituted)
          }
        }
      }
    }
  } else if (details.minecraftArguments) {
    const args = details.minecraftArguments.split(' ').map(substituteVars)
    // Filter out demo-related arguments
    gameArgs.push(...args.filter(arg => !arg.includes('demo')))
  }

  // Append Forge / NeoForge profile game args (e.g. --launchTarget forgeclient, --fml.forgeVersion ...)
  // Do NOT deduplicate values against vanilla gameArgs (e.g. "26.2" appears in both --version and --fml.mcVersion).
  const loaderProfile = opts.forgeProfile || opts.neoforgeProfile
  if (loaderProfile?.arguments?.game) {
    for (const arg of loaderProfile.arguments.game) {
      if (typeof arg === 'string') {
        const sub = substituteVars(arg)
        if (sub && !sub.startsWith('${')) {
          gameArgs.push(sub)
        }
      }
    }
  }

  // Force-add critical FML command-line args for NeoForge.
  // NeoForge GameLocator reads these via its option parser — NOT from System.getProperty().
  // Without them as game args (not JVM -D flags), FML fails with "fml.mcVersion must be present".
  if (opts.neoforgeVersion && opts.mcVersion) {
    if (!gameArgs.includes('--fml.neoForgeVersion')) {
      gameArgs.push('--fml.neoForgeVersion', opts.neoforgeVersion)
    }
    if (!gameArgs.includes('--fml.mcVersion')) {
      gameArgs.push('--fml.mcVersion', opts.mcVersion)
    }
  }

  // Force-add --fml.forgeVersion / --fml.mcVersion for Forge if missing from profile args
  if (opts.forgeVersion && opts.mcVersion) {
    const pureForgeVer = opts.mcVersion && opts.forgeVersion.startsWith(`${opts.mcVersion}-`)
      ? opts.forgeVersion.slice(opts.mcVersion.length + 1)
      : opts.forgeVersion
    if (!gameArgs.includes('--fml.forgeVersion')) {
      gameArgs.push('--fml.forgeVersion', pureForgeVer)
    }
    if (!gameArgs.includes('--fml.mcVersion')) {
      gameArgs.push('--fml.mcVersion', opts.mcVersion)
    }
  }

  // Append OptiFine tweaker class if launching OptiFine
  if (opts.optifineProfile && !gameArgs.includes('--tweakClass')) {
    gameArgs.push('--tweakClass', 'optifine.OptiFineTweaker')
  }

  // Remove any remaining unresolved ${...} placeholders AND their preceding --flag
  const finalGameArgs: string[] = []
  for (let i = 0; i < gameArgs.length; i++) {
    const arg = gameArgs[i]
    if (/^\$\{[^}]+\}$/.test(arg)) {
      // If previous pushed item was a --flag expecting this placeholder as its value, pop it too
      if (finalGameArgs.length > 0 && finalGameArgs[finalGameArgs.length - 1].startsWith('--')) {
        finalGameArgs.pop()
      }
      continue
    }
    finalGameArgs.push(arg)
  }

  return { jvmArgs, gameArgs: finalGameArgs, mainClass }
}

// ---------------------------------------------------------------------------
// Main launch function
// ---------------------------------------------------------------------------
export async function launchInstance(instanceId: string): Promise<void> {
  const instance = getInstance(instanceId)
  if (!instance) throw new Error(`Instance ${instanceId} not found`)

  let isNewMajorMc = false

  const config = getConfig()
  const auth = config.auth
  const userData = app.getPath('userData')
  const libsDir = join(userData, 'libraries')
  const assetsDir = join(userData, 'assets')
  const versionsDir = join(userData, 'versions')
  const nativesDir = join(userData, 'natives', instance.id)

  fs.mkdirSync(libsDir, { recursive: true })
  fs.mkdirSync(assetsDir, { recursive: true })
  fs.mkdirSync(versionsDir, { recursive: true })
  fs.mkdirSync(nativesDir, { recursive: true })
  fs.mkdirSync(instance.gamePath, { recursive: true })

  // Fetch version details
  sendProgress('Fetching version info...', 5)
  const manifest = await fetchVersionManifest()
  const versionEntry = manifest.versions.find(v => v.id === instance.version)
  if (!versionEntry) throw new Error(`Version ${instance.version} not found in manifest`)
  const details = await fetchVersionDetails(versionEntry.url, instance.version)

  // ── Early compatibility checks ──────────────────────────────────────────────
  // These loaders have hard incompatibilities with certain MC versions
  // Check BEFORE downloading anything to give a clear error message

  // Detect snapshot / pre-release versions (not in 1.x.x format and not pure digits)
  const isSnapshotMc = !/^1\.\d+(\.\d+)?$/.test(instance.version) && !/^\d+\.\d+$/.test(instance.version)
  // Detect new-style major versions (like 26.x, 27.x — Java 25 bytecode)
  const mcMajorNum = parseInt(instance.version.split('.')[0], 10)
  isNewMajorMc = !isNaN(mcMajorNum) && mcMajorNum >= 24  // 24.x+ compiled with Java 21+
  // isWeeklySnapshot: true for "26w04a", "24w10a" etc (NOT stable 26.x or 1.x.x)
  const isWeeklySnapshot = /^\d{2}w\d{2}[a-z]$/.test(instance.version)

  if (instance.loader === 'forge' && isWeeklySnapshot) {
    throw new Error(
      `❌ Forge "${instance.version}" ile uyumlu değil!\n\n` +
      `Forge, haftalık snapshot sürümlerini (${instance.version} gibi) desteklemez.\n` +
      `Kararlı bir sürüm (26.x veya 1.x.x) kullanın.`
    )
  }

  // OptiFine is supported on both legacy (Java 8) and modern (launchwrapper-of) versions.

  if (instance.loader === 'quilt' && instance.loaderVersion && isNewMajorMc) {
    const qParts = instance.loaderVersion.split(/[.-]/)
    const qMajor = parseInt(qParts[0], 10)
    const qMinor = parseInt(qParts[1] || '0', 10)
    if (qMajor === 0 && qMinor < 26) {
      throw new Error(
        `Quilt ${instance.loaderVersion} MC ${instance.version} icin cok eski.\n\n` +
        `MC 24+ icin Quilt 0.26 veya daha yeni gerekli.\n` +
        `Instance'i duzenleyin ve loader version olarak 0.30.1 secin.`
      )
    }
  }
  // ────────────────────────────────────────────────────────────────────────────


  // Determine Java version and path
  const recommendedMajor = (instance.javaRuntimeMajor as 8|11|17|21) || (instance.javaVersion as 8|11|17|21) || getRecommendedJava(instance.version)

  // Special handling for very old versions (like 1.0) that have native library issues
  const isOldVersion = instance.version.startsWith('1.0') || instance.version.startsWith('b1.') || instance.version.startsWith('a1.')

  // Loader-specific Java version overrides
  let javaMajor = isOldVersion ? 8 : recommendedMajor

  if (instance.loader === 'optifine') {
    // Old OptiFine (MC 1.12.2 and below) uses launchwrapper which requires Java 8.
    // Newer OptiFine (1.13+) runs as a Forge mod and uses the recommended Java.
    const mcVersionNum = parseFloat(instance.version.replace(/^1\./, ''))
    const isOldOptiFine = instance.version.startsWith('1.') && mcVersionNum <= 12.99
    if (isOldOptiFine) {
      javaMajor = 8
      sendProgress('OptiFine (1.12 ve altı) Java 8 gerektiriyor...', 5)
    }
  }

  let javaExe = getRuntimePath(javaMajor)
  if (!javaExe) {
    sendProgress(`Downloading Java ${javaMajor}...`, 10)
    javaExe = await downloadRuntime(javaMajor as 8 | 11 | 17 | 21)
  }

  // Validate Java executable exists and is accessible
  if (!fs.existsSync(javaExe)) {
    throw new Error(`Java executable not found at ${javaExe}. Please reinstall Java ${javaMajor}.`)
  }


  // For Java 8 on Windows: the Unicode character İ in the user's home path causes
  // java.library.path and JVM home resolution to fail.
  // Fix: put JRE at C:\Users\Public\multicolor-launcher\j8jre (100% ASCII & user-writable).
  if (javaMajor === 8 && process.platform === 'win32') {
    const javaBinDir = javaExe.substring(0, javaExe.lastIndexOf('\\'))
    const hasNonAscii = /[^\x00-\x7F]/.test(javaBinDir)
    if (hasNonAscii) {
      const jreRoot = javaBinDir.replace(/\\bin$/i, '')
      const safeBase = 'C:\\Users\\Public\\multicolor-launcher'
      const asciiJre = join(safeBase, 'j8jre')
      const javaExeName = javaExe.substring(javaExe.lastIndexOf('\\') + 1)
      try {
        fs.mkdirSync(safeBase, { recursive: true })
        // Try fast junction first
        if (!fs.existsSync(join(asciiJre, 'bin', 'zip.dll'))) {
          try {
            if (fs.existsSync(asciiJre)) {
              execSync(`powershell -NoProfile -Command "Remove-Item '${asciiJre}' -Recurse -Force"`, { stdio: 'pipe' })
            }
            execSync(`powershell -NoProfile -Command "New-Item -ItemType Junction -Path '${asciiJre}' -Target '${jreRoot}' -Force | Out-Null"`, { stdio: 'pipe' })
          } catch { /* junction failed, fall through to copy */ }
        }
        // If junction didn't work, copy the JRE to C:\Users\Public\multicolor-launcher\j8jre
        if (!fs.existsSync(join(asciiJre, 'bin', 'zip.dll'))) {
          fs.cpSync(jreRoot, asciiJre, { recursive: true })
        }
        if (fs.existsSync(join(asciiJre, 'bin', 'zip.dll')) && fs.existsSync(join(asciiJre, 'bin', 'java.dll'))) {
          javaExe = join(asciiJre, 'bin', javaExeName)
          console.log(`[Java8] Using ASCII JRE: ${javaExe}`)
        }
      } catch (j8Err) {
        console.warn('[Java8] Could not prepare Public ASCII JRE:', j8Err)
        // Fallback to user's ASCII JDK8 if present
        for (const cand of ['C:\\niga\\jdk8\\jre\\bin\\java.exe', 'C:\\niga\\jdk8\\bin\\java.exe']) {
          if (fs.existsSync(cand) && fs.existsSync(join(cand.substring(0, cand.lastIndexOf('\\')), 'zip.dll'))) {
            javaExe = cand
            break
          }
        }
      }
    }
  }

  // Download client jar
  const clientJarDir = join(versionsDir, instance.version)
  fs.mkdirSync(clientJarDir, { recursive: true })
  const clientJar = join(clientJarDir, `${instance.version}.jar`)
  if (!fs.existsSync(clientJar) || sha1File(clientJar) !== details.downloads.client.sha1) {
    sendProgress('Downloading client...', 15)
    await downloadFile(details.downloads.client.url, clientJar)
  }

  // Download libraries
  sendProgress('Downloading libraries...', 20)
  const done = { n: 0 }
  const libClasspath = await downloadLibraries(details.libraries, libsDir, details.libraries.length, done)
  
  // Clean and recreate natives directory to ensure fresh extraction
  try {
    if (fs.existsSync(nativesDir)) {
      fs.rmSync(nativesDir, { recursive: true, force: true })
    }
  } catch { /* ignore */ }
  fs.mkdirSync(nativesDir, { recursive: true })
  
  await downloadNatives(details.libraries, libsDir, nativesDir)

  // Fabric: merge profile libraries
  let fabricProfile: MCVersionDetails | undefined
  let fabricLibClasspath: string[] = []
  if (instance.loader === 'fabric' && instance.loaderVersion) {
    sendProgress('Setting up Fabric...', 60)
    try {
      fabricProfile = await fetchFabricProfile(instance.version, instance.loaderVersion)
      if (!fabricProfile) {
        throw new Error(`Failed to fetch Fabric profile for ${instance.version} ${instance.loaderVersion}`)
      }

      console.log('Fabric profile libraries:', fabricProfile.libraries?.map(l => l.name))

      // Download all Fabric libraries — downloadLibraries now handles Maven-coord-only entries
      // (including ASM, intermediary, and the loader itself) via MAVEN_REPOS fallback
      fabricLibClasspath = await downloadLibraries(
        fabricProfile.libraries || [],
        libsDir,
        fabricProfile.libraries?.length || 0,
        done
      )

      // Always ensure fabric-loader JAR is present — add it explicitly if not already in classpath
      const fabricLoaderPath = join(
        libsDir,
        'net/fabricmc/fabric-loader',
        instance.loaderVersion,
        `fabric-loader-${instance.loaderVersion}.jar`
      )
      if (!fabricLibClasspath.includes(fabricLoaderPath)) {
        if (!fs.existsSync(fabricLoaderPath) || fs.statSync(fabricLoaderPath).size === 0) {
          try {
            const fabricLoaderUrl = `https://maven.fabricmc.net/net/fabricmc/fabric-loader/${instance.loaderVersion}/fabric-loader-${instance.loaderVersion}.jar`
            fs.mkdirSync(require('path').dirname(fabricLoaderPath), { recursive: true })
            await downloadFile(fabricLoaderUrl, fabricLoaderPath)
            console.log('Explicitly downloaded Fabric loader JAR:', fabricLoaderPath)
          } catch (e) {
            console.error('Failed to download Fabric loader JAR:', e)
          }
        }
        if (fs.existsSync(fabricLoaderPath) && fs.statSync(fabricLoaderPath).size > 0) {
          fabricLibClasspath.unshift(fabricLoaderPath) // prepend so it takes priority
          console.log('Added Fabric loader to classpath:', fabricLoaderPath)
        }
      }

      console.log('Fabric classpath count:', fabricLibClasspath.length)
    } catch (e) {
      console.error('Fabric setup error:', e)
      throw new Error(`Failed to set up Fabric: ${(e as Error).message}`)
    }
  }


  // Forge: merge profile libraries
  let forgeProfile: MCVersionDetails | undefined
  let forgeLibClasspath: string[] = []
  if (instance.loader === 'forge' && instance.loaderVersion) {
    sendProgress('Setting up Forge...', 65)
    try {
      forgeProfile = await fetchForgeProfile(instance.version, instance.loaderVersion)
      if (!forgeProfile) throw new Error(`Failed to fetch Forge profile`)
      console.log('Forge profile main class:', forgeProfile.mainClass)
      forgeLibClasspath = await downloadLibraries(forgeProfile.libraries || [], libsDir, forgeProfile.libraries?.length || 0, done)

      // ── Forge Binary Patching ──────────────────────────────────────────────
      // Forge's ForgeProdLaunchHandler requires a binary-patched Minecraft JAR
      // (contains .forge_patched_minecraft resource). The Forge installer creates
      // this via its binarypatcher processor.
      sendProgress('Running Forge binary patcher...', 67)
      try {
        const forgeBuildStr = instance.loaderVersion.startsWith(`${instance.version}-`)
          ? instance.loaderVersion
          : `${instance.version}-${instance.loaderVersion}`
        const patchedJarPath = join(libsDir, 'net', 'minecraftforge', 'forge', forgeBuildStr, `forge-${forgeBuildStr}-client.jar`)
        const AdmZip = (await import('adm-zip')).default

        // Check if patchedJarPath exists AND already has .forge_patched_minecraft marker
        let needsPatch = !fs.existsSync(patchedJarPath) || fs.statSync(patchedJarPath).size < 1024
        if (!needsPatch) {
          try {
            const checkZip = new AdmZip(patchedJarPath)
            if (!checkZip.getEntry('.forge_patched_minecraft')) needsPatch = true
          } catch { needsPatch = true }
        }

        if (needsPatch) {
          const installerJar = join(app.getPath('userData'), 'forge-cache', `forge-${forgeBuildStr}-installer.jar`)
          if (fs.existsSync(installerJar)) {
            const zip = new AdmZip(installerJar)
            const installProfileEntry = zip.getEntry('install_profile.json')
            if (installProfileEntry) {
              const installProfile = JSON.parse(installProfileEntry.getData().toString('utf8'))
              const processors: {jar?: string; sides?: string[]; args?: string[]}[] = installProfile.processors || []
              const binPatcherProc = processors.find(p =>
                p.jar?.includes('binarypatcher') && (!p.sides || p.sides.includes('client'))
              )
              if (binPatcherProc?.jar) {
                const [bpGroup, bpArtifact, bpVersion, bpClassifier] = binPatcherProc.jar.split(':')
                const bpGroupPath = bpGroup.replace(/\./g, '/')
                const bpFileName = bpClassifier ? `${bpArtifact}-${bpVersion}-${bpClassifier}.jar` : `${bpArtifact}-${bpVersion}.jar`
                const bpJarPath = join(libsDir, bpGroupPath, bpArtifact, bpVersion, bpFileName)

                if (!fs.existsSync(bpJarPath) || fs.statSync(bpJarPath).size < 1024) {
                  const bpUrl = `https://maven.minecraftforge.net/${bpGroupPath}/${bpArtifact}/${bpVersion}/${bpFileName}`
                  fs.mkdirSync(require('path').dirname(bpJarPath), { recursive: true })
                  try { await downloadFile(bpUrl, bpJarPath) } catch (e) { console.warn('[Forge] Failed to download binarypatcher:', e) }
                }

                if (fs.existsSync(bpJarPath)) {
                  const tempDir = join(app.getPath('userData'), 'forge-temp')
                  fs.mkdirSync(tempDir, { recursive: true })
                  const binPatchSrc = installProfile.data?.BINPATCH?.client || '/data/client.lzma'
                  const binPatchEntry = zip.getEntry(binPatchSrc.replace(/^\//, ''))
                  if (binPatchEntry) {
                    const binPatchFile = join(tempDir, 'client.lzma')
                    fs.writeFileSync(binPatchFile, binPatchEntry.getData())
                    const mcJarPath = join(versionsDir, instance.version, `${instance.version}.jar`)
                    fs.mkdirSync(require('path').dirname(patchedJarPath), { recursive: true })
                    const patchArgs = `--clean "${mcJarPath}" --output "${patchedJarPath}" --apply "${binPatchFile}" --data --unpatched --store --marker .forge_patched_minecraft`
                    let patchedOk = false
                    try {
                      execSync(`"${javaExe}" -jar "${bpJarPath}" ${patchArgs}`, { stdio: 'pipe', timeout: 120000 })
                      patchedOk = true
                    } catch {
                      // Non-fatjar binarypatcher: download install_profile.libraries and run via -cp + Main-Class
                      try {
                        const procLibs = await downloadLibraries(installProfile.libraries || [], libsDir, installProfile.libraries?.length || 0, done)
                        const bpZip = new AdmZip(bpJarPath)
                        const manifestTxt = bpZip.getEntry('META-INF/MANIFEST.MF')?.getData().toString('utf8') || ''
                        const mainMatch = manifestTxt.match(/Main-Class:\s*(\S+)/)
                        if (mainMatch) {
                          const cp = [bpJarPath, ...procLibs].filter(Boolean).join(';')
                          execSync(`"${javaExe}" -cp "${cp}" ${mainMatch[1]} ${patchArgs}`, { stdio: 'pipe', timeout: 120000 })
                          patchedOk = true
                        }
                      } catch (e2) { console.warn('[Forge] Binary patcher -cp fallback failed:', e2) }
                    }
                    if (patchedOk) console.log('[Forge] Binary patching complete:', patchedJarPath)
                  }
                }
              }
            }
          }
        }

        if (fs.existsSync(patchedJarPath) && fs.statSync(patchedJarPath).size > 1024) {
          if (!forgeLibClasspath.includes(patchedJarPath)) {
            forgeLibClasspath.unshift(patchedJarPath)
            console.log('[Forge] Added patched MC JAR to classpath:', patchedJarPath)
          }
        }
      } catch (patchError) {
        console.warn('[Forge] Binary patching step failed (will try anyway):', patchError)
      }
      // ──────────────────────────────────────────────────────────────────────

      // Explicitly ensure Forge universal/client JAR is present
      const forgeBuild = instance.loaderVersion.startsWith(`${instance.version}-`)
        ? instance.loaderVersion
        : `${instance.version}-${instance.loaderVersion}`
      const forgeJarPath = join(libsDir, `net/minecraftforge/forge/${forgeBuild}/forge-${forgeBuild}.jar`)
      const forgeUniversalPath = join(libsDir, `net/minecraftforge/forge/${forgeBuild}/forge-${forgeBuild}-universal.jar`)
      const forgeClientPath = join(libsDir, `net/minecraftforge/forge/${forgeBuild}/forge-${forgeBuild}-client.jar`)
      const forgeJarExists = (p: string) => fs.existsSync(p) && fs.statSync(p).size > 0
      if (!forgeJarExists(forgeJarPath) && !forgeJarExists(forgeUniversalPath) && !forgeJarExists(forgeClientPath)) {
        // Try to extract from cached installer JAR
        try {
          const AdmZip = (await import('adm-zip')).default
          const installerJar = join(app.getPath('userData'), 'forge-cache', `forge-${forgeBuild}-installer.jar`)
          if (fs.existsSync(installerJar)) {
            const zip = new AdmZip(installerJar)
            for (const relPath of [
              `maven/net/minecraftforge/forge/${forgeBuild}/forge-${forgeBuild}.jar`,
              `maven/net/minecraftforge/forge/${forgeBuild}/forge-${forgeBuild}-universal.jar`,
              `maven/net/minecraftforge/forge/${forgeBuild}/forge-${forgeBuild}-client.jar`,
            ]) {
              const entry = zip.getEntry(relPath)
              if (entry) {
                const destPath = join(libsDir, relPath.replace('maven/', ''))
                fs.mkdirSync(require('path').dirname(destPath), { recursive: true })
                fs.writeFileSync(destPath, entry.getData())
                forgeLibClasspath.unshift(destPath)
                console.log('Extracted Forge JAR from installer:', destPath)
                break
              }
            }
          }
        } catch (e) { console.error('Failed to extract Forge JAR from installer:', e) }
      } else {
        // Add whichever exists
        for (const p of [forgeJarPath, forgeUniversalPath, forgeClientPath]) {
          if (forgeJarExists(p) && !forgeLibClasspath.includes(p)) {
            forgeLibClasspath.unshift(p)
            console.log('Added Forge JAR to classpath:', p)
            break
          }
        }
      }
      console.log('Forge classpath count:', forgeLibClasspath.length)
    } catch (e) {
      console.error('Forge setup error:', e)
      throw new Error(`Failed to set up Forge: ${(e as Error).message}`)
    }
  }


  // NeoForge: merge profile libraries
  let neoforgeProfile: MCVersionDetails | undefined
  let neoforgeLibClasspath: string[] = []
  if (instance.loader === 'neoforge' && instance.loaderVersion) {
    sendProgress('Setting up NeoForge...', 68)
    try {
      neoforgeProfile = await fetchNeoForgeProfile(instance.version, instance.loaderVersion)
      if (!neoforgeProfile) {
        throw new Error(`Failed to fetch NeoForge profile for ${instance.version} ${instance.loaderVersion}`)
      }
      console.log('NeoForge profile main class:', neoforgeProfile.mainClass)
      neoforgeLibClasspath = await downloadLibraries(neoforgeProfile.libraries || [], libsDir, neoforgeProfile.libraries?.length || 0, done)

      // ── NeoForge PROCESS_MINECRAFT_JAR ──────────────────────────────────────
      // NeoForge 26.x requires installertools PROCESS_MINECRAFT_JAR to produce
      // net.neoforged:minecraft-client-patched:<ver> (contains DetectedVersion, Minecraft.class, etc.)
      sendProgress('Running NeoForge Minecraft processor...', 69)
      try {
        const nfPatchedJar = join(libsDir, 'net', 'neoforged', 'minecraft-client-patched', instance.loaderVersion, `minecraft-client-patched-${instance.loaderVersion}.jar`)
        if (!fs.existsSync(nfPatchedJar) || fs.statSync(nfPatchedJar).size < 1024) {
          const AdmZip = (await import('adm-zip')).default
          const installerJar = join(app.getPath('userData'), 'neoforge-cache', `neoforge-${instance.loaderVersion}-installer.jar`)
          if (fs.existsSync(installerJar)) {
            const zip = new AdmZip(installerJar)
            const ipEntry = zip.getEntry('install_profile.json')
            if (ipEntry) {
              const ip = JSON.parse(ipEntry.getData().toString('utf8'))
              const procs: { jar?: string; sides?: string[]; args?: string[] }[] = ip.processors || []
              const proc = procs.find(p => p.jar?.includes('installertools') && (!p.sides || p.sides.includes('client')))
              if (proc?.jar) {
                const [g, a, v, c] = proc.jar.split(':')
                const gPath = g.replace(/\./g, '/')
                const fileName = c ? `${a}-${v}-${c}.jar` : `${a}-${v}.jar`
                const itJar = join(libsDir, gPath, a, v, fileName)
                if (!fs.existsSync(itJar) || fs.statSync(itJar).size < 1024) {
                  fs.mkdirSync(require('path').dirname(itJar), { recursive: true })
                  await downloadFile(`https://maven.neoforged.net/releases/${gPath}/${a}/${v}/${fileName}`, itJar)
                }
                const binPatchSrc = (ip.data?.BINPATCH?.client || '/data/client.lzma').replace(/^\//, '')
                const bpEntry = zip.getEntry(binPatchSrc)
                if (bpEntry && fs.existsSync(itJar)) {
                  const tempDir = join(app.getPath('userData'), 'neoforge-temp')
                  fs.mkdirSync(tempDir, { recursive: true })
                  const binPatchFile = join(tempDir, 'client.lzma')
                  fs.writeFileSync(binPatchFile, bpEntry.getData())
                  const mcJarPath = join(versionsDir, instance.version, `${instance.version}.jar`)
                  fs.mkdirSync(require('path').dirname(nfPatchedJar), { recursive: true })
                  const cmd = `"${javaExe}" -jar "${itJar}" --task PROCESS_MINECRAFT_JAR --no-mod-manifest --input "${mcJarPath}" --output "${nfPatchedJar}" --extract-libraries-to "${libsDir}" --apply-patches "${binPatchFile}"`
                  console.log('[NeoForge] Running installertools:', cmd)
                  execSync(cmd, { stdio: 'pipe', timeout: 180000 })
                  console.log('[NeoForge] Patched MC JAR created:', nfPatchedJar)
                }
              }
            }
          }
        }
        // NOTE: Do NOT add minecraft-client-patched OR neoforge-universal to neoforgeLibClasspath (-cp)!
        // In FML 11 (NeoForge 26.x), GameLocator only runs locateProductionMinecraft() when NEITHER jar is on -cp,
        // and loads both from -DlibraryDirectory. Ensure neoforge-universal is downloaded on disk in libsDir.
        const nfUniversal = join(libsDir, 'net', 'neoforged', 'neoforge', instance.loaderVersion, `neoforge-${instance.loaderVersion}-universal.jar`)
        if (!isValidJar(nfUniversal)) {
          try { if (fs.existsSync(nfUniversal)) fs.unlinkSync(nfUniversal) } catch { /* ok */ }
          try {
            fs.mkdirSync(require('path').dirname(nfUniversal), { recursive: true })
            await downloadFile(`https://maven.neoforged.net/releases/net/neoforged/neoforge/${instance.loaderVersion}/neoforge-${instance.loaderVersion}-universal.jar`, nfUniversal)
          } catch { /* ok */ }
        }
        neoforgeLibClasspath = neoforgeLibClasspath.filter(p => !p.includes('neoforge-') && !p.includes('minecraft-client-patched'))
        // Remove any corrupt neoforge-*-client.jar left by earlier failed downloads
        const nfClient = join(libsDir, 'net', 'neoforged', 'neoforge', instance.loaderVersion, `neoforge-${instance.loaderVersion}-client.jar`)
        if (fs.existsSync(nfClient) && !isValidJar(nfClient)) {
          try { fs.unlinkSync(nfClient) } catch { /* ok */ }
        }
      } catch (nfPatchErr) {
        console.warn('[NeoForge] PROCESS_MINECRAFT_JAR failed:', nfPatchErr)
      }
      // ────────────────────────────────────────────────────────────────────────

      console.log('NeoForge classpath count:', neoforgeLibClasspath.length)
    } catch (e) {
      console.error('NeoForge setup error:', e)
      throw new Error(`Failed to set up NeoForge: ${(e as Error).message}`)
    }
  }

  // Quilt: merge profile libraries
  let quiltProfile: MCVersionDetails | undefined
  let quiltLibClasspath: string[] = []
  if (instance.loader === 'quilt' && instance.loaderVersion) {
    sendProgress('Setting up Quilt...', 71)
    try {
      quiltProfile = await fetchQuiltProfile(instance.version, instance.loaderVersion)
      if (!quiltProfile) {
        throw new Error(`Failed to fetch Quilt profile for ${instance.version} ${instance.loaderVersion}`)
      }
      quiltLibClasspath = await downloadLibraries(quiltProfile.libraries || [], libsDir, quiltProfile.libraries?.length || 0, done)

      // Explicitly ensure quilt-loader JAR is on disk and in classpath
      const quiltLoaderPath = join(libsDir, 'org/quiltmc/quilt-loader', instance.loaderVersion, `quilt-loader-${instance.loaderVersion}.jar`)
      if (!quiltLibClasspath.includes(quiltLoaderPath) || !fs.existsSync(quiltLoaderPath) || fs.statSync(quiltLoaderPath).size === 0) {
        try {
          fs.mkdirSync(require('path').dirname(quiltLoaderPath), { recursive: true })
          const quiltUrl = `https://maven.quiltmc.org/repository/release/org/quiltmc/quilt-loader/${instance.loaderVersion}/quilt-loader-${instance.loaderVersion}.jar`
          await downloadFile(quiltUrl, quiltLoaderPath)
          console.log('Explicitly downloaded Quilt loader JAR:', quiltLoaderPath)
        } catch (e) { console.error('Failed to download Quilt loader JAR:', e) }
      }
      if (fs.existsSync(quiltLoaderPath) && fs.statSync(quiltLoaderPath).size > 0 && !quiltLibClasspath.includes(quiltLoaderPath)) {
        quiltLibClasspath.unshift(quiltLoaderPath)
        console.log('Added Quilt loader to classpath:', quiltLoaderPath)
      }

      console.log('Quilt classpath count:', quiltLibClasspath.length)
    } catch (e) {
      console.error('Quilt setup error:', e)
      throw new Error(`Failed to set up Quilt: ${(e as Error).message}`)
    }
  }

  // ── OptiFine: download installer, extract launchwrapper-of, and patch client ──
  let optifineProfile: MCVersionDetails | undefined
  let optifineLibClasspath: string[] = []
  if (instance.loader === 'optifine') {
    sendProgress('Setting up OptiFine...', 73)
    const availableOf = await fetchOptiFineVersions(instance.version)
    const optifineVer = instance.loaderVersion || availableOf[0]
    if (!optifineVer) {
      throw new Error(`OptiFine MC ${instance.version} icin henuz yayinlanmamis.`)
    }

    const installerJar = await downloadOptiFineInstaller(instance.version, optifineVer)
    const AdmZip = (await import('adm-zip')).default
    const ofZip = new AdmZip(installerJar)
    const lwOfEntry = ofZip.getEntry('launchwrapper-of.txt')

    if (lwOfEntry) {
      // Modern OptiFine (1.14+ / 26.x): uses bundled launchwrapper-of + optifine.Patcher
      const lwOfVer = lwOfEntry.getData().toString('utf8').trim()
      const lwOfPath = join(libsDir, 'optifine', 'launchwrapper-of', lwOfVer, `launchwrapper-of-${lwOfVer}.jar`)
      if (!isValidJar(lwOfPath)) {
        const bundledLw = ofZip.getEntry(`launchwrapper-of-${lwOfVer}.jar`) || ofZip.getEntry(`optifine/launchwrapper-of-${lwOfVer}.jar`)
        if (bundledLw) {
          fs.mkdirSync(require('path').dirname(lwOfPath), { recursive: true })
          fs.writeFileSync(lwOfPath, bundledLw.getData())
        }
      }
      if (isValidJar(lwOfPath)) optifineLibClasspath.push(lwOfPath)

      const patchedOfJar = join(libsDir, 'optifine', 'OptiFine', `${instance.version}_${optifineVer}`, `OptiFine-${instance.version}_${optifineVer}.jar`)
      if (!isValidJar(patchedOfJar)) {
        fs.mkdirSync(require('path').dirname(patchedOfJar), { recursive: true })
        execSync(`"${javaExe}" -cp "${installerJar}" optifine.Patcher "${clientJar}" "${installerJar}" "${patchedOfJar}"`, { stdio: 'pipe', timeout: 120000 })
      }
      if (isValidJar(patchedOfJar)) optifineLibClasspath.unshift(patchedOfJar)
      optifineProfile = { id: `${instance.version}-optifine-${optifineVer}`, mainClass: 'net.minecraft.launchwrapper.Launch', libraries: [] } as MCVersionDetails
    } else {
      // Legacy OptiFine (<= 1.12.2): uses launchwrapper 1.12 + OptiFine installer/patcher
      const lwVersion = '1.12'
      const lwPath = join(libsDir, 'net/minecraft/launchwrapper', lwVersion, `launchwrapper-${lwVersion}.jar`)
      if (!isValidJar(lwPath)) {
        fs.mkdirSync(require('path').dirname(lwPath), { recursive: true })
        for (const url of [
          `https://libraries.minecraft.net/net/minecraft/launchwrapper/${lwVersion}/launchwrapper-${lwVersion}.jar`,
          `https://repo1.maven.org/maven2/net/minecraft/launchwrapper/${lwVersion}/launchwrapper-${lwVersion}.jar`,
        ]) {
          try { await downloadFile(url, lwPath); if (isValidJar(lwPath)) break } catch { /* next */ }
        }
      }
      if (isValidJar(lwPath)) optifineLibClasspath.push(lwPath)
      const patchedOfJar = join(libsDir, 'optifine', 'OptiFine', `${instance.version}_${optifineVer}`, `OptiFine-${instance.version}_${optifineVer}.jar`)
      if (!isValidJar(patchedOfJar)) {
        fs.mkdirSync(require('path').dirname(patchedOfJar), { recursive: true })
        try {
          execSync(`"${javaExe}" -cp "${installerJar}" optifine.Patcher "${clientJar}" "${installerJar}" "${patchedOfJar}"`, { stdio: 'pipe', timeout: 120000 })
        } catch {
          fs.copyFileSync(installerJar, patchedOfJar)
        }
      }
      if (isValidJar(patchedOfJar)) optifineLibClasspath.unshift(patchedOfJar)
      optifineProfile = { id: `${instance.version}-optifine-${optifineVer}`, mainClass: 'net.minecraft.launchwrapper.Launch', libraries: [] } as MCVersionDetails
    }
    console.log('OptiFine classpath count:', optifineLibClasspath.length)
  }



  // Download assets
  sendProgress('Downloading assets...', 75)
  await downloadAssets(details, assetsDir)

  const activeAccount = config.accounts?.find(a => a.id === config.activeAccountId) || config.accounts?.[0]
  const effectiveAuthType = activeAccount?.type || auth.type
  const effectiveElybyProfile = effectiveAuthType === 'elyby' ? (activeAccount?.elybyProfile || auth.elybyProfile) : undefined
  let effectiveMsProfile = effectiveAuthType === 'microsoft' ? (activeAccount?.microsoftProfile || auth.microsoftProfile) : undefined

  // Refresh Microsoft session token before launch so Hypixel / online servers don't reject stale tokens
  if (effectiveAuthType === 'microsoft' && effectiveMsProfile?.refreshToken) {
    try {
      const { microsoftRefresh } = await import('./auth-manager')
      const { setConfig } = await import('./config-manager')
      const refreshed = await microsoftRefresh(effectiveMsProfile)
      effectiveMsProfile = refreshed
      const updatedAccounts = (config.accounts || []).map(a =>
        a.id === activeAccount?.id ? { ...a, id: refreshed.id, username: refreshed.name, microsoftProfile: refreshed } : a
      )
      setConfig({
        accounts: updatedAccounts,
        activeAccountId: activeAccount?.id === config.activeAccountId ? refreshed.id : config.activeAccountId,
        auth: { type: 'microsoft', microsoftProfile: refreshed }
      })
      console.log('[Microsoft] Refreshed Minecraft session token for', refreshed.name)
    } catch (e) {
      console.warn('[Microsoft] Token refresh failed (using cached token):', e)
    }
  }

  // Authlib injector for ely.by (not needed for Microsoft accounts)
  let authlibPath: string | undefined
  if (effectiveAuthType === 'elyby' && effectiveElybyProfile) {
    authlibPath = await getAuthlibInjector()
    // Java 8 InstrumentationImpl on Windows fails to open -javaagent JARs with non-ASCII chars (e.g. İ).
    if (javaMajor === 8 && process.platform === 'win32' && /[^\x00-\x7F]/.test(authlibPath)) {
      try {
        const safeBase = 'C:\\Users\\Public\\multicolor-launcher'
        fs.mkdirSync(safeBase, { recursive: true })
        const asciiAuthlib = join(safeBase, 'authlib-injector.jar')
        fs.copyFileSync(authlibPath, asciiAuthlib)
        authlibPath = asciiAuthlib
      } catch (e) {
        console.warn('[Java8] Could not copy authlib-injector to ASCII path:', e)
      }
    }
  }
  // Microsoft accounts don't need authlib - they use official Minecraft authentication

  // Resolve account credentials — prefer activeAccount from config.accounts if present
  const username = effectiveElybyProfile?.name || effectiveMsProfile?.name || activeAccount?.username || auth.username || 'Player'
  let uuid = activeAccount?.id || auth.uuid || generateOfflineUUID(username)
  const accessToken = effectiveElybyProfile?.accessToken || effectiveMsProfile?.accessToken || '0'

  // For ely.by accounts: always fetch the correct Minecraft profile UUID at launch.
  // The stored auth.uuid might be the ely.by internal account ID, not the MC profile UUID.
  if (effectiveAuthType === 'elyby' && username && username !== 'Player') {
    try {
      const profileUrl = `https://account.ely.by/api/authlib-injector/api/users/profiles/minecraft/${encodeURIComponent(username)}`
      const profileData = await httpGetString(profileUrl).catch(() => '')
      if (profileData) {
        const profileJson = JSON.parse(profileData) as { id?: string; name?: string }
        const rawId = profileJson.id || ''
        if (rawId && rawId.length >= 32) {
          const mcUuid = `${rawId.slice(0,8)}-${rawId.slice(8,12)}-${rawId.slice(12,16)}-${rawId.slice(16,20)}-${rawId.slice(20)}`
          console.log(`[Ely.by] Resolved Minecraft UUID for ${username}: ${mcUuid} (stored: ${uuid})`)
          uuid = mcUuid
        }
      }
    } catch (e) {
      console.warn('[Ely.by] Could not fetch Minecraft profile UUID, using stored:', uuid)
    }
  }

  // For Microsoft accounts, pass undashed UUID as expected by official Mojang auth
  if (effectiveAuthType === 'microsoft') {
    uuid = uuid.replace(/-/g, '')
  }

  // For offline accounts, set user_type to 'legacy' to prevent demo mode
  const userType = effectiveAuthType === 'elyby' ? 'mojang' : effectiveAuthType === 'microsoft' ? 'msa' : 'legacy'

  // Deduplicate classpath by Maven group/artifact + classifier so loader libraries
  // override vanilla (e.g. jopt-simple) while keeping distinct classifiers
  // like -natives-windows, -client, and -universal.
  // NOTE: When NeoForge or Forge provides its own patched client JAR, do NOT include
  // the raw vanilla clientJar (otherwise NeoForge GameLocator treats it as a dev env JAR).
  const hasPatchedClient =
    instance.loader === 'neoforge' ||
    (instance.loader === 'forge' && forgeLibClasspath.some(p => p.includes('-client.jar')))
  const rawClasspath = [
    ...fabricLibClasspath,
    ...forgeLibClasspath,
    ...neoforgeLibClasspath,
    ...quiltLibClasspath,
    ...optifineLibClasspath,
    ...libClasspath,
    ...(hasPatchedClient ? [] : [clientJar])
  ].filter(Boolean)
  const seenArtifacts = new Set<string>()
  const allClasspath: string[] = []
  const libsPrefix = libsDir.replace(/\\/g, '/').toLowerCase() + '/'
  for (const p of rawClasspath) {
    const norm = p.replace(/\\/g, '/').toLowerCase()
    let key = norm
    if (norm.startsWith(libsPrefix)) {
      const rel = norm.slice(libsPrefix.length)
      const parts = rel.split('/')
      // Maven layout: <group...>/<artifact>/<version>/<artifact>-<version>[-classifier].jar
      if (parts.length >= 4) {
        const artifact = parts[parts.length - 3]
        const version = parts[parts.length - 2]
        const fileName = parts[parts.length - 1]
        const ga = parts.slice(0, parts.length - 2).join('/')
        const expectedPrefix = `${artifact}-${version}`
        let classifier = ''
        if (fileName.startsWith(expectedPrefix + '-')) {
          classifier = fileName.slice(expectedPrefix.length + 1).replace(/\.jar$/, '')
        }
        key = `${ga}:${classifier}`
      }
    }
    if (!seenArtifacts.has(key)) {
      seenArtifacts.add(key)
      allClasspath.push(p)
    }
  }
  const classpathArr = allClasspath
  let launchGameDir = instance.gamePath
  let launchNativesDir = nativesDir
  let launchAssetsDir = assetsDir
  let launchAuthlibPath = authlibPath

  // For Java 8 on Windows: Java 8's C argv/classpath parser uses ANSI encoding and fails
  // to load classes/JARs when userData contains non-ASCII characters (e.g. 'İ').
  // Create a junction at C:\Users\Public\multicolor-launcher\mcdata -> userData and remap paths.
  let finalClasspathArr = classpathArr
  if (javaMajor === 8 && process.platform === 'win32' && /[^\x00-\x7F]/.test(userData)) {
    try {
      const safeBase = 'C:\\Users\\Public\\multicolor-launcher'
      const mcDataLink = join(safeBase, 'mcdata')
      fs.mkdirSync(safeBase, { recursive: true })
      if (!fs.existsSync(join(mcDataLink, 'versions'))) {
        try {
          if (fs.existsSync(mcDataLink)) {
            execSync(`powershell -NoProfile -Command "Remove-Item '${mcDataLink}' -Force"`, { stdio: 'pipe' })
          }
          execSync(`powershell -NoProfile -Command "New-Item -ItemType Junction -Path '${mcDataLink}' -Target '${userData}' -Force | Out-Null"`, { stdio: 'pipe' })
        } catch (jErr) {
          console.warn('[Java8] Could not create mcdata junction:', jErr)
        }
      }
      if (fs.existsSync(join(mcDataLink, 'versions'))) {
        const remap = (p: string) => p.startsWith(userData) ? mcDataLink + p.slice(userData.length) : p
        finalClasspathArr = classpathArr.map(remap)
        launchGameDir = remap(launchGameDir)
        launchNativesDir = remap(launchNativesDir)
        launchAssetsDir = remap(launchAssetsDir)
        if (launchAuthlibPath) launchAuthlibPath = remap(launchAuthlibPath)
        console.log(`[Java8] Remapped paths through ASCII junction: ${mcDataLink}`)
      }
    } catch (e) {
      console.warn('[Java8] Path remapping failed:', e)
    }
  }

  const classpath = finalClasspathArr.join(';')
  const javaBinDir = javaExe.substring(0, javaExe.lastIndexOf('\\'))

  // Determine main class based on loader with aggressive logging
  let mainClass = details.mainClass
  console.log('Default main class from version details:', mainClass)
  
  if (instance.loader === 'fabric' && fabricProfile?.mainClass) {
    mainClass = fabricProfile.mainClass
    console.log('Using Fabric main class:', mainClass)
  } else if (instance.loader === 'forge' && forgeProfile?.mainClass) {
    mainClass = forgeProfile.mainClass
    console.log('Using Forge main class:', mainClass)
  } else if (instance.loader === 'neoforge' && neoforgeProfile?.mainClass) {
    mainClass = neoforgeProfile.mainClass
    console.log('Using NeoForge main class:', mainClass)
  } else if (instance.loader === 'quilt' && quiltProfile?.mainClass) {
    mainClass = quiltProfile.mainClass
    console.log('Using Quilt main class:', mainClass)
  } else if (instance.loader === 'optifine' && optifineProfile?.mainClass) {
    mainClass = optifineProfile.mainClass
    console.log('Using OptiFine main class:', mainClass)
  } else {
    console.log('Using default main class (vanilla or profile missing):', mainClass)
  }
  
  // Safety check: if main class is still vanilla but we have a loader, use loader default
  if (mainClass === 'net.minecraft.client.main.Main' && instance.loader !== 'vanilla') {
    console.warn('Main class is vanilla but loader is not vanilla, forcing loader main class')
    switch (instance.loader) {
      case 'fabric':
        mainClass = 'net.fabricmc.loader.impl.launch.knot.KnotClient'
        break
      case 'forge':
        mainClass = 'net.minecraftforge.fml.loading.FMLClientLaunchProvider'
        break
      case 'neoforge':
        mainClass = 'net.neoforged.fml.loading.FMLClientLaunchProvider'
        break
      case 'quilt':
        mainClass = 'org.quiltmc.loader.impl.launch.knot.KnotClient'
        break
      case 'optifine':
        mainClass = 'net.minecraft.launchwrapper.Launch'
        break
    }
    console.log('Forced main class for loader:', mainClass)
  }

  sendOutput(instanceId, `==================================================`)
  sendOutput(instanceId, `[Launcher] Launching instance "${instance.name}"`)
  sendOutput(instanceId, `[Launcher] Minecraft Version: ${instance.version}`)
  sendOutput(instanceId, `[Launcher] Loader: ${instance.loader || 'vanilla'} ${instance.loaderVersion || ''}`)
  sendOutput(instanceId, `[Launcher] Java Executable: ${javaExe}`)
  sendOutput(instanceId, `[Launcher] Classpath count: ${finalClasspathArr.length} files`)
  sendOutput(instanceId, `[Launcher] Memory: ${instance.memory?.min || config.defaultMemoryMin}MB min / ${instance.memory?.max || config.defaultMemoryMax}MB max`)
  sendOutput(instanceId, `[Launcher] Account Type: ${effectiveAuthType} (${userType})`)
  sendOutput(instanceId, `[Launcher] Username: ${username}`)
  sendOutput(instanceId, `[Launcher] UUID: ${uuid}`)
  sendOutput(instanceId, `==================================================`)

  const { jvmArgs, gameArgs } = buildArgs(details, {
    gameDir: launchGameDir,
    nativesDir: launchNativesDir,
    assetsDir: launchAssetsDir,
    javaBinDir,
    classpath,
    username,
    uuid,
    accessToken,
    memMin: instance.memory?.min || config.defaultMemoryMin,
    memMax: instance.memory?.max || config.defaultMemoryMax,
    jvmArgs: instance.jvmArgs || [],
    authlibPath: launchAuthlibPath,
    fabricProfile: instance.loader === 'fabric' ? fabricProfile : undefined,
    forgeProfile: instance.loader === 'forge' ? forgeProfile : undefined,
    neoforgeProfile: instance.loader === 'neoforge' ? neoforgeProfile : undefined,
    optifineProfile: instance.loader === 'optifine' ? optifineProfile : undefined,
    userType,
    neoforgeVersion: instance.loader === 'neoforge' ? instance.loaderVersion : undefined,
    forgeVersion: instance.loader === 'forge' ? instance.loaderVersion : undefined,
    mcVersion: instance.version,
  })

  sendOutput(instanceId, `[Launcher] Main Class: ${mainClass}`)

  const javaHome = javaBinDir.substring(0, javaBinDir.lastIndexOf('\\'))
  const env = {
    ...process.env,
    // javaBinDir MUST be first in PATH so JVM init can find zip.dll (Java 8 requirement)
    PATH: `${javaBinDir};${javaHome};${process.env.PATH || process.env.Path || ''}`,
    Path: `${javaBinDir};${javaHome};${process.env.PATH || process.env.Path || ''}`,
    JAVA_HOME: javaHome
  }


  sendProgress('Launching...', 98)

  const proc = spawn(javaExe, [...jvmArgs, mainClass, ...gameArgs], {
    cwd: instance.gamePath,
    detached: false,
    env: env
  })

  runningProcesses.set(instanceId, proc)
  updateInstance(instanceId, { lastPlayed: Date.now() })

  const outputLines: string[] = []
  let gameHasStarted = false
  let gameHasExited = false
  let hideTimer: ReturnType<typeof setTimeout> | null = null

  const handleLine = (line: string) => {
    const l = line.trim()
    if (!l) return
    outputLines.push(l)
    if (outputLines.length > 500) outputLines.shift()
    sendOutput(instanceId, l)

    // Hide launcher when game produces its first output (game is actually running)
    if (!gameHasStarted) {
      gameHasStarted = true
      // Use config from outer scope — no require() needed
      if (config.closeLauncherOnLaunch) {
        hideTimer = setTimeout(() => {
          hideTimer = null
          // Only hide if game hasn't already exited (crashed before timer fired)
          if (!gameHasExited) {
            try {
              const { BrowserWindow } = require('electron') as typeof import('electron')
              const win = BrowserWindow.getAllWindows()[0]
              if (win) win.hide()
              console.log('[Launcher] Launcher hidden (game started)')
            } catch (e) { console.error('Failed to hide launcher:', e) }
          }
        }, 800)
      }
    }
  }

  proc.stdout?.on('data', (data: Buffer) => {
    for (const line of data.toString().split('\n')) handleLine(line)
  })

  proc.stderr?.on('data', (data: Buffer) => {
    for (const line of data.toString().split('\n')) handleLine(line)
  })

  proc.on('exit', (code) => {
    gameHasExited = true
    // Cancel pending hide timer if game exits before it fires
    if (hideTimer) {
      clearTimeout(hideTimer)
      hideTimer = null
    }
    runningProcesses.delete(instanceId)
    sendOutput(instanceId, `--- Process exited with code ${code} ---`)
    // Always send crash event when exit code is non-zero
    if (code !== 0 && code !== null) {
      sendOutput(instanceId, `--- GAME CRASHED (exit code ≠ 0) ---`)
      const crashLog = outputLines.length > 0
        ? outputLines.slice(-100).join('\n')
        : `Process exited with code ${code} with no output. Possible causes:\n- Java executable not found or wrong version\n- Missing native libraries (zip.dll, etc.)\n- authlib-injector.jar corrupt or missing\n- Classpath entries missing (loader JARs not downloaded)`
      getMainWindow()?.webContents.send('event:launch-crash', { instanceId, log: crashLog })
    }
    // Notify renderer that instance stopped (enables Play button again)
    getMainWindow()?.webContents.send('event:launch-exit', { instanceId, code })
    // Show launcher again if it was hidden (BrowserWindow directly — no circular dep)
    try {
      const { BrowserWindow } = require('electron') as typeof import('electron')
      const win = BrowserWindow.getAllWindows()[0]
      if (win && !win.isVisible()) {
        win.show()
        win.focus()
        console.log('[Launcher] Launcher shown (game exited)')
      }
    } catch (e) { console.error('Failed to show launcher on game exit:', e) }
  })

  sendProgress('Game running', 100)
}



export function killInstance(instanceId: string): void {
  const proc = runningProcesses.get(instanceId)
  if (proc) {
    proc.kill('SIGTERM')
    runningProcesses.delete(instanceId)
  }
}

export function isInstanceRunning(instanceId: string): boolean {
  return runningProcesses.has(instanceId)
}
