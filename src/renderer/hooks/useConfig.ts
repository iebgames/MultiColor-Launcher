import { useState, useEffect, useCallback } from 'react'
import type { AppConfig } from '../../shared/types'

export function useConfig() {
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    window.api.configGet().then(res => {
      if (res.success && res.data) setConfig(res.data)
      setLoading(false)
    })
  }, [])

  const updateConfig = useCallback(async (partial: Partial<AppConfig>) => {
    const res = await window.api.configSet(partial)
    if (res.success && res.data) setConfig(res.data)
    return res
  }, [])

  return { config, updateConfig, loading }
}
