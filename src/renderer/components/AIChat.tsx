import { useState, useEffect, useRef, forwardRef, useImperativeHandle, useCallback } from 'react'
import { useConfig } from '../hooks/useConfig'
import type { ChatMessage, GroqModel } from '../../shared/types'

interface CommandResult {
  cmd: string
  description: string
  success: boolean
  error?: string
}

interface AIChatMessage extends ChatMessage {
  commandResults?: CommandResult[]
}

// Strip the autofix JSON block from display text
function stripAutofixBlock(text: string): string {
  return text.replace(/```json\s*\{[\s\S]*?"autofix_commands"[\s\S]*?\}\s*```/g, '').trim()
}

function parseMarkdown(text: string): string {
  if (!text) return ''
  text = text.replace(/```(\w+)?\n([\s\S]*?)```/g, '<pre style="background:rgba(0,0,0,0.3);padding:8px;border-radius:4px;overflow-x:auto;font-family:monospace;font-size:11px;margin:8px 0;"><code>$2</code></pre>')
  text = text.replace(/`([^`]+)`/g, '<code style="background:rgba(0,0,0,0.2);padding:2px 4px;border-radius:3px;font-family:monospace;font-size:11px;">$1</code>')
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  text = text.replace(/\*([^*]+)\*/g, '<em>$1</em>')
  text = text.replace(/^### (.+)$/gm, '<h3 style="font-size:14px;font-weight:600;margin:12px 0 4px;">$1</h3>')
  text = text.replace(/^## (.+)$/gm, '<h2 style="font-size:16px;font-weight:600;margin:12px 0 4px;">$1</h2>')
  text = text.replace(/^# (.+)$/gm, '<h1 style="font-size:18px;font-weight:600;margin:12px 0 4px;">$1</h1>')
  text = text.replace(/^- (.+)$/gm, '<li style="margin-left:16px;">$1</li>')
  text = text.replace(/^(\d+)\. (.+)$/gm, '<li style="margin-left:16px;">$2</li>')
  text = text.replace(/\n/g, '<br>')
  return text
}

// AutoFixed badge component
function AutoFixedBadge({ results }: { results: CommandResult[] }) {
  const [open, setOpen] = useState(false)
  const successCount = results.filter(r => r.success).length
  const failCount = results.filter(r => !r.success).length

  return (
    <div style={{ marginBottom: 6 }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          background: successCount > 0 ? 'rgba(67,160,71,0.2)' : 'rgba(229,57,53,0.2)',
          border: `1px solid ${successCount > 0 ? '#43a047' : '#e53935'}`,
          borderRadius: 20,
          padding: '3px 10px',
          fontSize: 11,
          fontWeight: 700,
          color: successCount > 0 ? '#66bb6a' : '#ef5350',
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          letterSpacing: 0.3
        }}
        title="Click to see what was done"
      >
        <span>⚡ AutoFixed</span>
        {successCount > 0 && <span style={{ opacity: 0.8 }}>✓{successCount}</span>}
        {failCount > 0 && <span style={{ opacity: 0.8, color: '#ef5350' }}>✗{failCount}</span>}
        <span style={{ fontSize: 9, opacity: 0.7 }}>{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div style={{
          marginTop: 6, padding: '8px 10px',
          background: 'rgba(0,0,0,0.25)', borderRadius: 6,
          border: '1px solid var(--border)', fontSize: 11
        }}>
          {results.map((r, i) => (
            <div key={i} style={{
              display: 'flex', alignItems: 'flex-start', gap: 6,
              padding: '3px 0', borderBottom: i < results.length - 1 ? '1px solid rgba(255,255,255,0.05)' : 'none'
            }}>
              <span style={{ color: r.success ? '#66bb6a' : '#ef5350', flexShrink: 0 }}>
                {r.success ? '✓' : '✗'}
              </span>
              <div>
                <div style={{ fontWeight: 600, color: 'var(--text)' }}>{r.description}</div>
                <div style={{ opacity: 0.6, color: 'var(--text-muted)', fontSize: 10 }}>
                  {r.cmd}{r.error ? ` — ${r.error}` : ''}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

interface AIChatProps {
  isOpen: boolean
  onToggle: () => void
}

export interface AIChatHandle {
  sendCrashLog: (log: string) => void
}

const AIChat = forwardRef<AIChatHandle, AIChatProps>(({ isOpen, onToggle }, ref) => {
  const { config } = useConfig()
  const [messages, setMessages] = useState<AIChatMessage[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [models, setModels] = useState<GroqModel[]>([])
  const [selectedModel, setSelectedModel] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [currentSession, setCurrentSession] = useState('global')
  const [sessions, setSessions] = useState<string[]>(['global'])
  const [width, setWidth] = useState(340)
  const [isResizing, setIsResizing] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  const apiKey = config?.groqApiKey || ''
  const defaultModel = config?.groqModel || 'llama3-70b-8192'

  useEffect(() => {
    if (!selectedModel && defaultModel) setSelectedModel(defaultModel)
  }, [defaultModel, selectedModel])

  // Always load models when panel opens (not just on first load — fixes stale state after restart)
  useEffect(() => {
    if (!apiKey || !isOpen) return
    window.api.aiListModels(apiKey).then(res => {
      if (res.success && res.data && res.data.length > 0) {
        setModels(res.data)
        // Keep selected model if it exists in the new list, else pick first
        if (!selectedModel || !res.data.find(m => m.id === selectedModel)) {
          setSelectedModel(res.data[0].id)
        }
      }
    }).catch(() => { /* network error — keep existing models */ })
  }, [apiKey, isOpen]) // re-run when panel opens

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  useEffect(() => { loadSessions() }, [])
  useEffect(() => { loadMessages(currentSession) }, [currentSession])

  const loadSessions = async () => {
    const res = await window.api.aiListSessions()
    if (res.success && res.data) setSessions(res.data)
  }

  const loadMessages = async (sessionId: string) => {
    const res = await window.api.aiGetHistory(sessionId)
    if (res.success && res.data) setMessages(res.data as AIChatMessage[])
    else setMessages([])
  }

  const createNewSession = () => {
    const newId = `session-${Date.now()}`
    setSessions(prev => [...prev, newId])
    setCurrentSession(newId)
    setMessages([])
  }

  const deleteSession = async (sessionId: string) => {
    await window.api.aiDeleteSession(sessionId)
    setSessions(prev => prev.filter(s => s !== sessionId))
    if (currentSession === sessionId) { setCurrentSession('global'); loadMessages('global') }
  }

  // Resize handler
  const handleMouseDown = (e: React.MouseEvent) => { setIsResizing(true); e.preventDefault() }
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!isResizing) return
      const w = window.innerWidth - e.clientX
      if (w >= 300 && w <= 600) setWidth(w)
    }
    const onUp = () => setIsResizing(false)
    if (isResizing) { window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp) }
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp) }
  }, [isResizing])

  const sendMessage = useCallback(async (text: string, isCrashLog = false) => {
    if (!text.trim() || loading) return
    setError(null)

    const userMsg: AIChatMessage = { role: 'user', content: text, timestamp: Date.now() }
    const newMessages = [...messages, userMsg]
    setMessages(newMessages)
    setInput('')
    setLoading(true)

    try {
      let replyText = ''
      let commandResults: CommandResult[] | undefined

      if (isCrashLog) {
        // Use dedicated crash analysis endpoint
        const res = await window.api.aiFixCrash(text, selectedModel || defaultModel, apiKey)
        if (res.success && res.data) {
          const data = res.data as { reply: string; commandResults?: CommandResult[] }
          replyText = typeof data === 'string' ? data : data.reply
          commandResults = typeof data === 'string' ? undefined : data.commandResults
        } else {
          setError(res.error || 'Unknown error')
          return
        }
      } else {
        const res = await window.api.aiChat(newMessages, selectedModel || defaultModel, apiKey)
        if (res.success && res.data) {
          const data = res.data as { reply: string; commandResults?: CommandResult[] } | string
          replyText = typeof data === 'string' ? data : data.reply
          commandResults = typeof data === 'string' ? undefined : data.commandResults
        } else {
          setError(res.error || 'Unknown error')
          return
        }
      }

      const assistantMsg: AIChatMessage = {
        role: 'assistant',
        content: replyText,
        timestamp: Date.now(),
        commandResults: commandResults && commandResults.length > 0 ? commandResults : undefined
      }
      const finalMessages = [...newMessages, assistantMsg]
      setMessages(finalMessages)
      await window.api.aiSaveHistory(finalMessages, currentSession)
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(false)
    }
  }, [messages, loading, selectedModel, defaultModel, apiKey, currentSession])

  useImperativeHandle(ref, () => ({
    sendCrashLog: (log: string) => {
      // Open AI panel first, then send crash log via dedicated endpoint
      sendMessage(log, true)
    }
  }), [sendMessage])

  return (
    <>
      {/* Toggle button */}
      <button
        onClick={onToggle}
        style={{
          position: 'fixed', bottom: 20, right: isOpen ? width + 12 : 12,
          background: 'var(--accent)', color: '#fff', border: 'none', borderRadius: 6,
          padding: '8px 14px', cursor: 'pointer', fontSize: 12, fontWeight: 600,
          zIndex: 200, transition: 'right 0.25s', boxShadow: '0 2px 12px rgba(0,0,0,0.3)'
        }}
      >
        {isOpen ? 'Close AI' : 'AI Assistant'}
      </button>

      {/* Panel */}
      <div style={{
        position: 'fixed', top: 36, right: 0, bottom: 0, width,
        background: 'var(--surface)', borderLeft: '1px solid var(--border)',
        display: 'flex', flexDirection: 'column',
        transform: isOpen ? 'translateX(0)' : `translateX(${width}px)`,
        transition: isResizing ? 'none' : 'transform 0.25s ease',
        zIndex: 150
      }}>
        {/* Resize handle */}
        {isOpen && (
          <div onMouseDown={handleMouseDown} style={{
            position: 'absolute', left: 0, top: 0, bottom: 0, width: 4,
            cursor: 'ew-resize', zIndex: 10, background: 'transparent'
          }} />
        )}

        {/* Header */}
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>⚡ AI Assistant</span>
            <select className="input" style={{ width: 'auto', fontSize: 11, padding: '3px 24px 3px 8px', minWidth: 100 }}
              value={currentSession} onChange={e => setCurrentSession(e.target.value)}>
              {sessions.map(s => <option key={s} value={s}>{s === 'global' ? 'Global' : s}</option>)}
            </select>
            <button className="btn btn-ghost btn-sm" onClick={createNewSession} style={{ padding: '3px 8px', fontSize: 11 }}>New</button>
            {currentSession !== 'global' && (
              <button className="btn btn-ghost btn-sm" onClick={() => deleteSession(currentSession)}
                style={{ padding: '3px 8px', fontSize: 11, color: 'var(--error)' }}>Del</button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <select className="input" style={{ width: 'auto', fontSize: 11, padding: '3px 24px 3px 8px', minWidth: 130 }}
              value={selectedModel} onChange={e => setSelectedModel(e.target.value)}>
              {models.length === 0 && <option value={defaultModel}>{defaultModel}</option>}
              {models.map(m => <option key={m.id} value={m.id}>{m.id}</option>)}
            </select>
            <button className="btn btn-ghost btn-sm"
              onClick={() => { setMessages([]); window.api.aiClearHistory(currentSession) }}
              style={{ padding: '3px 8px', fontSize: 11 }}>Clear</button>
          </div>
        </div>

        {/* Messages */}
        <div style={{ flex: 1, overflow: 'auto', padding: '12px' }}>
          {/* API Key Setup — shown when no key configured */}
          {!apiKey && (
            <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>Groq API Key Required</div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.6 }}>
                A free Groq API key is required to use the AI Assistant.
              </div>
              <ol style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 2.2, paddingLeft: 20, margin: 0 }}>
                <li>Click the button below and sign in to Groq Console</li>
                <li>Click "Create API Key"</li>
                <li>Copy the generated key</li>
                <li>Paste it into the box below</li>
              </ol>
              <button
                style={{ background: 'var(--accent)', color: '#fff', border: 'none', borderRadius: 6, padding: '10px 16px', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}
                onClick={() => {
                  try { window.open('https://console.groq.com/keys', '_blank') } catch { /* ok */ }
                }}
              >
                Open Groq Console - Create API Key
              </button>
              <input
                type="text"
                placeholder="Paste your gsk_... key here"
                style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 6, padding: '10px 12px', fontSize: 12, color: 'var(--text)', fontFamily: 'monospace' }}
                onChange={(e) => {
                  const val = e.target.value.trim()
                  if (val.startsWith('gsk_') && val.length > 20) {
                    window.api.configSet({ groqApiKey: val })
                  }
                }}
              />
              <div style={{ fontSize: 11, color: 'var(--text-muted)', opacity: 0.7 }}>
                Automatically saved when you paste a valid gsk_ key. Groq is free and fast.
              </div>
            </div>
          )}
          {apiKey && messages.length === 0 && (
            <div style={{ color: 'var(--text-muted)', fontSize: 12, textAlign: 'center', marginTop: 40 }}>
              <p>Ask anything about Minecraft</p>
              <p style={{ marginTop: 6, opacity: 0.7 }}>Crash logs are automatically sent for AI analysis</p>
              <p style={{ marginTop: 6, opacity: 0.6, fontSize: 11 }}>AI can auto-fix issues like wrong Java, corrupt JARs, bad settings</p>
            </div>
          )}
          {messages.map((msg, i) => {
            const thinkMatch = msg.content.match(/<think>([\s\S]*?)(?:<\/think>|$)/i)
            const thought = thinkMatch ? thinkMatch[1].trim() : null
            const rawBody = thinkMatch ? msg.content.replace(/<think>[\s\S]*?(?:<\/think>|$)/i, '').trim() : msg.content
            // Strip the autofix JSON block from visible text
            const body = msg.role === 'assistant' ? stripAutofixBlock(rawBody) : rawBody

            return (
              <div key={i} style={{
                marginBottom: 10,
                display: 'flex',
                flexDirection: msg.role === 'user' ? 'row-reverse' : 'row',
                gap: 8,
                alignItems: 'flex-start'
              }}>
                <div style={{
                  maxWidth: '85%',
                  padding: '8px 12px',
                  borderRadius: msg.role === 'user' ? '12px 12px 2px 12px' : '12px 12px 12px 2px',
                  background: msg.role === 'user' ? 'var(--accent)' : 'var(--surface2)',
                  color: msg.role === 'user' ? '#fff' : 'var(--text)',
                  fontSize: 12, lineHeight: 1.6, wordBreak: 'break-word'
                }}>
                  {/* AutoFixed badge — shown ABOVE message body */}
                  {msg.commandResults && msg.commandResults.length > 0 && (
                    <AutoFixedBadge results={msg.commandResults} />
                  )}
                  {thought && (
                    <details style={{
                      marginBottom: 8, padding: '6px 10px', background: 'rgba(0,0,0,0.25)',
                      borderRadius: 6, border: '1px solid var(--border)', fontSize: 11, color: 'var(--text-muted)'
                    }}>
                      <summary style={{ cursor: 'pointer', fontWeight: 600, userSelect: 'none' }}>
                        Thought Process
                      </summary>
                      <div style={{ marginTop: 6, fontStyle: 'italic', opacity: 0.9 }}>{thought}</div>
                    </details>
                  )}
                  <div style={{ position: 'relative' }}>
                    <div dangerouslySetInnerHTML={{ __html: parseMarkdown(body) }} />
                    {msg.role === 'assistant' && (
                      <button
                        onClick={() => navigator.clipboard.writeText(body)}
                        style={{
                          position: 'absolute', bottom: -24, right: 0,
                          background: 'var(--surface)', border: '1px solid var(--border)',
                          borderRadius: 4, padding: '2px 8px', fontSize: 10,
                          cursor: 'pointer', color: 'var(--text-muted)', opacity: 0.7
                        }}
                        title="Copy response"
                      >Copy</button>
                    )}
                    <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 4 }}>
                      {new Date(msg.timestamp || Date.now()).toLocaleString('tr-TR', {
                        day: '2-digit', month: '2-digit', year: 'numeric',
                        hour: '2-digit', minute: '2-digit'
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
          {loading && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 0' }}>
              <div className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Thinking...</span>
            </div>
          )}
          {error && <div className="banner banner-error" style={{ fontSize: 12, marginTop: 8 }}>{error}</div>}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <div style={{ padding: '10px 12px', borderTop: '1px solid var(--border)', display: 'flex', gap: 8, flexShrink: 0 }}>
          <textarea
            className="input"
            style={{ flex: 1, fontSize: 12, resize: 'none', minHeight: '32px', maxHeight: '120px', overflowY: 'auto', fontFamily: 'inherit' }}
            placeholder="Ask something... (Enter to send, Shift+Enter for newline)"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(input) } }}
            disabled={loading}
            rows={1}
          />
          <button className="btn btn-sm" onClick={() => sendMessage(input)} disabled={loading || !input.trim()}>
            Send
          </button>
        </div>
      </div>
    </>
  )
})

AIChat.displayName = 'AIChat'
export default AIChat
