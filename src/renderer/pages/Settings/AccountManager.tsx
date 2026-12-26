import { useState, useEffect } from 'react'
import type { Account } from '../../../../shared/types'

interface AccountState {
  accounts: Account[]
  activeAccountId: string | null
}

export default function AccountManager() {
  const [state, setState] = useState<AccountState>({ accounts: [], activeAccountId: null })
  const [loading, setLoading] = useState(true)
  const [oauthLoading, setOauthLoading] = useState(false)
  const [addType, setAddType] = useState<'elyby' | 'microsoft' | 'offline'>('elyby')
  const [offlineUsername, setOfflineUsername] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => { loadAccounts() }, [])

  async function loadAccounts() {
    setLoading(true)
    const res = await window.api.accountsList()
    if (res.success) setState(res.data as AccountState)
    setLoading(false)
  }

  function flash(msg: string, isError = false) {
    if (isError) { setError(msg); setTimeout(() => setError(''), 4000) }
    else { setSuccess(msg); setTimeout(() => setSuccess(''), 3000) }
  }

  async function addElybyOAuth() {
    setOauthLoading(true)
    setError('')
    const res = await window.api.accountsAddElybyOAuth()
    setOauthLoading(false)
    if (res.success) { flash(`Added: ${(res.data as Account).username}`); loadAccounts() }
    else flash(res.error || 'OAuth login failed', true)
  }

  async function addMicrosoftOAuth() {
    setOauthLoading(true)
    setError('')
    const res = await window.api.accountsAddMicrosoftOAuth()
    setOauthLoading(false)
    if (res.success) { flash(`Added Microsoft account: ${(res.data as Account).username}`); loadAccounts() }
    else flash(res.error || 'Microsoft login failed', true)
  }

  async function addOffline() {
    const name = offlineUsername.trim()
    if (!name) { flash('Enter a username', true); return }

    // Use validation function
    const validation = await window.api.authValidateOfflineUsername(name)
    if (validation.success && !validation.data.valid) {
      flash(validation.data.error || 'Invalid username', true)
      return
    }

    const res = await window.api.accountsAddOffline(name)
    if (res.success) { flash(`Added: ${name}`); setOfflineUsername(''); loadAccounts() }
    else flash(res.error || 'Failed', true)
  }

  async function removeAccount(id: string) {
    const res = await window.api.accountsRemove(id)
    if (res.success) { flash('Account removed'); loadAccounts() }
    else flash(res.error || 'Failed', true)
  }

  async function setActive(id: string) {
    const res = await window.api.accountsSetActive(id)
    if (res.success) { loadAccounts() }
    else flash(res.error || 'Failed', true)
  }

  const { accounts, activeAccountId } = state

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

      {/* Status messages */}
      {error && <div className="alert-error">{error}</div>}
      {success && <div className="alert-success">{success}</div>}

      {/* Account list */}
      <div>
        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 10, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
          Active Accounts
        </div>
        {loading ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 13, padding: 12 }}>Loading accounts...</div>
        ) : accounts.length === 0 ? (
          <div style={{ padding: '24px', background: 'var(--surface2)', borderRadius: 8, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, border: '1px dashed var(--border)' }}>
            No accounts added yet. Add an account below to play Java Edition.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {accounts.map(acc => {
              const isActive = acc.id === activeAccountId
              return (
                <div
                  key={acc.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                    padding: '12px 16px',
                    background: isActive ? 'var(--surface2)' : 'var(--surface)',
                    borderRadius: 8,
                    border: `1px solid ${isActive ? 'var(--accent)' : 'var(--border)'}`,
                    boxShadow: isActive ? '0 0 10px rgba(74,158,255,0.15)' : 'none',
                    cursor: 'pointer',
                    transition: 'all 0.18s ease'
                  }}
                  onClick={() => !isActive && setActive(acc.id)}
                >
                  {/* Skin Head Avatar box */}
                  <div style={{
                    width: 40, height: 40, borderRadius: 6,
                    background: 'var(--surface2)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 16, fontWeight: 700, color: '#fff', flexShrink: 0,
                    boxShadow: '0 2px 6px rgba(0,0,0,0.2)', overflow: 'hidden', border: '1px solid var(--border)'
                  }}>
                    <img
                      src={acc.type === 'microsoft' ? `https://minotar.net/helm/${acc.username}/36.png` : `https://ely.by/services/skins-system/helm/${acc.username}/36.png`}
                      alt={acc.username}
                      style={{ width: '100%', height: '100%', imageRendering: 'pixelated', objectFit: 'cover' }}
                      onError={(e) => {
                        const target = e.currentTarget
                        if (!target.dataset.fallback && acc.type !== 'microsoft') {
                          target.dataset.fallback = 'true'
                          target.src = `https://minotar.net/helm/${acc.username}/36.png`
                        } else {
                          target.style.display = 'none'
                        }
                      }}
                    />
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontWeight: 600, fontSize: 14, color: 'var(--text)' }}>{acc.username}</span>
                      {isActive && (
                        <span style={{
                          fontSize: 10, fontWeight: 700, padding: '2px 6px',
                          background: 'var(--accent)', color: '#fff', borderRadius: 4, textTransform: 'uppercase'
                        }}>
                          Active
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{
                        display: 'inline-block', width: 6, height: 6, borderRadius: '50%',
                        background: acc.type === 'elyby' ? '#3498db' : acc.type === 'microsoft' ? '#00a4ef' : '#95a5a6'
                      }} />
                      {acc.type === 'elyby' ? 'ely.by Account' : acc.type === 'microsoft' ? 'Microsoft Account' : 'Offline Account'}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 6 }}>
                    {!isActive && (
                      <button
                        className="btn btn-sm btn-secondary"
                        onClick={(e) => { e.stopPropagation(); setActive(acc.id) }}
                      >
                        Select
                      </button>
                    )}
                    <button
                      className="btn btn-sm btn-danger"
                      onClick={(e) => { e.stopPropagation(); removeAccount(acc.id) }}
                      title="Remove account"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Add account */}
      <div style={{ background: 'var(--surface2)', borderRadius: 8, padding: 18, border: '1px solid var(--border)' }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 12, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
          Add Account
        </div>

        {/* Account type tabs */}
        <div style={{ display: 'flex', gap: 0, marginBottom: 14, border: '1px solid var(--border)', borderRadius: 6, overflow: 'hidden', width: 'fit-content' }}>
          {(['elyby', 'microsoft', 'offline'] as const).map(t => (
            <button
              key={t}
              onClick={() => setAddType(t)}
              style={{
                padding: '7px 18px',
                background: addType === t ? 'var(--accent)' : 'transparent',
                color: addType === t ? '#fff' : 'var(--text-muted)',
                border: 'none',
                cursor: 'pointer',
                fontSize: 13,
                fontWeight: addType === t ? 600 : 400,
                transition: 'all 0.15s'
              }}
            >
              {t === 'elyby' ? 'ely.by OAuth' : t === 'microsoft' ? 'Microsoft' : 'Offline'}
            </button>
          ))}
        </div>

        {addType === 'elyby' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
              Clicking below will open your browser for secure Ely.by OAuth2 login.
            </div>
            <div>
              <button
                className="btn btn-primary"
                onClick={addElybyOAuth}
                disabled={oauthLoading}
                style={{ minWidth: 180, padding: '9px 16px', fontSize: 13 }}
              >
                {oauthLoading ? 'Waiting for browser...' : 'Log in with ely.by'}
              </button>
            </div>
          </div>
        ) : addType === 'microsoft' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
              Sign in with your official Microsoft / Xbox account (requires Minecraft). Play official Java, Bedrock, and Preview editions without crack.
            </div>
            <div>
              <button
                className="btn btn-primary"
                onClick={addMicrosoftOAuth}
                disabled={oauthLoading}
                style={{ minWidth: 180, padding: '9px 16px', fontSize: 13, background: '#0078d4' }}
              >
                {oauthLoading ? 'Waiting for browser...' : 'Log in with Microsoft'}
              </button>
            </div>
          </div>
        ) : addType === 'offline' && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              className="input"
              placeholder="Username (3-16 characters)"
              value={offlineUsername}
              onChange={e => setOfflineUsername(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && addOffline()}
              maxLength={16}
              style={{ flex: 1, maxWidth: 280 }}
            />
            <button className="btn btn-primary" onClick={addOffline}>
              Add Offline
            </button>
          </div>
        )}
      </div>

      {/* Note about Java requiring account */}
      {accounts.length === 0 && (
        <div style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '10px 14px', background: 'var(--bg-tertiary)', borderRadius: 6, borderLeft: '3px solid var(--accent)' }}>
          Java Edition requires an account to play. Add an ely.by or offline account above.
        </div>
      )}
    </div>
  )
}
