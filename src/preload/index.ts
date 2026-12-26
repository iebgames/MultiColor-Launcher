import { contextBridge, ipcRenderer } from 'electron'

const api = {
  // ── Config ─────────────────────────────────────────────────────────────────
  configGet: () => ipcRenderer.invoke('config:get'),
  configSet: (partial: unknown) => ipcRenderer.invoke('config:set', partial),
  configReset: () => ipcRenderer.invoke('config:reset'),

  // ── Auth (legacy single) ────────────────────────────────────────────────────
  authElybyLogin: (username: string, password: string) => ipcRenderer.invoke('auth:elyby:login', username, password),
  authElybyRefresh: () => ipcRenderer.invoke('auth:elyby:refresh'),
  authLogout: () => ipcRenderer.invoke('auth:logout'),

  // ── Auth: ely.by OAuth2 PKCE ────────────────────────────────────────────────
  authElybyOAuth: () => ipcRenderer.invoke('auth:elyby:oauth'),

  // ── Auth: Microsoft OAuth2 ────────────────────────────────────────────────────
  authMicrosoftOAuth: () => ipcRenderer.invoke('auth:microsoft:login'),
  authValidateOfflineUsername: (username: string) => ipcRenderer.invoke('auth:validate-offline-username', username),

  // ── Multi-Account Management ───────────────────────────────────────────────
  accountsList: () => ipcRenderer.invoke('accounts:list'),
  accountsAddOffline: (username: string) => ipcRenderer.invoke('accounts:add-offline', username),
  accountsAddElybyOAuth: () => ipcRenderer.invoke('accounts:add-elyby-oauth'),
  accountsAddMicrosoftOAuth: () => ipcRenderer.invoke('accounts:add-microsoft-oauth'),
  accountsRemove: (accountId: string) => ipcRenderer.invoke('accounts:remove', accountId),
  accountsSetActive: (accountId: string) => ipcRenderer.invoke('accounts:set-active', accountId),

  // ── Java runtime ────────────────────────────────────────────────────────────
  javaListVersions: () => ipcRenderer.invoke('java:list-versions'),
  javaDownloadRuntime: (major: number) => ipcRenderer.invoke('java:download-runtime', major),
  javaGetRuntimePath: (major: number) => ipcRenderer.invoke('java:get-runtime-path', major),

  // ── Instances ───────────────────────────────────────────────────────────────
  instanceList: () => ipcRenderer.invoke('instance:list'),
  instanceCreate: (data: unknown) => ipcRenderer.invoke('instance:create', data),
  instanceDelete: (id: string) => ipcRenderer.invoke('instance:delete', id),
  instanceUpdate: (id: string, partial: unknown) => ipcRenderer.invoke('instance:update', id, partial),
  instanceLaunch: (id: string) => ipcRenderer.invoke('instance:launch', id),
  instanceKill: (id: string) => ipcRenderer.invoke('instance:kill', id),

  // ── MC versions ─────────────────────────────────────────────────────────────
  mcVersionList: () => ipcRenderer.invoke('mc:version-list'),
  mcFabricLoaders: (mcVersion: string) => ipcRenderer.invoke('mc:fabric-loaders', mcVersion),
  mcForgeVersions: (mcVersion: string) => ipcRenderer.invoke('mc:forge-versions', mcVersion),
  mcNeoforgeVersions: (mcVersion: string) => ipcRenderer.invoke('mc:neoforge-versions', mcVersion),
  mcQuiltVersions: (mcVersion: string) => ipcRenderer.invoke('mc:quilt-versions', mcVersion),
  mcOptiFineVersions: (mcVersion: string) => ipcRenderer.invoke('mc:optifine-versions', mcVersion),
  mcInstallLoader: (instanceId: string, loader: string, loaderVersion: string) =>
    ipcRenderer.invoke('mc:install-loader', instanceId, loader, loaderVersion),

  // ── Bedrock ─────────────────────────────────────────────────────────────────
  bedrockStatus: (edition: string) => ipcRenderer.invoke('bedrock:status', edition),
  bedrockVersionList: (showOlderVersions: boolean = false, showLegacyBetaVersions: boolean = false) =>
    ipcRenderer.invoke('bedrock:version-list', showOlderVersions, showLegacyBetaVersions),
  bedrockInstallBypass: (edition: string) => ipcRenderer.invoke('bedrock:install-bypass', edition),
  bedrockRemoveBypass: (edition: string) => ipcRenderer.invoke('bedrock:remove-bypass', edition),
  bedrockLaunch: (edition: string) => ipcRenderer.invoke('bedrock:launch', edition),
  bedrockDownloadInstall: (edition: string, version: unknown) =>
    ipcRenderer.invoke('bedrock:download-install', edition, version),
  bedrockDeleteInstallation: (edition: string) => ipcRenderer.invoke('bedrock:delete-installation', edition),

  // ── Mods ────────────────────────────────────────────────────────────────────
  modSearch: (params: unknown) => ipcRenderer.invoke('mod:search', params),
  modGetVersions: (projectId: string, source: string, mcVersion: string, loader: string) =>
    ipcRenderer.invoke('mod:get-versions', projectId, source, mcVersion, loader),
  modGetDetails: (projectId: string, source?: string) =>
    ipcRenderer.invoke('mod:get-details', projectId, source),
  modInstall: (instanceId: string, projectId: string, versionId: string, projectType: string, targetPath?: string) =>
    ipcRenderer.invoke('mod:install', instanceId, projectId, versionId, projectType, targetPath),
  modToggle: (instanceId: string, filename: string, type: string, targetPath?: string) =>
    ipcRenderer.invoke('mod:toggle', instanceId, filename, type, targetPath),
  modUninstall: (instanceId: string, filename: string, type: string, targetPath?: string) =>
    ipcRenderer.invoke('mod:uninstall', instanceId, filename, type, targetPath),
  listDirectory: (dirPath: string) => ipcRenderer.invoke('fs:list-directory', dirPath),
  modGetDependencies: (projectId: string, versionId: string, mcVersion: string, loader: string, instanceId?: string) =>
    ipcRenderer.invoke('mod:get-dependencies', projectId, versionId, mcVersion, loader, instanceId),
  modIsInstalled: (instanceId: string, filename: string, type: string) =>
    ipcRenderer.invoke('mod:is-installed', instanceId, filename, type),
  modListInstalled: (instanceId: string) => ipcRenderer.invoke('mod:list-installed', instanceId),
  modInstallModpack: (modpackId: string, versionId: string, name: string) =>
    ipcRenderer.invoke('mod:install-modpack', modpackId, versionId, name),

  // ── AI ──────────────────────────────────────────────────────────────────────
  aiChat: (messages: unknown[], model: string, apiKey: string) =>
    ipcRenderer.invoke('ai:chat', messages, model, apiKey),
  aiFixCrash: (crashLog: string, model: string, apiKey: string) =>
    ipcRenderer.invoke('ai:fix-crash', crashLog, model, apiKey),
  aiListModels: (apiKey: string) => ipcRenderer.invoke('ai:list-models', apiKey),
  aiClearHistory: (instanceId?: string) => ipcRenderer.invoke('ai:clear-history', instanceId),
  aiGetHistory: (instanceId?: string) => ipcRenderer.invoke('ai:get-history', instanceId),
  aiSaveHistory: (messages: unknown[], instanceId?: string) => ipcRenderer.invoke('ai:save-history', messages, instanceId),
  aiListSessions: () => ipcRenderer.invoke('ai:list-sessions'),
  aiDeleteSession: (sessionId: string) => ipcRenderer.invoke('ai:delete-session', sessionId),

  // ── System ──────────────────────────────────────────────────────────────────
  openFolder: (path: string) => ipcRenderer.invoke('system:open-folder', path),
  openExternal: (url: string) => ipcRenderer.invoke('system:open-external', url),
  appVersion: () => ipcRenderer.invoke('system:app-version'),
  refocusWindow: () => ipcRenderer.send('window:refocus'),
  pickIcon: () => ipcRenderer.invoke('system:pick-icon'),
  pickLauncherLogo: () => ipcRenderer.invoke('system:pick-launcher-logo'),

  // ── Window controls ─────────────────────────────────────────────────────────
  windowMinimize: () => ipcRenderer.invoke('window:minimize'),
  windowMaximize: () => ipcRenderer.invoke('window:maximize'),
  windowClose: () => ipcRenderer.invoke('window:close'),

  // ── Events: main → renderer ─────────────────────────────────────────────────
  onLaunchOutput: (callback: (data: { instanceId: string; line: string }) => void) => {
    ipcRenderer.on('event:launch-output', (_e, data) => callback(data))
    return () => ipcRenderer.removeAllListeners('event:launch-output')
  },
  onLaunchCrash: (callback: (data: { instanceId: string; log: string }) => void) => {
    ipcRenderer.on('event:launch-crash', (_e, data) => callback(data))
    return () => ipcRenderer.removeAllListeners('event:launch-crash')
  },
  onLaunchExit: (callback: (data: { instanceId: string; code: number | null }) => void) => {
    ipcRenderer.on('event:launch-exit', (_e, data) => callback(data))
    return () => ipcRenderer.removeAllListeners('event:launch-exit')
  },
  onDownloadProgress: (callback: (data: { label: string; percent: number }) => void) => {
    ipcRenderer.on('event:download-progress', (_e, data) => callback(data))
    return () => ipcRenderer.removeAllListeners('event:download-progress')
  },
  onToast: (callback: (data: { type: 'error' | 'success' | 'info'; message: string }) => void) => {
    ipcRenderer.on('event:toast', (_e, data) => callback(data))
    return () => ipcRenderer.removeAllListeners('event:toast')
  },
  bedrockInstallBypassScript: (edition: string) => ipcRenderer.invoke('bedrock:install-bypass-script', edition),
}

contextBridge.exposeInMainWorld('api', api)
