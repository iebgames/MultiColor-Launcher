// electron-store v7 — CommonJS compatible (v8+ is ESM-only, breaks in electron-vite)
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Store = require('electron-store')
import type { AppConfig } from '../../shared/types'

const defaults: AppConfig = {
  firstRun: true,
  language: 'en',
  theme: 'dark',
  auth: { type: 'offline', username: 'Player' },
  accounts: [
    // Default offline account for cracked mode
    { id: 'default-offline', type: 'offline', username: 'Player' }
  ],
  activeAccountId: 'default-offline',
  groqApiKey: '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',
  groqModel: 'qwen-2.5-72b-preview', // Using qwen-2.5-72b-preview as qwen3.6 27b equivalent
  defaultMemoryMin: 512,
  defaultMemoryMax: 2048,
  closeLauncherOnLaunch: false,
  backgroundDownloads: false,
  aiMaxTokens: 4096,
  aiMemoryLimit: 50,
  aiAutoFix: false,
  autoUpdateLauncher: false
}

const store = new Store({
  name: 'config',
  defaults
})

export function getConfig(): AppConfig {
  const cfg = store.store as AppConfig
  if (!cfg.groqModel || cfg.groqModel.includes('llama3-') || cfg.groqModel.includes('qwen/')) {
    cfg.groqModel = 'qwen-2.5-72b-preview'
    store.store = cfg
  }
  return cfg
}

export function setConfig(partial: Partial<AppConfig>): AppConfig {
  const current = getConfig()
  const merged = deepMerge(current as Record<string, unknown>, partial as Record<string, unknown>) as AppConfig
  store.store = merged
  return merged
}

export function resetConfig(): AppConfig {
  store.clear()
  store.store = { ...defaults }
  return getConfig()
}

function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
  const result = { ...target }
  for (const key of Object.keys(source)) {
    const sv = source[key]
    const tv = target[key]
    if (sv !== null && typeof sv === 'object' && !Array.isArray(sv) &&
        tv !== null && typeof tv === 'object' && !Array.isArray(tv)) {
      result[key] = deepMerge(tv as Record<string, unknown>, sv as Record<string, unknown>)
    } else {
      result[key] = sv
    }
  }
  return result
}
