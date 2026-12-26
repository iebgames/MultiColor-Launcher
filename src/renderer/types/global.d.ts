// Type declarations for window.api (exposed via contextBridge in preload)
export {}

type IR<T> = Promise<import('../../shared/types').IpcResponse<T>>
type Account = import('../../shared/types').Account
type ElyByProfile = import('../../shared/types').ElyByProfile
type MicrosoftProfile = import('../../shared/types').MicrosoftProfile
type AppConfig = import('../../shared/types').AppConfig
type JavaInstance = import('../../shared/types').JavaInstance
type MCVersionManifest = import('../../shared/types').MCVersionManifest

interface AiCommandResult { cmd: string; description: string; success: boolean; error?: string }
interface AiReply { reply: string; commandResults?: AiCommandResult[] }

declare global {
  interface Window {
    api: {
      // Config
      configGet: () => IR<AppConfig>
      configSet: (partial: Partial<AppConfig>) => IR<AppConfig>
      configReset: () => IR<AppConfig>

      // Auth
      authElybyLogin: (username: string, password: string) => IR<ElyByProfile>
      authElybyRefresh: () => IR<ElyByProfile>
      authLogout: () => IR<void>
      authElybyOAuth: () => IR<ElyByProfile>
      authMicrosoftOAuth: () => IR<MicrosoftProfile>
      authValidateOfflineUsername: (username: string) => IR<{ valid: boolean; error?: string }>

      // Multi-Account Management
      accountsList: () => IR<{ accounts: Account[]; activeAccountId: string | null }>
      accountsAddOffline: (username: string) => IR<Account>
      accountsAddElybyOAuth: () => IR<Account>
      accountsAddMicrosoftOAuth: () => IR<Account>
      accountsRemove: (accountId: string) => IR<{ accounts: Account[]; activeAccountId?: string }>
      accountsSetActive: (accountId: string) => IR<Account>

      // Java runtime
      javaListVersions: () => IR<{ major: number; path: string }[]>
      javaDownloadRuntime: (major: number) => IR<string>
      javaGetRuntimePath: (major: number) => IR<string | null>

      // Instances
      instanceList: () => IR<JavaInstance[]>
      instanceCreate: (data: Partial<JavaInstance>) => IR<JavaInstance>
      instanceDelete: (id: string) => IR<void>
      instanceUpdate: (id: string, partial: Partial<JavaInstance>) => IR<JavaInstance>
      instanceLaunch: (id: string) => IR<void>
      instanceKill: (id: string) => IR<void>

      // MC versions
      mcVersionList: () => IR<MCVersionManifest>
      mcFabricLoaders: (mcVersion: string) => IR<string[]>
      mcForgeVersions: (mcVersion: string) => IR<string[]>
      mcNeoforgeVersions: (mcVersion: string) => IR<string[]>
      mcQuiltVersions: (mcVersion: string) => IR<string[]>
      mcOptiFineVersions: (mcVersion: string) => IR<string[]>
      mcInstallLoader: (instanceId: string, loader: string, loaderVersion: string) => IR<void>

      // Bedrock
      bedrockStatus: (edition: string) => IR<{ installed: boolean; contentPath: string | null; bypassInstalled: boolean }>
      bedrockVersionList: (showOlderVersions?: boolean, showLegacyBetaVersions?: boolean) => IR<{ name: string; type: string; downloadUrls: string[] }[]>
      bedrockInstallBypass: (edition: string) => IR<void>
      bedrockInstallBypassScript: (edition: string) => IR<void>
      bedrockRemoveBypass: (edition: string) => IR<void>
      bedrockLaunch: (edition: string) => IR<void>
      bedrockDownloadInstall: (edition: string, version: unknown) => IR<void>
      bedrockDeleteInstallation: (edition: string) => IR<void>

      // Mods
      modSearch: (params: unknown) => IR<unknown>
      modGetVersions: (projectId: string, source: string, mcVersion: string, loader: string) => IR<unknown[]>
      modInstall: (instanceId: string, projectId: string, versionId: string, projectType: string, targetPath?: string) => IR<void>
      modUninstall: (instanceId: string, filename: string, type: string) => IR<void>
      modGetDependencies: (projectId: string, versionId: string, mcVersion: string, loader: string, instanceId?: string) => IR<unknown[]>
      modIsInstalled: (instanceId: string, filename: string, type: string) => IR<boolean>
      modListInstalled: (instanceId: string) => IR<unknown[]>
      modInstallModpack: (modpackId: string, versionId: string, name: string) => IR<string>

      // AI
      aiChat: (messages: unknown[], model: string, apiKey: string) => IR<AiReply | string>
      aiFixCrash: (crashLog: string, model: string, apiKey: string) => IR<AiReply | string>
      aiExecuteCommands: (commands: unknown[]) => IR<AiCommandResult[]>
      aiListModels: (apiKey: string) => IR<import('../../shared/types').GroqModel[]>
      aiClearHistory: (instanceId?: string) => IR<void>
      aiGetHistory: (instanceId?: string) => IR<import('../../shared/types').ChatMessage[]>
      aiSaveHistory: (messages: import('../../shared/types').ChatMessage[], instanceId?: string) => IR<void>
      aiListSessions: () => IR<string[]>
      aiDeleteSession: (sessionId: string) => IR<void>

      // System
      openFolder: (path: string) => IR<void>
      openExternal: (url: string) => IR<void>
      appVersion: () => IR<string>
      listDirectory: (path: string) => IR<string[]>
      pickLauncherLogo: () => IR<string | null>
      pickIcon: () => IR<string | null>

      // Window controls
      windowMinimize: () => IR<void>
      windowMaximize: () => IR<void>
      windowClose: () => IR<void>

      // Events: main → renderer
      onLaunchOutput: (cb: (data: { instanceId: string; line: string }) => void) => () => void
      onLaunchCrash: (cb: (data: { instanceId: string; log: string }) => void) => () => void
      onLaunchExit: (cb: (data: { instanceId: string; code: number | null }) => void) => () => void
      onDownloadProgress: (cb: (data: { label: string; percent: number }) => void) => () => void
      onToast?: (cb: (data: { type: 'error' | 'success' | 'info'; message: string }) => void) => () => void
    }
  }
}
