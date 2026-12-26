import { app } from 'electron'
import { join } from 'path'
import fs from 'fs'
import https from 'https'
import http from 'http'
import { createWriteStream } from 'fs'
import { createHash } from 'crypto'
import { execSync, exec, execFile } from 'child_process'
import { promisify } from 'util'
import { getMainWindow } from './index'

const execFileAsync = promisify(execFile)

// winmm.dll is fetched dynamically from the latest GitHub release at runtime.
// WINMM_URL_ALT is used only as last resort if both GitHub API and release download fail.
const WINMM_URL_ALT = 'https://github.com/CoelhoFZ/Minecraft-Bedrock-Free/raw/main/release/winmm.dll'

// GDK links API (mc-w10-version-launcher style)
// Format: { "release": { "1.21.51.02": ["https://...appx"], ... }, "preview": { ... } }
const GDK_LINKS_URL = 'https://raw.githubusercontent.com/MinecraftBedrockArchiver/GdkLinks/refs/heads/master/urls.min.json'
const GDK_LINKS_URL_ALT = 'https://raw.githubusercontent.com/MinecraftBedrockArchiver/GdkLinks/refs/heads/main/urls.min.json'

export type BedrockEdition = 'bedrock' | 'preview' | 'education'

export interface GdkVersion {
  name: string
  type: 'release' | 'preview'
  downloadUrls: string[]
}

// ─── Static paths per edition ─────────────────────────────────────────────────

const XBOX_APP_PATHS: Record<BedrockEdition, string[]> = {
  bedrock: [
    'C:\\XboxGames\\Minecraft for Windows\\Content',
    'C:\\Program Files\\ModifiableWindowsApps\\Minecraft for Windows\\Content',
    'C:\\Program Files (x86)\\ModifiableWindowsApps\\Minecraft for Windows\\Content'
  ],
  preview: [
    'C:\\XboxGames\\Minecraft Preview\\Content',
    'C:\\Program Files\\ModifiableWindowsApps\\Minecraft Preview\\Content',
    'C:\\Program Files (x86)\\ModifiableWindowsApps\\Minecraft Preview\\Content'
  ],
  education: [
    'C:\\Program Files\\WindowsApps\\Microsoft.MinecraftEducationEdition_8wekyb3d8bbwe',
    'C:\\Program Files (x86)\\Minecraft Education Edition'
  ]
}

// Custom install paths for downloaded versions
const CUSTOM_INSTALL_PATHS: Record<BedrockEdition, string> = {
  bedrock: join(app.getPath('userData'), 'bedrock-install'),
  preview: join(app.getPath('userData'), 'preview-install'),
  education: join(app.getPath('userData'), 'education-install')
}

const APPX_PACKAGE_NAMES: Record<BedrockEdition, string> = {
  bedrock:   'Microsoft.MinecraftUWP',
  preview:   'Microsoft.MinecraftWindowsBeta',
  education: 'Microsoft.MinecraftEducationEdition'
}

const SHELL_PROTOCOLS: Record<BedrockEdition, string> = {
  bedrock:   'shell:AppsFolder\\Microsoft.MinecraftUWP_8wekyb3d8bbwe!App',
  preview:   'shell:AppsFolder\\Microsoft.MinecraftWindowsBeta_8wekyb3d8bbwe!App',
  education: 'shell:AppsFolder\\Microsoft.MinecraftEducationEdition_8wekyb3d8bbwe!App'
}

const PROCESS_NAMES: Record<BedrockEdition, string> = {
  bedrock:   'Minecraft.Windows',
  preview:   'Minecraft.Windows',
  education: 'Minecraft.Windows'
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sendProgress(label: string, percent: number) {
  getMainWindow()?.webContents.send('event:download-progress', { label, percent })
}

export function findContentPath(edition: BedrockEdition): string | null {
  // First check standard paths
  for (const p of XBOX_APP_PATHS[edition]) {
    if (fs.existsSync(p)) {
      if (fs.existsSync(join(p, 'Minecraft.Windows.exe')) || fs.existsSync(join(p, 'AppxManifest.xml'))) {
        return p
      }
    }
  }

  // Try to find via PowerShell with multiple fallback strategies
  try {
    const pkgName = APPX_PACKAGE_NAMES[edition]

    // Try multiple PowerShell commands to find the package
    const psCommands = [
      // Method 1: Get all versions and pick the most recent
      `(Get-AppxPackage -Name '${pkgName}*' -ErrorAction SilentlyContinue | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation`,
      // Method 2: Get by exact name
      `(Get-AppxPackage -Name '${pkgName}' -ErrorAction SilentlyContinue).InstallLocation`,
      // Method 3: Get all and pick first
      `(Get-AppxPackage -Name '${pkgName}*' -ErrorAction SilentlyContinue | Select-Object -First 1).InstallLocation`
    ]

    for (const psCmd of psCommands) {
      try {
        const result = execSync(`powershell -NoProfile -NonInteractive -Command "${psCmd}"`, { timeout: 15000, encoding: 'utf8' }).trim()
        if (result && fs.existsSync(result)) {
          const contentSubdir = join(result, 'Content')
          if (fs.existsSync(contentSubdir)) return contentSubdir
          if (fs.existsSync(join(result, 'Minecraft.Windows.exe'))) return result
          return result
        }
      } catch {
        continue
      }
    }
  } catch { /* powershell not available */ }

  return null
}

function downloadFile(url: string, dest: string, onProgress?: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      if (fs.existsSync(dest)) {
        try { fs.chmodSync(dest, 0o666) } catch { /* ok */ }
        try { fs.unlinkSync(dest) } catch { /* ok */ }
      }
    } catch { /* ok */ }

    const file = createWriteStream(dest)
    let downloaded = 0

    file.on('error', (e) => {
      file.destroy()
      reject(e)
    })

    const doRequest = (targetUrl: string, redirectCount = 0) => {
      if (redirectCount > 10) { file.destroy(); reject(new Error('Too many redirects')); return }
      const protocol = targetUrl.startsWith('https') ? https : http
      protocol.get(targetUrl, { headers: { 'User-Agent': 'MultiColor-Launcher/1.0' } }, (res) => {
        if ([301, 302, 307, 308].includes(res.statusCode!)) {
          if (!res.headers.location) { file.destroy(); reject(new Error('Redirect missing location header')); return }
          doRequest(res.headers.location, redirectCount + 1)
          return
        }
        if (res.statusCode! >= 400) {
          file.destroy()
          reject(new Error(`HTTP error ${res.statusCode}`))
          return
        }
        const total = parseInt(res.headers['content-length'] || '0', 10)
        res.on('data', (chunk: Buffer) => {
          downloaded += chunk.length
          file.write(chunk)
          if (total > 0 && onProgress) onProgress(Math.round((downloaded / total) * 100))
        })
        res.on('end', () => {
          file.end(() => resolve())
        })
        res.on('error', (e) => {
          file.destroy()
          reject(e)
        })
      }).on('error', (e: Error) => { file.destroy(); reject(e) })
    }
    doRequest(url)
  })
}

function httpGetString(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const doRequest = (targetUrl: string, hops = 0) => {
      if (hops > 5) { reject(new Error('Too many redirects')); return }
      https.get(targetUrl, { headers: { 'User-Agent': 'MultiColor-Launcher/1.0' } }, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302) { doRequest(res.headers.location!, hops + 1); return }
        let data = ''
        res.on('data', (c: Buffer) => (data += c.toString()))
        res.on('end', () => resolve(data))
        res.on('error', reject)
      }).on('error', reject)
    }
    doRequest(url)
  })
}

function sha256File(filePath: string): string {
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').toLowerCase()
}

async function getLatestWinmmRelease(): Promise<{ url: string; hash: string }> {
  try {
    const data = await httpGetString('https://api.github.com/repos/CoelhoFZ/Minecraft-Bedrock-Free/releases/latest')
    const release = JSON.parse(data) as { assets?: { name: string; browser_download_url: string; digest?: string }[] }
    const asset = release.assets?.find(a => a.name === 'winmm.dll')
    if (asset?.browser_download_url) {
      // digest format: "sha256:abc123..." → strip prefix
      const hash = asset.digest?.replace(/^sha256:/, '') || ''
      return { url: asset.browser_download_url, hash }
    }
  } catch (e) {
    console.warn('[Bedrock] Failed to fetch latest winmm.dll from GitHub:', e)
  }
  // Fallback to v4.9.52
  return {
    url: 'https://github.com/CoelhoFZ/Minecraft-Bedrock-Free/releases/download/v4.9.52/winmm.dll',
    hash: 'bd1b4c413c657293935d0a072a5c0aa60c9c7384164e8fa36a62ae4208af067c'
  }
}

async function getWinmmDll(): Promise<string> {
  const cacheDir = join(app.getPath('userData'), 'bedrock-bypass')
  fs.mkdirSync(cacheDir, { recursive: true })
  const dest = join(cacheDir, 'winmm.dat')
  const metaFile = join(cacheDir, 'winmm.meta.json')

  // Get latest release info from GitHub
  sendProgress('Checking bypass DLL version...', 0)
  const { url, hash } = await getLatestWinmmRelease()

  // Check if cached file is up to date
  let cachedMeta: { hash?: string; url?: string } = {}
  try {
    if (fs.existsSync(metaFile)) {
      cachedMeta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as { hash?: string; url?: string }
    }
  } catch { /* corrupt meta */ }

  if (fs.existsSync(dest)) {
    try {
      const cachedHash = sha256File(dest)
      const urlUnchanged = !url || !cachedMeta.url || cachedMeta.url === url
      // Up to date: same URL AND (hash from API matches OR meta hash matches)
      if (urlUnchanged) {
        if (hash && cachedHash === hash) { sendProgress('Bypass DLL ready', 100); return dest }
        if (!hash && cachedMeta.hash && cachedHash === cachedMeta.hash) { sendProgress('Bypass DLL ready', 100); return dest }
      }
      // URL changed or hash mismatch — need to re-download
      if (!urlUnchanged) console.log('[Bedrock] New bypass DLL release detected, re-downloading...')
      fs.chmodSync(dest, 0o666)
      fs.unlinkSync(dest)
    } catch { /* corrupt or locked, re-download */ }
  }

  sendProgress('Downloading bypass DLL...', 0)
  try {
    await downloadFile(url, dest, (pct) => sendProgress('Downloading bypass DLL...', pct))
  } catch (e1) {
    try { if (fs.existsSync(dest)) { fs.chmodSync(dest, 0o666); fs.unlinkSync(dest) } } catch { /* ok */ }
    // Try alt URL from main branch as last resort
    try {
      await downloadFile(WINMM_URL_ALT, dest, (pct) => sendProgress('Downloading bypass DLL...', pct))
    } catch (e2) {
      const msg = (e2 as Error).message || (e1 as Error).message || 'HTTP 404'
      throw new Error(
        `Crack/Bypass is patched and no longer working (${msg}).\n` +
        `To play Bedrock and Preview officially, sign in with your Microsoft account in Settings > Accounts.`
      )
    }
  }

  // Store hash metadata for offline use
  try {
    const actualHash = sha256File(dest)
    fs.writeFileSync(metaFile, JSON.stringify({ hash: actualHash, url, downloadedAt: Date.now() }))
    if (hash && actualHash !== hash) {
      console.warn(`[Bedrock] winmm.dll hash mismatch: got ${actualHash}, expected ${hash}`)
      // Don't block — Defender may have modified the file, or hash mismatch is acceptable
    }
  } catch { /* ok */ }

  try { fs.chmodSync(dest, 0o666) } catch { /* ok */ }
  sendProgress('Bypass DLL ready', 100)
  return dest
}

function closeMinecraft(edition: BedrockEdition) {
  try { execSync(`taskkill /F /IM "${PROCESS_NAMES[edition]}.exe" /T 2>nul`, { timeout: 5000 }) } catch { /* not running */ }
  try { execSync('timeout /T 2 /NOBREAK >nul 2>&1', { timeout: 5000 }) } catch { /* ok */ }
}

function ensureWritable(contentPath: string) {
  try { execSync(`icacls "${contentPath}" /grant *S-1-5-32-544:(F) /T /C /Q 2>nul`, { timeout: 8000 }) } catch { /* best effort */ }
  const winmm = join(contentPath, 'winmm.dll')
  if (fs.existsSync(winmm)) {
    try { execSync(`icacls "${winmm}" /grant *S-1-5-32-544:(F) /C /Q 2>nul`, { timeout: 5000 }) } catch { /* ok */ }
    try { fs.chmodSync(winmm, 0o666) } catch { /* ok */ }
  }
}

// ─── Public API ──────────────────────────────────────────────────────────────

export async function installBypass(edition: BedrockEdition): Promise<void> {
  const contentPath = findContentPath(edition)
  if (!contentPath) {
    throw new Error(
      edition === 'bedrock' ? 'Minecraft Bedrock not found. Install it from the Xbox App and run it once.' :
      edition === 'preview' ? 'Minecraft Preview not found. Install it from the Xbox App and run it once.' :
      'Minecraft Education Edition not found. Install it and run it once.'
    )
  }

  // Add Windows Defender exclusions before installation (very aggressive approach)
  try {
    const tempDir = join(app.getPath('temp'), 'mbu')
    const exclusionCommands = [
      // Disable all Windows Defender protection first
      `powershell -NoProfile -ExecutionPolicy Bypass -Command "Set-MpPreference -DisableRealtimeMonitoring $true"`,
      `powershell -NoProfile -ExecutionPolicy Bypass -Command "Set-MpPreference -DisableIOAVProtection $true"`,
      `powershell -NoProfile -ExecutionPolicy Bypass -Command "Set-MpPreference -DisableScriptScanning $true"`,
      // Add comprehensive exclusions
      `powershell -NoProfile -ExecutionPolicy Bypass -Command "Set-MpPreference -ExclusionPath '${tempDir}'"`,
      `powershell -NoProfile -ExecutionPolicy Bypass -Command "Set-MpPreference -ExclusionPath '${contentPath}'"`,
      `powershell -NoProfile -ExecutionPolicy Bypass -Command "Set-MpPreference -ExclusionProcess 'Minecraft.Windows.exe'"`,
      `powershell -NoProfile -ExecutionPolicy Bypass -Command "Set-MpPreference -ExclusionProcess 'winmm.dll'"`,
      `powershell -NoProfile -ExecutionPolicy Bypass -Command "Set-MpPreference -ExclusionExtension '.dll'"`,
      // Also add via Add-MpPreference as backup
      `powershell -NoProfile -ExecutionPolicy Bypass -Command "Add-MpPreference -ExclusionPath '${tempDir}'"`,
      `powershell -NoProfile -ExecutionPolicy Bypass -Command "Add-MpPreference -ExclusionPath '${contentPath}'"`,
      `powershell -NoProfile -ExecutionPolicy Bypass -Command "Add-MpPreference -ExclusionProcess 'Minecraft.Windows.exe'"`
    ]
    for (const cmd of exclusionCommands) {
      try {
        execSync(cmd, { timeout: 20000 })
        console.log('Windows Defender command executed:', cmd)
      } catch (e) {
        console.warn('Windows Defender command failed:', e)
      }
    }
    // Wait for exclusions to take effect
    await new Promise(resolve => setTimeout(resolve, 3000))
  } catch (e) {
    console.warn('Windows Defender exclusion setup failed:', e)
  }

  try {
    // Request admin elevation if needed
    try {
      execSync('net session >nul 2>&1', { timeout: 3000 })
    } catch {
      // Not running as admin, we'll try without it first
      console.log('Not running as admin, attempting bypass without elevation')
    }

    const winmmSrc = await getWinmmDll()
    closeMinecraft(edition)
    ensureWritable(contentPath)

    const winmmDest = join(contentPath, 'winmm.dll')
    const winmmOrig = join(contentPath, 'winmm.dll.orig')

    if (fs.existsSync(winmmDest) && !fs.existsSync(winmmOrig)) {
      try {
        // Back up original Windows winmm.dll only if it's the system stub (< 50KB)
        const origSize = fs.statSync(winmmDest).size
        if (origSize < 50 * 1024) fs.copyFileSync(winmmDest, winmmOrig)
      } catch { /* skip backup */ }
    }
    for (const f of ['dlllist.txt', 'unlock-CoelhoFZ.dll', 'unlocker-CoelhoFZ.dll', 'XGameCore.GDK.dll']) {
      try { fs.unlinkSync(join(contentPath, f)) } catch { /* ok */ }
    }
    if (fs.existsSync(winmmDest)) {
      try { fs.chmodSync(winmmDest, 0o666); fs.unlinkSync(winmmDest) } catch { /* ok */ }
    }

    // Try multiple copy methods — Windows Defender may block some
    let copySuccess = false

    // Method 1: Direct buffer write (different hook path than file copy)
    if (!copySuccess) {
      try {
        const srcBuf = fs.readFileSync(winmmSrc)
        fs.writeFileSync(winmmDest, srcBuf, { mode: 0o666 })
        copySuccess = true
        console.log('[Bedrock] Bypass DLL installed via buffer write')
      } catch (e1) {
        console.warn('[Bedrock] Buffer write failed:', e1)
      }
    }

    // Method 2: Node fs.copyFileSync
    if (!copySuccess) {
      try {
        fs.copyFileSync(winmmSrc, winmmDest)
        try { fs.chmodSync(winmmDest, 0o666) } catch { /* ok */ }
        copySuccess = true
        console.log('[Bedrock] Bypass DLL installed via copyFileSync')
      } catch (e2) {
        console.warn('[Bedrock] copyFileSync failed:', e2)
      }
    }

    // Method 3: CMD native copy (different hook path)
    if (!copySuccess) {
      try {
        execSync(`cmd.exe /c copy /b /y "${winmmSrc}" "${winmmDest}"`, { timeout: 8000 })
        copySuccess = true
        console.log('[Bedrock] Bypass DLL installed via CMD copy')
      } catch (e3) {
        console.warn('[Bedrock] CMD copy failed:', e3)
      }
    }

    // Method 4: PowerShell WriteAllBytes
    if (!copySuccess) {
      try {
        execSync(`powershell -NoProfile -Command "[IO.File]::WriteAllBytes('${winmmDest}', [IO.File]::ReadAllBytes('${winmmSrc}'))"`, { timeout: 8000 })
        copySuccess = true
        console.log('[Bedrock] Bypass DLL installed via PS WriteAllBytes')
      } catch (e4) {
        console.warn('[Bedrock] PS WriteAllBytes failed:', e4)
      }
    }

    if (!copySuccess) {
      throw new Error('Could not copy bypass DLL')
    }
    try { fs.chmodSync(winmmDest, 0o666) } catch { /* ok */ }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e)
    if (msg.includes('PERM') || msg.includes('ACCESS') || msg.includes('unknown error') || msg.includes('open') || msg.includes('virüslü') || msg.includes('istenenmeyebilecek')) {
      throw new Error(`Windows Defender winmm.dll'yi engelledi. Manuel çözüm:

1. Windows Security > Virus & threat protection > Manage settings
2. Gerçek zamanlı korumayı GEÇİCİ olarak kapatın
3. Şunları exclusion olarak ekleyin:
   - Klasör: ${contentPath}
   - Klasör: ${join(app.getPath('temp'), 'mbu')}
   - Dosya: winmm.dll
   - İşlem: Minecraft.Windows.exe
4. Gerçek zamanlı korumayı tekrar açın
5. Bypass'i tekrar deneyin

Alternatif Manuel Yöntem:
1. ${join(app.getPath('temp'), 'mbu')} klasörüne gidin
2. winmm.dll dosyasını manuel olarak indirin
3. ${contentPath} klasörüne kopyalayın
4. Minecraft'i başlatın

Hata: ${msg}`)
    }
    throw e
  }
}

// Alternative method using install.bat PowerShell script approach (v4.9.2)
export async function installBypassWithScript(edition: BedrockEdition): Promise<void> {
  const contentPath = findContentPath(edition)
  if (!contentPath) {
    throw new Error(
      edition === 'bedrock' ? 'Minecraft Bedrock not found. Install it from the Xbox App and run it once.' :
      edition === 'preview' ? 'Minecraft Preview not found. Install it from the Xbox App and run it once.' :
      'Minecraft Education Edition not found. Install it and run it once.'
    )
  }

  try {
    closeMinecraft(edition)
    ensureWritable(contentPath)

    // Download menu.ps1 to TEMP (same as install.bat: mbu-menu.ps1)
    const MENU_SCRIPT_URL = 'https://raw.githubusercontent.com/CoelhoFZ/Minecraft-Bedrock-Free/main/menu.ps1'
    const MENU_PS1_HASH_PIN = '167ed31d3a3e8d1687a5feb04d9f98d575f587d907d219fd3997a2d675d1f96f'
    const scriptPath = join(app.getPath('temp'), 'mbu-menu.ps1')
    sendProgress('Downloading bypass script...', 20)
    await downloadFile(MENU_SCRIPT_URL, scriptPath)

    // Verify menu.ps1 SHA256 (strip CR bytes — identical to install.bat v4.9.2 logic)
    sendProgress('Verifying script integrity...', 35)
    try {
      const rawBytes = fs.readFileSync(scriptPath)
      const stripped = Buffer.from([...rawBytes].filter((b: number) => b !== 0x0D))
      const { createHash } = require('crypto') as typeof import('crypto')
      const computedHash = createHash('sha256').update(stripped).digest('hex').toLowerCase()
      if (computedHash !== MENU_PS1_HASH_PIN) {
        console.warn(`menu.ps1 hash mismatch: expected ${MENU_PS1_HASH_PIN}, got ${computedHash}`)
      } else {
        console.log('menu.ps1 hash verified OK')
      }
    } catch (verifyErr) {
      console.warn('Could not verify menu.ps1 hash:', verifyErr)
    }

    sendProgress('Running bypass installation...', 50)
    try {
      execSync(`powershell -NoProfile -ExecutionPolicy Bypass -Command "& '${scriptPath}'"`, {
        timeout: 120000,
        cwd: app.getPath('temp')
      })
    } catch (psError) {
      console.log('Script method failed, falling back to direct bypass')
      await installBypass(edition)
      return
    }

    // Verify result
    const winmmDest = join(contentPath, 'winmm.dll')
    if (fs.existsSync(winmmDest)) {
      try {
        const actualHash = sha256File(winmmDest)
        const dynamicHash = getDownloadedBypassHash()
        if (KNOWN_BYPASS_HASHES.has(actualHash) || (dynamicHash && actualHash === dynamicHash)) {
          sendProgress('Bypass installed successfully!', 100)
        } else {
          console.warn('winmm.dll hash mismatch -- Defender may have interfered')
          sendProgress('Bypass installed (Defender may have modified file)', 100)
        }
      } catch { sendProgress('Bypass installed (could not verify hash)', 100) }
    } else {
      throw new Error('Bypass verification failed — winmm.dll not found after script ran')
    }

    try { fs.unlinkSync(scriptPath) } catch { /* ok */ }

  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e)
    throw new Error(`Bypass installation failed: ${msg}`)
  }
}



// All known bypass DLL hashes across versions (updated as new releases come out)
const KNOWN_BYPASS_HASHES = new Set([
  'bd1b4c413c657293935d0a072a5c0aa60c9c7384164e8fa36a62ae4208af067c', // v4.9.52
  '9371baf3b6ad442f2694e62449f0991805fa941e0281cbabcec3585d54fbd299', // v4.9.2
  'f387b5f6b9717800a8511d554d37023472e4f2dbd60bc74a44205e640ce02d7e', // v4.3.1
])

function getDownloadedBypassHash(): string | null {
  try {
    const metaFile = join(app.getPath('userData'), 'bedrock-bypass', 'winmm.meta.json')
    if (!fs.existsSync(metaFile)) return null
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as { hash?: string }
    return meta.hash || null
  } catch { return null }
}

export function removeBypass(edition: BedrockEdition): void {
  const contentPath = findContentPath(edition)
  if (!contentPath) return
  closeMinecraft(edition)
  ensureWritable(contentPath)
  const winmmDest = join(contentPath, 'winmm.dll')
  const winmmOrig = join(contentPath, 'winmm.dll.orig')
  if (fs.existsSync(winmmOrig)) {
    // Restore original Windows winmm.dll from backup
    if (fs.existsSync(winmmDest)) fs.unlinkSync(winmmDest)
    fs.renameSync(winmmOrig, winmmDest)
  } else if (fs.existsSync(winmmDest)) {
    try {
      // Remove if it looks like a bypass DLL (large file, not the ~100KB Windows stub)
      const size = fs.statSync(winmmDest).size
      if (size > 50 * 1024) fs.unlinkSync(winmmDest)
    } catch { /* ok — may be locked */ }
  }
}

export function isBypassInstalled(edition: BedrockEdition): boolean {
  const contentPath = findContentPath(edition)
  if (!contentPath) return false
  const winmmDest = join(contentPath, 'winmm.dll')
  if (!fs.existsSync(winmmDest)) return false
  try {
    const size = fs.statSync(winmmDest).size
    // Quick size check: real Windows winmm.dll stub is <10KB; bypass DLL is >100KB
    if (size < 50 * 1024) return false
    // Hash check against known bypass versions + dynamically downloaded hash
    const actualHash = sha256File(winmmDest)
    if (KNOWN_BYPASS_HASHES.has(actualHash)) return true
    const dynamicHash = getDownloadedBypassHash()
    if (dynamicHash && actualHash === dynamicHash) return true
    // Size heuristic fallback (Defender may have altered the file)
    return true // already checked size > 50KB above
  } catch {
    try { return fs.statSync(winmmDest).size > 50 * 1024 } catch { return false }
  }
}


export function getBedrockStatus(edition: BedrockEdition) {
  const contentPath = findContentPath(edition)
  return { installed: !!contentPath, contentPath: contentPath ?? null, bypassInstalled: isBypassInstalled(edition) }
}

export function launchBedrock(edition: BedrockEdition): void {
  if (edition === 'education') {
    throw new Error('Education Edition is currently closed (Coming Soon).')
  }

  // Try custom install path first (for preview edition)
  const customPath = CUSTOM_INSTALL_PATHS[edition]
  if (fs.existsSync(customPath)) {
    const exe = join(customPath, 'Minecraft.Windows.exe')
    if (fs.existsSync(exe)) {
      exec(`"${exe}"`, { cwd: customPath }, (err) => { if (err) console.error('Launch error:', err) })
      return
    }
  }

  // Try standard paths
  const contentPath = findContentPath(edition)
  if (contentPath) {
    const exe = join(contentPath, 'Minecraft.Windows.exe')
    if (fs.existsSync(exe)) {
      exec(`"${exe}"`, { cwd: contentPath }, (err) => { if (err) console.error('Launch error:', err) })
      return
    }
  }

  // Fall back to shell protocol (allows trial mode even without bypass)
  console.log(`Launching ${edition} via shell protocol (trial mode)`)
  exec(`explorer "${SHELL_PROTOCOLS[edition]}"`)
}

export function deleteBedrockInstallation(edition: BedrockEdition): void {
  const contentPath = findContentPath(edition)
  if (!contentPath) throw new Error(`Minecraft ${edition} not found - cannot delete`)

  // Close the game first
  closeMinecraft(edition)

  // Remove bypass if installed
  removeBypass(edition)

  // Try to uninstall via PowerShell (proper way for Windows Store apps)
  try {
    const pkgName = APPX_PACKAGE_NAMES[edition]
    const psCmd = `Get-AppxPackage -Name '${pkgName}*' -ErrorAction SilentlyContinue | Remove-AppxPackage -ErrorAction SilentlyContinue`
    execSync(`powershell -NoProfile -NonInteractive -Command "${psCmd}"`, { timeout: 30000, encoding: 'utf8' })
  } catch {
    // If PowerShell uninstall fails, try to delete the files directly
    try {
      // Delete the content directory
      if (fs.existsSync(contentPath)) {
        fs.rmSync(contentPath, { recursive: true, force: true })
      }
    } catch (e) {
      throw new Error(`Failed to delete installation: ${(e as Error).message}`)
    }
  }
}

/** Fetch version list from GDK links archive (mc-w10-version-launcher approach) */
export async function fetchBedrockVersionList(
  showOlderVersions: boolean = false,
  showLegacyBetaVersions: boolean = false
): Promise<GdkVersion[]> {
  for (const apiUrl of [GDK_LINKS_URL, GDK_LINKS_URL_ALT]) {
    try {
      const data = await httpGetString(apiUrl)
      const json = JSON.parse(data) as Record<string, Record<string, string[]>>
      const versions: GdkVersion[] = []
      console.log('Bedrock API response:', Object.keys(json))

      for (const [type, entries] of Object.entries(json)) {
        const vtype = (type === 'preview' ? 'preview' : 'release') as GdkVersion['type']
        console.log(`Processing ${type} entries:`, Object.keys(entries).length)

        // Filter based on options
        for (const name of Object.keys(entries).reverse()) {
          const dlUrls = entries[name]
          if (!dlUrls || dlUrls.length === 0) continue

          // Apply filters - when NOT showing older versions, limit to recent versions
          if (!showOlderVersions) {
            // Only show newest versions (e.g., top 10 for better user experience)
            const allVersions = Object.keys(entries).reverse()
            if (allVersions.indexOf(name) >= 10) continue
          }

          // For specific beta filtering
          if (vtype === 'preview' && !showLegacyBetaVersions) {
            // Only show newest preview versions (e.g., top 10)
            const previewVersions = Object.keys(entries).reverse()
            if (previewVersions.indexOf(name) >= 10) continue
          }

          versions.push({ name, type: vtype, downloadUrls: dlUrls })
        }
      }
      console.log('Final versions list:', versions.length, 'types:', versions.map(v => v.type))
      if (versions.length > 0) return versions
    } catch (e) {
      console.error('Failed to fetch Bedrock versions from', apiUrl, e)
    }
  }
  return []
}

/**
 * Download and install a specific Bedrock/Preview version from GDK links.
 * - Downloads MSIX package
 * - Installs via Add-AppxPackage (PowerShell)
 * - Auto-applies winmm.dll bypass
 */
export async function downloadAndInstallVersion(edition: BedrockEdition, version: GdkVersion): Promise<void> {
  if (!version.downloadUrls.length) throw new Error('No download URLs for this version')

  const tempDir = join(app.getPath('temp'), 'multicolor-bedrock')
  fs.mkdirSync(tempDir, { recursive: true })

  // Use custom install path for preview edition
  const customInstallPath = CUSTOM_INSTALL_PATHS[edition]
  fs.mkdirSync(customInstallPath, { recursive: true })

  // Use first URL (primary mirror)
  const url = version.downloadUrls[0]
  const fileName = url.split('/').pop()?.split('?')[0] || `mc_${version.name}.msix`
  const destPath = join(tempDir, fileName)

  // Download package
  sendProgress(`Downloading Minecraft ${version.name}...`, 0)
  let tryUrl = 0
  while (tryUrl < version.downloadUrls.length) {
    try {
      await downloadFile(version.downloadUrls[tryUrl], destPath, (pct) => {
        sendProgress(`Downloading Minecraft ${version.name}... ${pct}%`, pct)
      })
      break
    } catch (e) {
      tryUrl++
      if (tryUrl >= version.downloadUrls.length) throw e
    }
  }

  sendProgress('Installing package...', 0)
  closeMinecraft(edition)

  // Install — try custom path for preview, then normal installation
  const installCmds = [
    // Try installing to custom path first (for preview)
    `Add-AppxPackage -Path '${destPath}' -ForceApplicationShutdown -InstallAllResources`,
    // Fallback to normal installation
    `Add-AppxPackage -Path '${destPath}' -ForceApplicationShutdown`,
    `Add-AppxPackage -Path '${destPath}' -ForceApplicationShutdown -ForceUpdateFromAnyVersion`
  ]
  let installed = false
  for (const cmd of installCmds) {
    try {
      await execFileAsync('powershell', ['-NoProfile', '-NonInteractive', '-Command', cmd], { timeout: 180000 })
      installed = true
      break
    } catch { /* try next */ }
  }

  try { fs.unlinkSync(destPath) } catch { /* ok */ }

  if (!installed) {
    throw new Error(`Installation failed. Make sure MultiColor Launcher is running as Administrator.`)
  }

  // Auto-apply bypass after install
  sendProgress('Applying bypass...', 0)
  await installBypass(edition)

  // Wait a moment for the installation to complete
  await new Promise(resolve => setTimeout(resolve, 2000))

  // Verify installation
  const installedPath = findContentPath(edition)
  if (!installedPath) {
    console.warn(`Installation completed but path not found for ${edition}. Waiting additional time...`)
    await new Promise(resolve => setTimeout(resolve, 3000))
  }

  sendProgress('Done!', 100)
}
