import { ipcMain, shell, app, dialog } from 'electron'
import { getConfig, setConfig, resetConfig } from './config-manager'
import { elybyLogin, elybyOAuthLogin, elybyRefresh, elybyLogout, offlineAuth, microsoftOAuthLogin, validateOfflineUsername } from './auth-manager'
import type { MicrosoftProfile } from '../shared/types'
import { listRuntimes, downloadRuntime, getRuntimePath } from './java-manager'
import { listInstances, createInstance, deleteInstance, updateInstance, getInstance, listMods, listShaders, listTexturePacks } from './instance-manager'
import { fetchVersionManifest, fetchFabricLoaders, fetchForgeVersions, fetchNeoForgeVersions, fetchQuiltVersions, fetchOptiFineVersions, launchInstance, killInstance } from './java-launcher'
import { getBedrockStatus, fetchBedrockVersionList, installBypass, installBypassWithScript, removeBypass, launchBedrock, downloadAndInstallVersion, deleteBedrockInstallation } from './bedrock-launcher'
import { searchMods, getProjectVersions, getProjectDetails, installMod, uninstallMod, toggleMod, listInstalledMods, findCompatibleVersion, resolveDependencies, installModpack, isModInstalled } from './mod-manager'
import { chatCompletion, analyzeCrashLog, listModels, getChatHistory, saveChatHistory, clearHistory, listChatSessions, deleteChatSession } from './ai-manager'
import type { ChatMessage } from '../shared/types'
import type { IpcResponse } from '../../shared/types'
import { checkForUpdates, startAutoUpdate, stopAutoUpdate } from './index'

function ok<T>(data: T): IpcResponse<T> {
  return { success: true, data }
}
function err(e: unknown): IpcResponse<never> {
  const msg = e instanceof Error ? e.message : String(e)
  console.error('[IPC Error]', msg)
  return { success: false, error: msg }
}

export function registerIpcHandlers() {
  // ── Config ──────────────────────────────────────────────────────────────
  ipcMain.handle('config:get', () => ok(getConfig()))
  ipcMain.handle('config:set', (_e, partial) => { 
    try { 
      const result = setConfig(partial)
      // Handle auto-update restart if setting changed
      if (partial.autoUpdateLauncher !== undefined) {
        // Restart auto-update
        stopAutoUpdate()
        startAutoUpdate()
      }
      return ok(result) 
    } catch(e) { return err(e) } 
  })
  ipcMain.handle('config:reset', () => { try { return ok(resetConfig()) } catch(e) { return err(e) } })
  
  // ── Updates ─────────────────────────────────────────────────────────────
  ipcMain.handle('updates:check', async () => { 
    try { 
      await checkForUpdates()
      return ok({ success: true }) 
    } catch(e) { return err(e) } 
  })

  // ── Auth ─────────────────────────────────────────────────────────────────
  ipcMain.handle('auth:elyby:login', async (_e, username: string, password: string) => {
    try {
      const profile = await elybyLogin(username, password)
      setConfig({ auth: { type: 'elyby', elybyProfile: profile } })
      return ok(profile)
    } catch(e) { return err(e) }
  })
  ipcMain.handle('auth:elyby:refresh', async () => {
    try {
      const config = getConfig()
      if (config.auth.type !== 'elyby' || !config.auth.elybyProfile) throw new Error('Not logged in with ely.by')
      const profile = await elybyRefresh(config.auth.elybyProfile)
      setConfig({ auth: { ...config.auth, elybyProfile: profile } })
      return ok(profile)
    } catch(e) { return err(e) }
  })
  ipcMain.handle('auth:logout', async () => {
    try {
      const config = getConfig()
      if (config.auth.type === 'elyby' && config.auth.elybyProfile) {
        await elybyLogout(config.auth.elybyProfile).catch(() => {})
      }
      setConfig({ auth: { type: 'offline', username: 'Player' } })
      return ok(undefined)
    } catch(e) { return err(e) }
  })
  ipcMain.handle('auth:microsoft:login', async () => {
    try {
      const profile = await microsoftOAuthLogin()
      setConfig({ auth: { type: 'microsoft', microsoftProfile: profile } })
      return ok(profile)
    } catch(e) { return err(e) }
  })
  ipcMain.handle('auth:validate-offline-username', (_e, username: string) => {
    try { return ok(validateOfflineUsername(username)) }
    catch(e) { return err(e) }
  })

  // ── Java Runtimes ────────────────────────────────────────────────────────
  ipcMain.handle('java:list-versions', () => ok(listRuntimes()))
  ipcMain.handle('java:download-runtime', async (_e, major: number) => {
    try { return ok(await downloadRuntime(major as 8|11|17|21|25)) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('java:get-runtime-path', (_e, major: number) => ok(getRuntimePath(major)))

  // ── Instances ────────────────────────────────────────────────────────────
  ipcMain.handle('instance:list', () => ok(listInstances()))
  ipcMain.handle('instance:create', (_e, data) => { try { return ok(createInstance(data)) } catch(e) { return err(e) } })
  ipcMain.handle('instance:delete', (_e, id: string) => { try { deleteInstance(id); return ok(undefined) } catch(e) { return err(e) } })
  ipcMain.handle('instance:update', (_e, id: string, partial) => { try { return ok(updateInstance(id, partial)) } catch(e) { return err(e) } })
  ipcMain.handle('instance:launch', async (_e, id: string) => {
    try { await launchInstance(id); return ok(undefined) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('instance:kill', (_e, id: string) => { try { killInstance(id); return ok(undefined) } catch(e) { return err(e) } })

  // ── MC Versions ──────────────────────────────────────────────────────────
  ipcMain.handle('mc:version-list', async () => {
    try { return ok(await fetchVersionManifest()) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('mc:fabric-loaders', async (_e, mcVersion: string) => {
    try { return ok(await fetchFabricLoaders(mcVersion)) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('mc:forge-versions', async (_e, mcVersion: string) => {
    try { return ok(await fetchForgeVersions(mcVersion)) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('mc:neoforge-versions', async (_e, mcVersion: string) => {
    try { return ok(await fetchNeoForgeVersions(mcVersion)) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('mc:quilt-versions', async (_e, mcVersion: string) => {
    try { return ok(await fetchQuiltVersions(mcVersion)) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('mc:optifine-versions', async (_e, mcVersion: string) => {
    try { return ok(await fetchOptiFineVersions(mcVersion)) }
    catch(e) { return err(e) }
  })

  // ── Bedrock ──────────────────────────────────────────────────────────────
  ipcMain.handle('bedrock:status', (_e, edition: string) => {
    try { return ok(getBedrockStatus(edition as 'bedrock'|'preview'|'education')) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('bedrock:version-list', async (_e, showOlderVersions: boolean = false, showLegacyBetaVersions: boolean = false) => {
    try { return ok(await fetchBedrockVersionList(showOlderVersions, showLegacyBetaVersions)) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('bedrock:install-bypass', async (_e, edition: string) => {
    try { await installBypass(edition as 'bedrock'|'preview'|'education'); return ok(undefined) }
    catch(e) { return err(e) }
  })

  ipcMain.handle('bedrock:install-bypass-script', async (_e, edition: string) => {
    try { await installBypassWithScript(edition as 'bedrock'|'preview'|'education'); return ok(undefined) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('bedrock:remove-bypass', (_e, edition: string) => {
    try { removeBypass(edition as 'bedrock'|'preview'|'education'); return ok(undefined) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('bedrock:launch', (_e, edition: string) => {
    try { launchBedrock(edition as 'bedrock'|'preview'|'education'); return ok(undefined) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('bedrock:delete-installation', (_e, edition: string) => {
    try { deleteBedrockInstallation(edition as 'bedrock'|'preview'|'education'); return ok(undefined) }
    catch(e) { return err(e) }
  })

  // ── Mods (Modrinth) ──────────────────────────────────────────────────────
  ipcMain.handle('mod:search', async (_e, params) => {
    try { return ok(await searchMods(params)) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('mod:get-versions', async (_e, projectId: string, source: string, mcVersion: string, loader: string) => {
    try {
      return ok(await getProjectVersions(projectId, mcVersion ? [mcVersion] : [], loader ? [loader] : [], source))
    }
    catch(e) { return err(e) }
  })
  ipcMain.handle('mod:install', async (_e, instanceId: string, projectId: string, versionId: string, projectType: string, targetPath?: string) => {
    try { return ok(await installMod(instanceId, projectId, versionId, projectType, targetPath)) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('mod:get-details', async (_e, projectId: string, source?: string) => {
    try { return ok(await getProjectDetails(projectId, source)) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('mod:toggle', (_e, instanceId: string, filename: string, type: string, targetPath?: string) => {
    try { return ok(toggleMod(instanceId, filename, type, targetPath)) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('mod:uninstall', (_e, instanceId: string, filename: string, type: string, targetPath?: string) => {
    try { uninstallMod(instanceId, filename, type, targetPath); return ok(undefined) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('mod:get-dependencies', async (_e, projectId: string, versionId: string, mcVersion: string, loader: string, instanceId?: string) => {
    try { return ok(await resolveDependencies(projectId, versionId, mcVersion, loader, instanceId)) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('mod:is-installed', (_e, instanceId: string, filename: string, type: string) => {
    try { return ok(isModInstalled(instanceId, filename, type)) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('mod:list-installed', (_e, instanceId: string) => {
    try { return ok(listInstalledMods(instanceId)) }
    catch(e) { return err(e) }
  })

  ipcMain.handle('mod:install-modpack', async (_e, modpackId: string, versionId: string, name: string) => {
    try { return ok(await installModpack(modpackId, versionId, name)) }
    catch(e) { return err(e) }
  })

  // ── AI ───────────────────────────────────────────────────────────────────
  ipcMain.handle('ai:chat', async (_e, messages, model: string, apiKey: string) => {
    try {
      const { extractCommands, executeCommands } = await import('./ai-manager')
      const reply = await chatCompletion(messages, model, apiKey)
      // Auto-execute any commands in the AI response
      const commands = extractCommands(reply)
      let commandResults = undefined
      if (commands.length > 0) {
        commandResults = await executeCommands(commands)
      }
      return ok({ reply, commandResults })
    } catch(e) { return err(e) }
  })

  ipcMain.handle('ai:fix-crash', async (_e, crashLog: string, model: string, apiKey: string) => {
    try {
      const { extractCommands, executeCommands } = await import('./ai-manager')
      const reply = await analyzeCrashLog(crashLog, model, apiKey)
      // Auto-extract and execute fix commands from AI response
      const commands = extractCommands(reply)
      let commandResults = undefined
      if (commands.length > 0) {
        commandResults = await executeCommands(commands)
      }
      return ok({ reply, commandResults })
    } catch(e) { return err(e) }
  })

  ipcMain.handle('ai:execute-commands', async (_e, commands: unknown[]) => {
    try {
      const { executeCommands } = await import('./ai-manager')
      const results = await executeCommands(commands as Parameters<typeof executeCommands>[0])
      return ok(results)
    } catch(e) { return err(e) }
  })

  ipcMain.handle('ai:list-models', async (_e, apiKey: string) => {
    try { return ok(await listModels(apiKey)) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('ai:clear-history', (_e, instanceId?: string) => {
    try { clearHistory(instanceId); return ok(undefined) }
    catch(e) { return err(e) }
  })

  ipcMain.handle('ai:get-history', (_e, instanceId?: string) => {
    try { return ok(getChatHistory(instanceId)) }
    catch(e) { return err(e) }
  })

  ipcMain.handle('ai:save-history', (_e, messages: ChatMessage[], instanceId?: string) => {
    try { saveChatHistory(messages, instanceId); return ok(undefined) }
    catch(e) { return err(e) }
  })

  ipcMain.handle('ai:list-sessions', () => {
    try { return ok(listChatSessions()) }
    catch(e) { return err(e) }
  })

  ipcMain.handle('ai:delete-session', (_e, sessionId: string) => {
    try { deleteChatSession(sessionId); return ok(undefined) }
    catch(e) { return err(e) }
  })

  // ── System ───────────────────────────────────────────────────────────────
  ipcMain.handle('system:open-folder', (_e, path: string) => {
    try { shell.openPath(path); return ok(undefined) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('system:open-external', (_e, url: string) => {
    try { shell.openExternal(url); return ok(undefined) }
    catch(e) { return err(e) }
  })
  ipcMain.handle('fs:list-directory', (_e, dirPath: string) => {
    try {
      const fs = require('fs') as typeof import('fs')
      if (!fs.existsSync(dirPath)) return ok([])
      return ok(fs.readdirSync(dirPath))
    } catch (e) { return err(e) }
  })

  ipcMain.handle('system:app-version', () => ok(app.getVersion()))
  ipcMain.on('window:refocus', () => {
    const win = getMainWindow()
    if (win && !win.isDestroyed()) {
      win.blur()
      win.focus()
      win.webContents.focus()
    }
  })
  ipcMain.handle('system:list-directory', (_e, path: string) => {
    try {
      const fs = require('fs')
      if (!fs.existsSync(path)) return ok([])
      const items = fs.readdirSync(path, { withFileTypes: true })
        .filter(item => item.isDirectory())
        .map(item => item.name)
      return ok(items)
    } catch(e) { return err(e) }
  })

  // ── ely.by OAuth2 PKCE ───────────────────────────────────────────────────
  ipcMain.handle('auth:elyby:oauth', async () => {
    try {
      const profile = await elybyOAuthLogin()
      const config = getConfig()
      setConfig({ ...config, auth: { type: 'elyby', elybyProfile: profile } })
      return ok(profile)
    } catch(e) { return err(e) }
  })

  // ── Bedrock: download + install specific version ─────────────────────────
  ipcMain.handle('bedrock:download-install', async (_e, edition: string, version: unknown) => {
    try {
      await downloadAndInstallVersion(edition as 'bedrock' | 'preview' | 'education', version as { name: string; type: 'release' | 'preview'; downloadUrls: string[] })
      return ok(undefined)
    } catch(e) {
      // Send global toast so error is visible even if user navigated away
      const msg = e instanceof Error ? e.message : String(e)
      const { getMainWindow } = await import('./index')
      getMainWindow()?.webContents.send('event:toast', { type: 'error', message: `Bedrock install failed: ${msg}` })
      return err(e)
    }
  })

  // ── Icon picker: open file dialog ────────────────────────────────────────
  ipcMain.handle('system:pick-icon', async () => {
    try {
      const result = await dialog.showOpenDialog({
        title: 'Select Instance Icon',
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'ico', 'gif', 'webp'] }],
        properties: ['openFile']
      })
      if (result.canceled || !result.filePaths.length) return ok(null)
      // Return file:// URL
      return ok('file://' + result.filePaths[0].replace(/\\/g, '/'))
    } catch(e) { return err(e) }
  })

  // ── Launcher logo picker ─────────────────────────────────────────────────
  ipcMain.handle('system:pick-launcher-logo', async () => {
    try {
      const result = await dialog.showOpenDialog({
        title: 'Select Launcher Logo',
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'ico'] }],
        properties: ['openFile']
      })
      if (result.canceled || !result.filePaths.length) return ok(null)
      // Return file:// URL
      return ok('file://' + result.filePaths[0].replace(/\\/g, '/'))
    } catch(e) { return err(e) }
  })

  // ── Multi-Account Management ──────────────────────────────────────────────
  ipcMain.handle('accounts:list', () => {
    const cfg = getConfig()
    return ok({ accounts: cfg.accounts || [], activeAccountId: cfg.activeAccountId || null })
  })

  ipcMain.handle('accounts:add-offline', (_e, username: string) => {
    try {
      const validation = validateOfflineUsername(username)
      if (!validation.valid) {
        throw new Error(validation.error || 'Invalid username')
      }

      const cfg = getConfig()
      const { uuid } = offlineAuth(username)
      const newAccount = { id: uuid, type: 'offline' as const, username }
      const accounts = [...(cfg.accounts || []).filter(a => a.id !== uuid), newAccount]
      const activeAccountId = uuid
      setConfig({ ...cfg, accounts, activeAccountId, auth: { type: 'offline', username, uuid } })
      return ok(newAccount)
    } catch(e) { return err(e) }
  })

  ipcMain.handle('accounts:add-elyby-oauth', async () => {
    try {
      const profile = await elybyOAuthLogin()
      const cfg = getConfig()
      const newAccount = {
        id: profile.id,
        type: 'elyby' as const,
        username: profile.name,
        elybyProfile: profile
      }
      const accounts = [...(cfg.accounts || []).filter(a => a.id !== profile.id), newAccount]
      const activeAccountId = profile.id
      setConfig({ ...cfg, accounts, activeAccountId, auth: { type: 'elyby', elybyProfile: profile } })
      return ok(newAccount)
    } catch(e) { return err(e) }
  })

  ipcMain.handle('accounts:add-microsoft-oauth', async () => {
    try {
      const profile = await microsoftOAuthLogin()
      const cfg = getConfig()
      const newAccount = {
        id: profile.id,
        type: 'microsoft' as const,
        username: profile.name,
        microsoftProfile: profile
      }
      const accounts = [...(cfg.accounts || []).filter(a => a.id !== profile.id), newAccount]
      const activeAccountId = profile.id
      setConfig({ ...cfg, accounts, activeAccountId, auth: { type: 'microsoft', microsoftProfile: profile } })
      return ok(newAccount)
    } catch(e) { return err(e) }
  })

  ipcMain.handle('accounts:remove', (_e, accountId: string) => {
    try {
      const cfg = getConfig()
      const accounts = (cfg.accounts || []).filter(a => a.id !== accountId)
      let activeAccountId = cfg.activeAccountId
      if (activeAccountId === accountId) {
        activeAccountId = accounts.length > 0 ? accounts[0].id : undefined
      }
      setConfig({ ...cfg, accounts, activeAccountId })
      return ok({ accounts, activeAccountId })
    } catch(e) { return err(e) }
  })

  ipcMain.handle('accounts:set-active', (_e, accountId: string) => {
    try {
      const cfg = getConfig()
      const account = (cfg.accounts || []).find(a => a.id === accountId)
      if (!account) throw new Error('Account not found')
      setConfig({ ...cfg, activeAccountId: accountId,
        auth: account.type === 'elyby'
          ? { type: 'elyby', elybyProfile: account.elybyProfile }
          : { type: 'offline', username: account.username }
      })
      return ok(account)
    } catch(e) { return err(e) }
  })
}
