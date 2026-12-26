import { app } from 'electron'
import { join } from 'path'
import fs from 'fs'
import https from 'https'
import { createWriteStream } from 'fs'
import { getMainWindow } from './index'

interface JavaRuntime {
  major: number
  path: string
  version: string
}

const ADOPTIUM_API = 'https://api.adoptium.net/v3'

function sendProgress(label: string, percent: number) {
  getMainWindow()?.webContents.send('event:download-progress', { label, percent })
}

export function getRuntimesDir(): string {
  return join(app.getPath('userData'), 'java-runtimes')
}

export function getRuntimePath(major: number): string | null {
  const dir = join(getRuntimesDir(), String(major))

  function checkCandidate(c: string): string | null {
    if (!fs.existsSync(c)) return null
    if (major === 8) {
      // Reject STANDALONE JRE packages (folder name ends with '-jre', e.g. jdk8u504-b01-jre)
      // but ALLOW jre/ subdir inside a JDK (jdk8u504-b01/jre/bin/java.exe is fine)
      const pathParts = c.replace(/\//g, '\\').split('\\')
      const isStandaloneJre = pathParts.some(part => /^jdk.*-jre$/.test(part))
      if (isStandaloneJre) {
        console.warn('[Java 8] Found standalone JRE installation:', c, '— forcing JDK re-download')
        return null
      }

      const binDir = c.substring(0, c.lastIndexOf('\\'))

      // Check zip.dll in the same bin/ (JRE-style layout)
      if (fs.existsSync(join(binDir, 'zip.dll'))) {
        return c
      }

      // For JDK outer bin (jdk8u504-b01/bin/java.exe), check jre/bin/ for zip.dll
      // Return jre/bin/java.exe which has proper access to the zip.dll
      const jdkRoot = binDir.substring(0, binDir.lastIndexOf('\\'))
      const jreJavaExe = join(jdkRoot, 'jre', 'bin', 'java.exe')
      const jreZipDll  = join(jdkRoot, 'jre', 'bin', 'zip.dll')
      if (fs.existsSync(jreJavaExe) && fs.existsSync(jreZipDll)) {
        console.log('[Java 8] JDK structure: using jre/bin/java.exe with zip.dll:', jreJavaExe)
        return jreJavaExe
      }

      console.warn('[Java 8] zip.dll not found in', binDir, 'or', join(jdkRoot, 'jre', 'bin'), '— forcing re-download')
      return null
    }
    return c
  }

  const candidates = [
    join(dir, 'bin', 'java.exe'),
    join(dir, 'jre', 'bin', 'java.exe')
  ]
  for (const c of candidates) {
    const result = checkCandidate(c)
    if (result) return result
    if (fs.existsSync(c) && major === 8) return null // Java 8 check failed
  }
  // Search recursively one level
  if (fs.existsSync(dir)) {
    const entries = fs.readdirSync(dir)
    for (const e of entries) {
      const candidate = join(dir, e, 'bin', 'java.exe')
      const result = checkCandidate(candidate)
      if (result) return result
      if (fs.existsSync(candidate) && major === 8) return null
    }
  }
  return null
}

export function listRuntimes(): JavaRuntime[] {
  const dir = getRuntimesDir()
  if (!fs.existsSync(dir)) return []
  const result: JavaRuntime[] = []
  for (const entry of fs.readdirSync(dir)) {
    const major = parseInt(entry, 10)
    if (isNaN(major)) continue
    const javaPath = getRuntimePath(major)
    if (javaPath) {
      result.push({ major, path: javaPath, version: entry })
    }
  }
  return result
}

function downloadFile(url: string, dest: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const file = createWriteStream(dest)
    let downloaded = 0
    let total = 0

    const request = (targetUrl: string) => {
      https.get(targetUrl, { headers: { 'User-Agent': 'MultiColor-Launcher/1.0' } }, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302) {
          request(res.headers.location!)
          return
        }
        total = parseInt(res.headers['content-length'] || '0', 10)
        res.on('data', (chunk: Buffer) => {
          downloaded += chunk.length
          if (total > 0) sendProgress(`Downloading Java ${total}`, Math.round((downloaded / total) * 100))
        })
        res.pipe(file)
        file.on('finish', () => file.close(() => resolve()))
        res.on('error', reject)
      }).on('error', reject)
    }
    request(url)
    file.on('error', reject)
  })
}

async function httpGetJson(url: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const request = (targetUrl: string) => {
      https.get(targetUrl, { headers: { 'User-Agent': 'MultiColor-Launcher/1.0', 'Accept': 'application/json' } }, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302) {
          request(res.headers.location!)
          return
        }
        let data = ''
        res.on('data', (c: Buffer) => (data += c.toString()))
        res.on('end', () => {
          try { resolve(JSON.parse(data)) }
          catch (e) { reject(e) }
        })
        res.on('error', reject)
      }).on('error', reject)
    }
    request(url)
  })
}

export async function downloadRuntime(major: 8 | 11 | 17 | 21 | 25): Promise<string> {
  const destDir = join(getRuntimesDir(), String(major))
  fs.mkdirSync(destDir, { recursive: true })

  const existing = getRuntimePath(major)
  if (existing) return existing

  // For Java 8: clean up old JRE before downloading JDK (JRE may lack zip.dll)
  if (major === 8 && fs.existsSync(destDir)) {
    console.log('[Java 8] Removing old JRE installation before downloading JDK')
    fs.rmSync(destDir, { recursive: true, force: true })
    fs.mkdirSync(destDir, { recursive: true })
  }

  // For Java 8: download JDK (not JRE) — JRE may be missing zip.dll
  const imageType = major === 8 ? 'jdk' : 'jre'

  // Fetch asset info from Adoptium API
  let assets = await httpGetJson(
    `${ADOPTIUM_API}/assets/latest/${major}/hotspot?os=windows&architecture=x64&image_type=${imageType}&vendor=eclipse`
  ) as Record<string, unknown>[]

  if (!assets || assets.length === 0) {
    // Fallback to JRE if JDK not found
    const jreAssets = await httpGetJson(
      `${ADOPTIUM_API}/assets/latest/${major}/hotspot?os=windows&architecture=x64&image_type=jre&vendor=eclipse`
    ) as Record<string, unknown>[]
    if (!jreAssets || jreAssets.length === 0) throw new Error(`No Java ${major} runtime found`)
    assets = jreAssets
  }

  const asset = assets[0] as Record<string, unknown>
  const binary = asset.binary as Record<string, unknown>
  const pkg = binary.package as Record<string, unknown>
  const downloadUrl = String(pkg.link)
  const filename = String(pkg.name)
  const tmpFile = join(destDir, filename)

  sendProgress(`Downloading Java ${major} JRE...`, 0)
  await downloadFile(downloadUrl, tmpFile)
  sendProgress(`Extracting Java ${major}...`, 95)

  // Extract zip
  if (filename.endsWith('.zip')) {
    await extractZip(tmpFile, destDir)
  }

  // Remove archive
  try { fs.unlinkSync(tmpFile) } catch { /* ok */ }

  sendProgress(`Java ${major} ready`, 100)
  const javaPath = getRuntimePath(major)
  if (javaPath) return javaPath

  // For Java 8: getRuntimePath may fail zip.dll check if path has Unicode chars.
  // The junction fix in launchInstance will handle this later — just find java.exe directly.
  if (major === 8) {
    const runtimeDir = join(destDir, String(major))
    if (fs.existsSync(runtimeDir || destDir)) {
      const scanDir = fs.existsSync(runtimeDir) ? runtimeDir : destDir
      const entries = fs.readdirSync(scanDir)
      for (const e of entries) {
        // Check jre/bin/java.exe inside JDK
        const jreExe = join(scanDir, e, 'jre', 'bin', 'java.exe')
        if (fs.existsSync(jreExe)) return jreExe
        // Check bin/java.exe directly
        const binExe = join(scanDir, e, 'bin', 'java.exe')
        if (fs.existsSync(binExe)) return binExe
      }
    }
  }

  throw new Error(`Java ${major} installation failed`)
}

async function extractZip(zipPath: string, destDir: string): Promise<void> {
  const AdmZip = (await import('adm-zip')).default
  const zip = new AdmZip(zipPath)
  zip.extractAllTo(destDir, true)
}

export function detectSystemJava(): string | null {
  const javaHome = process.env.JAVA_HOME
  if (javaHome) {
    const javaExe = join(javaHome, 'bin', 'java.exe')
    if (fs.existsSync(javaExe)) return javaExe
  }

  // Check PATH
  try {
    const { execSync } = require('child_process')
    const result = execSync('where java', { encoding: 'utf8', timeout: 3000 }).trim()
    const first = result.split('\n')[0].trim()
    if (fs.existsSync(first)) return first
  } catch { /* not found */ }

  return null
}

export function getRecommendedJava(mcVersion: string): 8 | 11 | 17 | 21 | 25 {
  const clean = (mcVersion || '').trim()
  const parts = clean.replace(/[^0-9.]/g, '').split('.').map(p => parseInt(p, 10))
  const major = parts[0] || 0
  const minor = parts[1] || 0
  const patch = parts[2] || 0

  // 26.1+ snapshots require Java 25
  if (major >= 26 || (major === 26 && minor >= 1)) {
    return 25
  }
  // 1.20.5-1.21.11 require Java 21
  if (major >= 20 || (major === 1 && minor >= 21) || (major === 1 && minor === 20 && patch >= 5)) {
    return 21
  }
  // 1.18-1.20.4 require Java 17
  if ((major === 1 && minor >= 18) || (major === 1 && minor === 17)) {
    return 17
  }
  // 1.0-1.11 use Java 8
  return 8
}
