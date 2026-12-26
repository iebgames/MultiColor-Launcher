import { app } from 'electron'
import { join } from 'path'
import fs from 'fs'
import { v4 as uuidv4 } from 'uuid'
import type { JavaInstance } from '../../shared/types'

function getInstancesDir(): string {
  return join(app.getPath('userData'), 'instances')
}

function getInstanceJsonPath(id: string): string {
  return join(getInstancesDir(), `${id}.json`)
}

export function listInstances(): JavaInstance[] {
  const dir = getInstancesDir()
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir)
    .filter(f => f.endsWith('.json'))
    .map(f => {
      try { return JSON.parse(fs.readFileSync(join(dir, f), 'utf8')) as JavaInstance }
      catch { return null }
    })
    .filter(Boolean) as JavaInstance[]
}

export function createInstance(data: Omit<JavaInstance, 'id' | 'createdAt'>): JavaInstance {
  const id = uuidv4()
  const gamePath = join(app.getPath('userData'), 'instances-data', id)
  fs.mkdirSync(gamePath, { recursive: true })
  fs.mkdirSync(join(gamePath, 'mods'), { recursive: true })
  fs.mkdirSync(join(gamePath, 'shaderpacks'), { recursive: true })
  fs.mkdirSync(join(gamePath, 'resourcepacks'), { recursive: true })
  fs.mkdirSync(join(gamePath, 'saves'), { recursive: true })

  const instance: JavaInstance = {
    ...data,
    id,
    gamePath,
    createdAt: Date.now(),
    mods: [],
    shaders: [],
    texturePacks: [],
    datapacks: []
  }
  fs.mkdirSync(getInstancesDir(), { recursive: true })
  fs.writeFileSync(getInstanceJsonPath(id), JSON.stringify(instance, null, 2))
  return instance
}

export function deleteInstance(id: string): void {
  const instance = getInstance(id)
  if (instance) {
    try { fs.rmSync(instance.gamePath, { recursive: true, force: true }) } catch { /* ok */ }
  }
  const jsonPath = getInstanceJsonPath(id)
  if (fs.existsSync(jsonPath)) fs.unlinkSync(jsonPath)
}

export function updateInstance(id: string, partial: Partial<JavaInstance>): JavaInstance {
  const current = getInstance(id)
  if (!current) throw new Error(`Instance ${id} not found`)
  const updated = { ...current, ...partial, id }
  fs.writeFileSync(getInstanceJsonPath(id), JSON.stringify(updated, null, 2))
  return updated
}

export function getInstance(id: string): JavaInstance | null {
  const path = getInstanceJsonPath(id)
  if (!fs.existsSync(path)) return null
  try { return JSON.parse(fs.readFileSync(path, 'utf8')) as JavaInstance }
  catch { return null }
}

export function listMods(instanceId: string): string[] {
  const instance = getInstance(instanceId)
  if (!instance) return []
  const dir = join(instance.gamePath, 'mods')
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir).filter(f => f.endsWith('.jar') || f.endsWith('.zip'))
}

export function listShaders(instanceId: string): string[] {
  const instance = getInstance(instanceId)
  if (!instance) return []
  const dir = join(instance.gamePath, 'shaderpacks')
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir)
}

export function listTexturePacks(instanceId: string): string[] {
  const instance = getInstance(instanceId)
  if (!instance) return []
  const dir = join(instance.gamePath, 'resourcepacks')
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir)
}

export function listDatapacks(instanceId: string): string[] {
  const instance = getInstance(instanceId)
  if (!instance) return []
  const dir = join(instance.gamePath, 'saves')
  if (!fs.existsSync(dir)) return []
  // Aggregate datapacks from all saves
  const packs: string[] = []
  for (const save of fs.readdirSync(dir)) {
    const dp = join(dir, save, 'datapacks')
    if (fs.existsSync(dp)) packs.push(...fs.readdirSync(dp).map(f => `${save}/${f}`))
  }
  return packs
}

export function getLoaderDir(instanceId: string, type: string): string {
  const instance = getInstance(instanceId)
  if (!instance) throw new Error('Instance not found')
  const dirs: Record<string, string> = {
    mod: join(instance.gamePath, 'mods'),
    shader: join(instance.gamePath, 'shaderpacks'),
    resourcepack: join(instance.gamePath, 'resourcepacks'),
    datapack: join(instance.gamePath, 'datapacks') // Changed from saves/world/datapacks to just datapacks for better management
  }
  const dir = dirs[type] || dirs.mod
  fs.mkdirSync(dir, { recursive: true })
  return dir
}
