import { useState } from 'react'

interface ProgressBarProps {
  progress: number   // 0-100
  label?: string
  tasks?: Array<{ label: string; percent: number; timestamp: string; status: 'active' | 'finished' }>
}

export default function ProgressBar({ progress, label, tasks = [] }: ProgressBarProps) {
  const [showAllTasks, setShowAllTasks] = useState(false)

  const formatTimestamp = (timestamp: string) => {
    try {
      const date = new Date(timestamp)
      return date.toLocaleString('de-DE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
    } catch {
      return timestamp
    }
  }

  const activeTasks = tasks.filter(t => t.status === 'active')
  const finishedTasks = tasks.filter(t => t.status === 'finished')
  const currentTask = activeTasks.length > 0 ? activeTasks[0] : null
  const additionalActiveCount = activeTasks.length - 1

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {label && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{label}</span>}
      <div style={{ height: 4, background: 'var(--surface2)', borderRadius: 2, overflow: 'hidden' }}>
        <div style={{
          height: '100%',
          width: `${Math.min(100, Math.max(0, progress))}%`,
          background: 'var(--accent)',
          borderRadius: 2,
          transition: 'width 0.2s ease'
        }} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          {currentTask ? `${currentTask.label}${additionalActiveCount > 0 ? ` (and ${additionalActiveCount} more task${additionalActiveCount > 1 ? 's' : ''})` : ''}` : Math.round(progress) + '%'}
        </span>
        {(activeTasks.length > 1 || finishedTasks.length > 0) && (
          <button
            onClick={() => setShowAllTasks(!showAllTasks)}
            style={{
              fontSize: 11,
              color: 'var(--accent)',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: 0
            }}
          >
            {showAllTasks ? 'Show less' : 'See more'}
          </button>
        )}
      </div>
      {showAllTasks && (activeTasks.length > 0 || finishedTasks.length > 0) && (
        <div style={{
          marginTop: 8,
          padding: 8,
          background: 'var(--surface2)',
          borderRadius: 6,
          maxHeight: 200,
          overflowY: 'auto'
        }}>
          {/* Active tasks at top */}
          {activeTasks.length > 0 && (
            <div style={{ marginBottom: 8 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--accent)', marginBottom: 4 }}>
                Active
              </div>
              {activeTasks.map((task, index) => (
                <div
                  key={`active-${index}`}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '4px 0',
                    borderBottom: '1px solid var(--border)'
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 12, color: 'var(--text)' }}>{task.label}</div>
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 8 }}>{Math.round(task.percent)}%</span>
                </div>
              ))}
            </div>
          )}
          {/* Finished tasks at bottom */}
          {finishedTasks.length > 0 && (
            <div>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 4 }}>
                Finished
              </div>
              {finishedTasks.map((task, index) => (
                <div
                  key={`finished-${index}`}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '4px 0',
                    borderBottom: index < finishedTasks.length - 1 ? '1px solid var(--border)' : 'none'
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{task.label}</div>
                    <div style={{ fontSize: 10, color: 'var(--text-secondary)' }}>{formatTimestamp(task.timestamp)}</div>
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 8 }}>{Math.round(task.percent)}%</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
