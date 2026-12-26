import { useState, useEffect, useRef } from 'react'
import { HashRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { useConfig } from './hooks/useConfig'
import { useTheme } from './hooks/useTheme'
import TitleBar from './components/TitleBar'
import Sidebar from './components/Sidebar'
import AIChat from './components/AIChat'
import ProgressBar from './components/ProgressBar'
import SetupWizard from './pages/Setup/SetupWizard'
import JavaSection from './pages/Java/JavaSection'
import BedrockSection from './pages/Bedrock/BedrockSection'
import PreviewSection from './pages/Preview/PreviewSection'
import EducationSection from './pages/Education/EducationSection'
import ModBrowser from './pages/Mods/ModBrowser'
import ModpackBrowser from './pages/Mods/ModpackBrowser'
import Settings from './pages/Settings/Settings'
import type { AppConfig } from '../shared/types'



// Inline CSS module via style tag approach — use plain style object
const appStyles: Record<string, React.CSSProperties> = {
  root: { display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' },
  body: { display: 'flex', flex: 1, overflow: 'hidden', position: 'relative' },
  main: { flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', background: 'var(--bg)' },
  content: { flex: 1, overflow: 'auto', position: 'relative' }
}

function MainLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const [aiOpen, setAiOpen] = useState(false)
  const [progress, setProgress] = useState<{ label: string; percent: number } | null>(null)
  const [tasks, setTasks] = useState<Array<{ label: string; percent: number; timestamp: string; status: 'active' | 'finished' }>>([])
  const [toasts, setToasts] = useState<Array<{ id: number; type: 'error' | 'success' | 'info'; message: string }>>([])
  const aiChatRef = useRef<{ sendCrashLog: (log: string) => void } | null>(null)
  const toastIdRef = useRef(0)

  const currentSection = location.pathname.split('/')[1] || 'java'

  const addToast = (type: 'error' | 'success' | 'info', message: string) => {
    const id = ++toastIdRef.current
    setToasts(prev => [...prev, { id, type, message }])
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 5000)
  }

  useEffect(() => {
    const offCrash = window.api.onLaunchCrash((data) => {
      setAiOpen(true)
      setTimeout(() => aiChatRef.current?.sendCrashLog(data.log), 200)
    })
    const offProgress = window.api.onDownloadProgress((data) => {
      setProgress(data)
      const timestamp = new Date().toISOString()
      setTasks(prev => {
        const status = data.percent >= 100 ? 'finished' : 'active'
        // Auto-complete any OTHER active tasks when a new different task starts
        const updated = prev.map(t =>
          t.status === 'active' && t.label !== data.label
            ? { ...t, percent: 100, status: 'finished' as const }
            : t
        )
        // Update existing or add new
        const idx = updated.findIndex(t => t.label === data.label)
        if (idx >= 0) {
          return updated.map((t, i) => i === idx ? { ...t, percent: data.percent, status, timestamp } : t)
        }
        return [...updated, { label: data.label, percent: data.percent, timestamp, status }]
      })
      if (data.percent >= 100) {
        // Clean up finished tasks after a delay
        const label = data.label
        setTimeout(() => {
          setTasks(prev => prev.filter(t => !(t.label === label && t.status === 'finished')))
        }, 4000)
        setTimeout(() => setProgress(null), 2000)
      }
    })
    // Global toast listener (bedrock errors, etc.)
    const offToast = window.api.onToast?.((data: { type: 'error' | 'success' | 'info'; message: string }) => {
      addToast(data.type, data.message)
    })
    return () => { offCrash(); offProgress(); offToast?.() }
  }, [])

  const TOAST_COLORS = { error: '#e53935', success: '#43a047', info: '#1976d2' }

  return (
    <div style={appStyles.body}>
      <Sidebar currentSection={currentSection} onNavigate={(s) => navigate(`/${s}`)} />
      <div style={appStyles.main}>
        {progress && (
          <div style={{ padding: '6px 16px', background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
            <ProgressBar progress={progress.percent} label={progress.label} tasks={tasks} />
          </div>
        )}
        <div style={appStyles.content}>
          <Routes>
            <Route path="/" element={<Navigate to="/java" replace />} />
            <Route path="/java" element={<JavaSection />} />
            <Route path="/bedrock" element={<BedrockSection />} />
            <Route path="/preview" element={<PreviewSection />} />
            <Route path="/education" element={<EducationSection />} />
            <Route path="/mods/:instanceId" element={<ModBrowser />} />
            <Route path="/modpacks" element={<ModpackBrowser />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </div>
      </div>
      <AIChat
        ref={aiChatRef}
        isOpen={aiOpen}
        onToggle={() => setAiOpen(o => !o)}
      />
      {/* Global toast notifications — top right */}
      {toasts.length > 0 && (
        <div style={{
          position: 'fixed', top: 48, right: 16, zIndex: 9999,
          display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 360
        }}>
          {toasts.map(t => (
            <div key={t.id} style={{
              background: TOAST_COLORS[t.type],
              color: '#fff', borderRadius: 8, padding: '10px 14px',
              fontSize: 13, fontWeight: 500, boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
              display: 'flex', alignItems: 'flex-start', gap: 8,
              animation: 'fadeIn 0.2s ease'
            }}>
              <span style={{ flex: 1 }}>{t.message}</span>
              <button
                onClick={() => setToasts(prev => prev.filter(x => x.id !== t.id))}
                style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', fontSize: 16, lineHeight: 1, padding: 0, flexShrink: 0 }}
              >×</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}


export default function App() {
  const { config, loading } = useConfig()
  const [localConfig, setLocalConfig] = useState<AppConfig | null>(null)

  useEffect(() => {
    if (config) setLocalConfig(config)
  }, [config])

  useTheme(localConfig?.theme || 'dark', localConfig?.customTheme)

  if (loading || !localConfig) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', background: '#1a1a1a' }}>
        <div className="spinner" style={{ width: 32, height: 32 }} />
      </div>
    )
  }

  return (
    <HashRouter>
      <div style={appStyles.root}>
        <TitleBar />
        {localConfig.firstRun ? (
          <SetupWizard onComplete={(cfg) => setLocalConfig(cfg)} />
        ) : (
          <MainLayout />
        )}
      </div>
    </HashRouter>
  )
}
