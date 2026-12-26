// Shared types between main and renderer processes

export type EditionType = 'java' | 'bedrock' | 'preview' | 'education'

export type LoaderType = 'vanilla' | 'fabric' | 'forge' | 'neoforge' | 'quilt' | 'optifine' | 'liteloader'

export type JavaVersion = 8 | 11 | 17 | 21 | 25

export interface JavaInstance {
  id: string
  name: string
  version: string
  loader: LoaderType
  loaderVersion?: string
  javaVersion: JavaVersion
  javaRuntimeMajor?: number  // Per-instance Java runtime selection (8, 11, 17, 21)
  gamePath: string
  createdAt: number
  lastPlayed?: number
  icon?: string
  iconUrl?: string        // 'builtin:key' or 'file://...' (user-selected icon)
  mods: string[]
  shaders: string[]
  texturePacks: string[]
  datapacks: string[]
  memory: {
    min: number
    max: number
  }
  memoryMax?: number      // shorthand used by InstanceCard
  jvmArgs: string[]
}

export interface BedrockVersion {
  name: string
  uuid: string
  type: 'release' | 'preview'
  downloadUrls?: string[]
  isInstalled?: boolean
  isUnlocked?: boolean
}

export interface Account {
  id: string
  type: 'elyby' | 'offline' | 'microsoft'
  username: string
  elybyProfile?: ElyByProfile
  microsoftProfile?: MicrosoftProfile
}

export interface MicrosoftProfile {
  id: string
  name: string
  accessToken: string
  clientToken: string
  refreshToken: string
}

export interface AppConfig {
  firstRun: boolean
  language: string
  theme: string
  customTheme?: CustomTheme
  // Legacy single auth (kept for migration)
  auth: AuthConfig
  // Multi-account system
  accounts?: Account[]
  activeAccountId?: string
  javaPath?: string
  groqApiKey: string
  groqModel: string
  defaultMemoryMin: number
  defaultMemoryMax: number
  closeLauncherOnLaunch: boolean
  backgroundDownloads: boolean
  curseforgApiKey?: string
  customLauncherLogo?: string // file:// path to custom launcher icon
  aiMaxTokens?: number
  aiMemoryLimit?: number
  aiAutoFix?: boolean
  autoUpdateLauncher?: boolean
}

export interface AuthConfig {
  type: 'elyby' | 'offline' | 'microsoft'
  username?: string
  uuid?: string
  accessToken?: string
  clientToken?: string
  elybyProfile?: ElyByProfile
  microsoftProfile?: MicrosoftProfile
}

export interface ElyByProfile {
  id: string
  name: string
  accessToken: string
  clientToken: string
  refreshToken?: string
}

export interface CustomTheme {
  bg: string
  surface: string
  surface2: string
  text: string
  textMuted: string
  accent: string
  accentHover: string
  border: string
  danger: string
  success: string
}

export interface ModInfo {
  id: string
  slug: string
  name: string
  description: string
  author: string
  downloads: number
  icon?: string
  versions: ModVersion[]
  source: 'modrinth' | 'curseforge'
  categories: string[]
  projectType: 'mod' | 'shader' | 'resourcepack' | 'datapack' | 'modpack' | 'world'
}

export interface ModVersion {
  id: string
  name: string
  versionNumber: string
  gameVersions: string[]
  loaders: string[]
  downloadUrl: string
  filename: string
  dependencies: ModDependency[]
  releaseType: 'release' | 'beta' | 'alpha'
}

export interface ModDependency {
  projectId: string
  versionId?: string
  dependencyType: 'required' | 'optional' | 'incompatible' | 'embedded'
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system'
  content: string
  timestamp: number
}

export interface GroqModel {
  id: string
  object: string
  created: number
  owned_by: string
  context_window?: number
}

export interface MCVersionManifest {
  latest: {
    release: string
    snapshot: string
  }
  versions: MCVersion[]
}

export interface MCVersion {
  id: string
  type: 'release' | 'snapshot' | 'old_beta' | 'old_alpha'
  url: string
  time: string
  releaseTime: string
}

export interface MCVersionDetails {
  id: string
  type: string
  mainClass: string
  minecraftArguments?: string
  arguments?: {
    game: (string | MCArgumentRule)[]
    jvm: (string | MCArgumentRule)[]
  }
  libraries: MCLibrary[]
  downloads: {
    client: { url: string; sha1: string; size: number }
  }
  assetIndex: {
    id: string
    url: string
    sha1: string
    size: number
    totalSize: number
  }
  javaVersion?: { component: string; majorVersion: number }
}

export interface MCArgumentRule {
  rules?: { action: string; features?: Record<string, boolean>; os?: { name?: string; version?: string } }[]
  value: string | string[]
}

export interface MCLibrary {
  name: string
  url?: string  // Base Maven repo URL (used by Fabric/Quilt/Forge profile format)
  downloads?: {
    artifact?: { path: string; url: string; sha1: string; size: number }
    classifiers?: Record<string, { path: string; url: string; sha1: string; size: number }>
  }
  rules?: { action: string; os?: { name: string } }[]
  natives?: Record<string, string>
  extract?: { exclude: string[] }
}

export interface IpcResponse<T = void> {
  success: boolean
  data?: T
  error?: string
}

// IPC Channel names
export const IPC = {
  // Config
  CONFIG_GET: 'config:get',
  CONFIG_SET: 'config:set',
  CONFIG_RESET: 'config:reset',

  // Auth
  AUTH_ELYBY_LOGIN: 'auth:elyby:login',
  AUTH_ELYBY_REFRESH: 'auth:elyby:refresh',
  AUTH_LOGOUT: 'auth:logout',

  // Java
  JAVA_LIST_VERSIONS: 'java:list-versions',
  JAVA_DOWNLOAD_RUNTIME: 'java:download-runtime',
  JAVA_GET_RUNTIME_PATH: 'java:get-runtime-path',

  // Instances
  INSTANCE_LIST: 'instance:list',
  INSTANCE_CREATE: 'instance:create',
  INSTANCE_DELETE: 'instance:delete',
  INSTANCE_UPDATE: 'instance:update',
  INSTANCE_LAUNCH: 'instance:launch',
  INSTANCE_KILL: 'instance:kill',

  // Minecraft versions
  MC_VERSION_LIST: 'mc:version-list',
  MC_FABRIC_LOADERS: 'mc:fabric-loaders',
  MC_FORGE_VERSIONS: 'mc:forge-versions',
  MC_NEOFORGE_VERSIONS: 'mc:neoforge-versions',
  MC_INSTALL_LOADER: 'mc:install-loader',

  // Bedrock
  BEDROCK_STATUS: 'bedrock:status',
  BEDROCK_VERSION_LIST: 'bedrock:version-list',
  BEDROCK_INSTALL_BYPASS: 'bedrock:install-bypass',
  BEDROCK_REMOVE_BYPASS: 'bedrock:remove-bypass',
  BEDROCK_LAUNCH: 'bedrock:launch',
  BEDROCK_DOWNLOAD_VERSION: 'bedrock:download-version',

  // Mods
  MOD_SEARCH: 'mod:search',
  MOD_GET_VERSIONS: 'mod:get-versions',
  MOD_INSTALL: 'mod:install',
  MOD_UNINSTALL: 'mod:uninstall',
  MOD_GET_DEPENDENCIES: 'mod:get-dependencies',
  MOD_LIST_INSTALLED: 'mod:list-installed',

  // AI
  AI_CHAT: 'ai:chat',
  AI_FIX_CRASH: 'ai:fix-crash',
  AI_LIST_MODELS: 'ai:list-models',
  AI_CLEAR_HISTORY: 'ai:clear-history',

  // System
  OPEN_FOLDER: 'system:open-folder',
  SHOW_LOG: 'system:show-log',
  APP_VERSION: 'system:app-version',

  // Events (main -> renderer)
  LAUNCH_OUTPUT: 'event:launch-output',
  LAUNCH_CRASH: 'event:launch-crash',
  DOWNLOAD_PROGRESS: 'event:download-progress'
} as const
