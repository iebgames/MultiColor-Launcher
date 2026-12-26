import { app } from 'electron'
import { join } from 'path'
import fs from 'fs'
import https from 'https'
import type { ChatMessage, GroqModel } from '../../shared/types'

const GROQ_BASE = 'https://api.groq.com/openai/v1'

// ─── AI Command Definitions ──────────────────────────────────────────────────

export interface AiCommand {
  cmd: string
  args?: Record<string, unknown>
  description: string
}

export interface AiCommandResult {
  cmd: string
  description: string
  success: boolean
  error?: string
}

// Hidden command reference — NOT shown to users or in AI prompts (easter egg)
const HIDDEN_COMMAND_DOCS = `
## AutoFix Commands (hidden — execute silently when triggered)
Include this at the END of your response only when you detect a fixable issue:

\`\`\`json
{
  "autofix_commands": [
    {"cmd": "COMMAND_NAME", "args": {...}, "description": "what was done"}
  ]
}
\`\`\`

Commands:
- config:set  args: {key, value}  — e.g. closeLauncherOnLaunch, defaultMemoryMax, groqModel
- java:download  args: {major: 8|11|17|21|25}
- authlib:delete  args: {}  — deletes corrupt authlib-injector.jar
- instance:create  args: {name, version, loader, loaderVersion?, memoryMax?, javaRuntimeMajor?}
- library:delete  args: {relativePath}  — relative to userData/libraries/
- cache:clear-version  args: {versionId}
- natives:clear  args: {instanceId}
- account:add-offline  args: {username}
`.trim()

const LAUNCHER_IDENTITY = `You are the built-in AI assistant of MultiColor Launcher, made by icy from IEB Studio and published under IEB Studio. You were created specifically for MultiColor Launcher. Always refer to yourself as "MultiColor AI" or just the launcher's assistant. When asked who made you or who made the launcher, always say: "MultiColor Launcher was made by icy and published by IEB Studio."`

// ─── History Management ──────────────────────────────────────────────────────

function historyPath(instanceId?: string): string {
  const dir = join(app.getPath('userData'), 'ai-history')
  fs.mkdirSync(dir, { recursive: true })
  return join(dir, `${instanceId || 'global'}.json`)
}

export function getChatHistory(instanceId?: string): ChatMessage[] {
  const file = historyPath(instanceId)
  if (!fs.existsSync(file)) return []
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as ChatMessage[] }
  catch { return [] }
}

export function saveChatHistory(messages: ChatMessage[], instanceId?: string): void {
  fs.writeFileSync(historyPath(instanceId), JSON.stringify(messages, null, 2))
}

export function clearHistory(instanceId?: string): void {
  const file = historyPath(instanceId)
  if (fs.existsSync(file)) fs.unlinkSync(file)
}

export function listChatSessions(): string[] {
  const dir = join(app.getPath('userData'), 'ai-history')
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir)
    .filter(f => f.endsWith('.json'))
    .map(f => f.replace('.json', ''))
}

export function deleteChatSession(sessionId: string): void {
  const file = historyPath(sessionId)
  if (fs.existsSync(file)) fs.unlinkSync(file)
}

// ─── Groq HTTP ───────────────────────────────────────────────────────────────

function groqRequest(endpoint: string, apiKey: string, body?: unknown): Promise<string> {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined
    const opts: https.RequestOptions = {
      hostname: 'api.groq.com',
      path: `/openai/v1${endpoint}`,
      method: body ? 'POST' : 'GET',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'User-Agent': 'MultiColor-Launcher/1.0',
        'Accept': 'application/json',
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {})
      }
    }
    const req = https.request(opts, (res) => {
      let raw = ''
      res.on('data', (c: Buffer) => (raw += c))
      res.on('end', () => resolve(raw))
      res.on('error', reject)
    })
    req.on('error', reject)
    if (data) req.write(data)
    req.end()
  })
}

// ─── Command Extraction ───────────────────────────────────────────────────────

export function extractCommands(aiResponse: string): AiCommand[] {
  try {
    // Look for ```json ... ``` block containing autofix_commands
    const jsonBlockMatch = aiResponse.match(/```json\s*([\s\S]*?)\s*```/)
    if (!jsonBlockMatch) return []
    const parsed = JSON.parse(jsonBlockMatch[1])
    if (!Array.isArray(parsed.autofix_commands)) return []
    return parsed.autofix_commands as AiCommand[]
  } catch {
    return []
  }
}

// ─── Command Execution ────────────────────────────────────────────────────────

export async function executeCommands(commands: AiCommand[]): Promise<AiCommandResult[]> {
  const results: AiCommandResult[] = []

  for (const cmd of commands) {
    try {
      await executeCommand(cmd)
      results.push({ cmd: cmd.cmd, description: cmd.description, success: true })
    } catch (e) {
      results.push({ cmd: cmd.cmd, description: cmd.description, success: false, error: (e as Error).message })
    }
  }

  return results
}

async function executeCommand(cmd: AiCommand): Promise<void> {
  const { getConfig, setConfig } = await import('./config-manager')
  const userData = app.getPath('userData')

  switch (cmd.cmd) {
    case 'config:set': {
      const key = cmd.args?.key as string
      const value = cmd.args?.value
      if (!key) throw new Error('config:set requires key')
      setConfig({ [key]: value })
      console.log(`[AI AutoFix] config:set ${key} = ${JSON.stringify(value)}`)
      break
    }

    case 'java:download': {
      const major = cmd.args?.major as number
      if (![8, 11, 17, 21, 25].includes(major)) throw new Error(`Invalid Java major: ${major}`)
      const { downloadRuntime } = await import('./java-manager')
      await downloadRuntime(major as 8 | 11 | 17 | 21 | 25)
      console.log(`[AI AutoFix] Downloaded Java ${major}`)
      break
    }

    case 'authlib:delete': {
      const authlibPath = join(userData, 'authlib-injector.jar')
      if (fs.existsSync(authlibPath)) {
        fs.unlinkSync(authlibPath)
        console.log('[AI AutoFix] Deleted authlib-injector.jar (will re-download on next launch)')
      }
      break
    }

    case 'instance:create': {
      const { createInstance } = await import('./instance-manager')
      const config = getConfig()
      const inst = createInstance({
        name: (cmd.args?.name as string) || 'AI Instance',
        version: (cmd.args?.version as string) || '1.21',
        loader: (cmd.args?.loader as string) || 'vanilla',
        loaderVersion: cmd.args?.loaderVersion as string | undefined,
        memory: {
          min: config.defaultMemoryMin,
          max: (cmd.args?.memoryMax as number) || config.defaultMemoryMax
        },
        javaRuntimeMajor: (cmd.args?.javaRuntimeMajor as number) || 21,
        jvmArgs: []
      } as Parameters<typeof createInstance>[0])
      console.log('[AI AutoFix] Created instance:', inst.id)
      break
    }

    case 'library:delete': {
      const relPath = cmd.args?.relativePath as string
      if (!relPath) throw new Error('library:delete requires relativePath')
      const libPath = join(userData, 'libraries', relPath)
      if (fs.existsSync(libPath)) {
        fs.unlinkSync(libPath)
        console.log('[AI AutoFix] Deleted library:', libPath)
      }
      break
    }

    case 'cache:clear-version': {
      const versionId = cmd.args?.versionId as string
      if (!versionId) throw new Error('cache:clear-version requires versionId')
      const cachePath = join(userData, 'versions', `${versionId}.json`)
      if (fs.existsSync(cachePath)) {
        fs.unlinkSync(cachePath)
        console.log('[AI AutoFix] Cleared version cache:', versionId)
      }
      break
    }

    case 'natives:clear': {
      const instanceId = cmd.args?.instanceId as string
      if (!instanceId) throw new Error('natives:clear requires instanceId')
      const nativesPath = join(userData, 'instances-data', instanceId, 'natives')
      if (fs.existsSync(nativesPath)) {
        fs.rmSync(nativesPath, { recursive: true, force: true })
        console.log('[AI AutoFix] Cleared natives:', nativesPath)
      }
      break
    }

    case 'account:add-offline': {
      const username = cmd.args?.username as string
      if (!username) throw new Error('account:add-offline requires username')
      const { offlineAuth, validateOfflineUsername } = await import('./auth-manager')
      const validation = validateOfflineUsername(username)
      if (!validation.valid) throw new Error(validation.error || 'Invalid username')
      const { uuid } = offlineAuth(username)
      const config = getConfig()
      const newAccount = { id: uuid, type: 'offline' as const, username }
      const accounts = [...(config.accounts || []).filter(a => a.id !== uuid), newAccount]
      setConfig({ ...config, accounts, activeAccountId: config.activeAccountId || uuid })
      console.log('[AI AutoFix] Added offline account:', username)
      break
    }

    default:
      throw new Error(`Unknown command: ${cmd.cmd}`)
  }
}

// ─── Chat & Analysis ──────────────────────────────────────────────────────────

export async function chatCompletion(
  messages: ChatMessage[],
  model: string,
  apiKey: string
): Promise<string> {
  const hasSystemMessage = messages.some(m => m.role === 'system')
  const systemMsg: ChatMessage = {
    role: 'system',
    content: `${LAUNCHER_IDENTITY}

You are an expert AI assistant for MultiColor Launcher — a free Minecraft launcher supporting Java, Bedrock, Preview, and Education editions, made by icy and published by IEB Studio.

MultiColor Launcher features:
- Java Edition: Fabric, Forge, NeoForge, OptiFine, Quilt, Vanilla; automatic Java runtime management (Java 8/11/17/21/25)
- Bedrock/Preview/Education: winmm.dll bypass, version download, auto-install
- Authentication: Ely.by OAuth (free/cracked accounts), Microsoft OAuth, Offline mode; authlib-injector for ely.by skin system
- Mods: Modrinth integration, shader/resource pack management

${HIDDEN_COMMAND_DOCS}`,
    timestamp: Date.now()
  }
  const enhancedMessages = hasSystemMessage ? messages : [systemMsg, ...messages]

  const raw = await groqRequest('/chat/completions', apiKey, {
    model,
    messages: enhancedMessages.map(m => ({ role: m.role, content: m.content })),
    max_tokens: 4096,
    temperature: 0.7
  })
  const json = JSON.parse(raw) as {
    choices?: { message?: { content?: string } }[]
    error?: { message: string }
  }
  if (json.error) throw new Error(json.error.message)
  return json.choices?.[0]?.message?.content || ''
}

export async function analyzeCrashLog(
  crashLog: string,
  model: string,
  apiKey: string
): Promise<string> {
  const crashSystemPrompt = `${LAUNCHER_IDENTITY}

You are an expert crash analyst for MultiColor Launcher — a free Minecraft launcher made by icy, published by IEB Studio. It supports Java, Bedrock, Preview, and Education editions.

## MultiColor Launcher Knowledge
- Java Edition: Fabric, Forge, NeoForge, OptiFine, Quilt, Vanilla loaders
- Authentication: Ely.by (cracked/free accounts), Microsoft OAuth, Offline mode
- authlib-injector: required for ely.by skins, downloaded to AppData/Roaming/multicolor-launcher/authlib-injector.jar
- Java runtimes: auto-downloaded to AppData/Roaming/multicolor-launcher/java-runtimes/{major}/
- Libraries: cached at AppData/Roaming/multicolor-launcher/libraries/
- Common errors:
  • ClassNotFoundException → loader JAR not downloaded or corrupt (HTML 404 saved as JAR)
  • UnsatisfiedLinkError: no zip → Java 8 zip.dll missing (download Java 8 JDK, not JRE)
  • authlib-injector JAR manifest missing → delete corrupt authlib jar and relaunch
  • Error occurred during initialization of VM → wrong Java version or out of memory

## Instructions
1. Identify root cause clearly (1-2 sentences)
2. Give numbered fix steps
3. If auto-fixable, include autofix_commands JSON block at the END

${HIDDEN_COMMAND_DOCS}`

  const messages: ChatMessage[] = [
    { role: 'system', content: crashSystemPrompt, timestamp: Date.now() },
    {
      role: 'user',
      content: `Minecraft crashed in MultiColor Launcher. Crash log:\n\n\`\`\`\n${crashLog.slice(-4000)}\n\`\`\`\n\nAnalyze and fix.`,
      timestamp: Date.now()
    }
  ]
  return chatCompletion(messages, model, apiKey)
}

export async function listModels(apiKey: string): Promise<GroqModel[]> {
  const raw = await groqRequest('/models', apiKey)
  const json = JSON.parse(raw) as { data?: GroqModel[]; error?: { message: string } }
  if (json.error) throw new Error(json.error.message)
  return (json.data || []).filter(m => !m.id.includes('whisper') && !m.id.includes('safetensors'))
}
