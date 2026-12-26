import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import fs from 'fs'
import https from 'https'
import { registerIpcHandlers } from './ipc-handlers'
import { getConfig } from './config-manager'

let mainWindow: BrowserWindow | null = null
let autoUpdateInterval: NodeJS.Timeout | null = null

// Log to file for debugging crashes only
const logFile = join(app.getPath('userData'), 'debug.log')
function logToFile(message: string) {
  try {
    fs.appendFileSync(logFile, `${new Date().toISOString()} - ${message}\n`)
  } catch (e) {
    // Ignore file write errors
  }
}

export function getMainWindow() {
  return mainWindow
}

/** Called from java-launcher when a game process exits — show window back if hidden */
export function onGameExit(instanceId: string, code: number | null) {
  mainWindow?.webContents.send('event:launch-exit', { instanceId, code })
  // Always show the launcher again when game exits (regardless of setting)
  if (mainWindow && !mainWindow.isVisible()) {
    mainWindow.show()
    mainWindow.focus()
  }
}

/** Hide launcher (called when closeLauncherOnLaunch = true and game starts) */
export function hideLauncher() {
  if (mainWindow) {
    console.log('Hiding launcher window...')
    mainWindow.hide()
    console.log('Launcher hidden successfully')
  } else {
    console.error('Cannot hide launcher: mainWindow is null')
  }
}

// Auto-update functionality
const GITHUB_REPO = 'iebgames/MultiColor'
const GITHUB_API_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`

export async function checkForUpdates() {
  try {
    console.log('Checking for launcher updates...')
    const response = await fetch(GITHUB_API_URL)
    if (!response.ok) {
      console.error('Failed to check for updates:', response.statusText)
      return
    }
    
    const release = await response.json()
    console.log('Latest release:', release.tag_name)
    
    // Get current version from package.json
    const packageJson = require('../../package.json')
    const currentVersion = packageJson.version
    console.log('Current version:', currentVersion)
    
    // Compare versions (simple comparison for now)
    if (release.tag_name !== currentVersion) {
      console.log('New version available:', release.tag_name)
      // Send notification to renderer
      mainWindow?.webContents.send('event:new-update-available', {
        version: release.tag_name,
        url: release.html_url,
        downloadUrl: release.assets?.[0]?.browser_download_url
      })
    } else {
      console.log('Launcher is up to date')
    }
  } catch (error) {
    console.error('Error checking for updates:', error)
  }
}

export function startAutoUpdate() {
  const config = getConfig()
  if (config.autoUpdateLauncher) {
    console.log('Starting auto-update check (every 30 minutes)')
    // Check immediately
    checkForUpdates()
    // Set up interval (30 minutes = 30 * 60 * 1000 ms)
    autoUpdateInterval = setInterval(checkForUpdates, 30 * 60 * 1000)
  }
}

export function stopAutoUpdate() {
  if (autoUpdateInterval) {
    clearInterval(autoUpdateInterval)
    autoUpdateInterval = null
    console.log('Stopped auto-update check')
  }
}

function createWindow() {
  try {
    const config = getConfig()
  
    // Determine icon path based on custom launcher logo setting
    let iconPath = app.isPackaged
      ? join(process.resourcesPath, 'assets', 'multicolorlogo.ico')
      : join(__dirname, '../../assets/multicolorlogo.ico')
    
    if (config.customLauncherLogo) {
      if (config.customLauncherLogo.startsWith('builtin:')) {
        const logoName = config.customLauncherLogo.replace('builtin:', '')
        iconPath = app.isPackaged
          ? join(process.resourcesPath, 'assets', 'multicolorlogo.ico')
          : join(__dirname, '../../assets/multicolorlogo.ico')
      } else if (config.customLauncherLogo.startsWith('file://')) {
        iconPath = config.customLauncherLogo.replace('file://', '').replace(/\//g, '\\')
      }
    }

    mainWindow = new BrowserWindow({
      width: 1280,
      height: 800,
      minWidth: 1024,
      minHeight: 640,
      frame: false,
      transparent: false,
      backgroundColor: '#1a1a1a',
      icon: iconPath,
      show: true,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        devTools: false
      }
    })

    // Handle window errors
    mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
      console.error('Failed to load:', errorCode, errorDescription)
      logToFile(`Failed to load: ${errorDescription} (${errorCode})`)
      mainWindow?.loadURL(`data:text/html,<h1>Failed to load: ${errorDescription} (${errorCode})</h1>`)
    })

    // Block DevTools
    mainWindow.webContents.on('before-input-event', (_event, input) => {
      const blocked =
        (input.control && input.shift && ['i', 'j', 'c'].includes(input.key.toLowerCase())) ||
        input.key === 'F12'
      if (blocked) _event.preventDefault()
    })
    mainWindow.webContents.on('devtools-opened', () => {
      mainWindow?.webContents.closeDevTools()
    })

    // Window controls
    ipcMain.handle('window:minimize', () => mainWindow?.minimize())
    ipcMain.handle('window:maximize', () => {
      if (mainWindow?.isMaximized()) mainWindow.unmaximize()
      else mainWindow?.maximize()
    })
    ipcMain.handle('window:close', () => mainWindow?.close())
    ipcMain.handle('window:hide', () => mainWindow?.hide())
    ipcMain.handle('window:show', () => { mainWindow?.show(); mainWindow?.focus() })

    if (process.env.ELECTRON_RENDERER_URL) {
      mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
      mainWindow.webContents.openDevTools()
    } else {
      mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
    }

    mainWindow.on('closed', () => {
      mainWindow = null
    })
    
  } catch (error) {
    console.error('Error creating window:', error)
    logToFile('ERROR creating window: ' + String(error))
    app.quit()
  }
}

app.whenReady().then(() => {
  try {
    registerIpcHandlers()
  } catch (error) {
    console.error('Error registering IPC handlers:', error)
    logToFile('ERROR registering IPC handlers: ' + String(error))
  }
  createWindow()
  
  // Start auto-update check if enabled
  startAutoUpdate()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
  
  // Stop auto-update when app quits
  app.on('before-quit', () => {
    stopAutoUpdate()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err)
  logToFile(`UNCAUGHT EXCEPTION: ${err.message}\n${err.stack}`)
  mainWindow?.webContents.send('event:launch-crash', {
    instanceId: 'system',
    log: err.stack || err.message
  })
})

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason)
  logToFile(`UNHANDLED REJECTION: ${String(reason)}`)
})

// Log critical errors only
const originalError = console.error
console.error = (...args) => {
  originalError(...args)
  logToFile('ERROR: ' + args.join(' '))
}
