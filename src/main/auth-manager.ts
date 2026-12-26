import { app, BrowserWindow, shell } from 'electron'
import { createServer } from 'http'
import { createHash, randomBytes } from 'crypto'
import { URL } from 'url'
import axios from 'axios'
import type { ElyByProfile } from '../../shared/types'

export interface MicrosoftProfile {
  id: string
  name: string
  accessToken: string
  clientToken: string
  refreshToken: string
}

const ELY_BY_CLIENT_ID = 'multicolor-launcher2'
const ELY_BY_CLIENT_SECRET = 'YvyGC6HeIV7kVoIWilkzE2i4VAbunlN5p8EmV4jj0yk0uFxfwyFeLR1lYpPWiedH'
const ELY_BY_AUTH_URL = 'https://account.ely.by/oauth2/v1/authorize'
const ELY_BY_TOKEN_URL = 'https://account.ely.by/api/oauth2/v1/token'
const ELY_BY_API_URL = 'https://account.ely.by/api/account/v1/info'
const SCOPES = 'account_info minecraft_server_session'
const ELY_BY_REDIRECT_URI = 'http://localhost:8888/callback'

// ─── PKCE helpers ───────────────────────────────────────────────────────────

function generateCodeVerifier(): string {
  return randomBytes(32).toString('base64url')
}

function generateCodeChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url')
}

// ─── OAuth2 PKCE Desktop Flow ────────────────────────────────────────────────

export async function elybyOAuthLogin(): Promise<ElyByProfile> {
  return new Promise((resolve, reject) => {
    const port = 8888 // Match the callback URL
    const redirectUri = ELY_BY_REDIRECT_URI
    const state = randomBytes(8).toString('hex')

    // Start local HTTP server to catch callback
    const server = createServer(async (req, res) => {
      const reqUrl = new URL(req.url!, `http://localhost:${port}`)
      console.log('OAuth server received request:', reqUrl.pathname, reqUrl.search)

      // Handle both / and /callback paths
      if (reqUrl.pathname !== '/' && reqUrl.pathname !== '/callback') {
        res.writeHead(404).end('Not found')
        return
      }
      const code = reqUrl.searchParams.get('code')
      const returnedState = reqUrl.searchParams.get('state')
      const error = reqUrl.searchParams.get('error')

      console.log('OAuth parameters:', { code: !!code, returnedState, error })

      // Send response to browser immediately
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(`<!DOCTYPE html><html><head><meta charset="utf-8"/><title>MultiColor Launcher</title>
<style>body{font-family:sans-serif;background:#1a1a1a;color:#e0e0e0;display:flex;align-items:center;justify-content:center;height:100vh;margin:0}
.box{text-align:center;padding:40px;background:#2d2d2d;border-radius:12px;max-width:400px}</style></head>
<body><div class="box"><h2>${error ? 'Login Failed' : 'Login Successful!'}</h2>
<p>${error ? `Error: ${error}` : 'You can close this tab and return to MultiColor Launcher.'}</p></div></body></html>`)

      // Delay server close to ensure response is sent
      setTimeout(() => server.close(), 100)

      if (error || !code) {
        reject(new Error(error || 'No code returned'))
        return
      }
      if (returnedState !== state) {
        reject(new Error('State mismatch — possible CSRF attack'))
        return
      }

      try {
        // Exchange code for tokens using client_secret only (confidential app flow)
        // Note: Do NOT send code_verifier together with client_secret — Ely.by rejects both at once
        console.log('Exchanging Ely.by code for tokens...')
        const tokenRes = await axios.post(ELY_BY_TOKEN_URL, new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: ELY_BY_CLIENT_ID,
          client_secret: ELY_BY_CLIENT_SECRET,
          code,
          redirect_uri: redirectUri
        }), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 15000 })

        console.log('Ely.by token response status:', tokenRes.status)
        const { access_token, refresh_token } = tokenRes.data
        console.log('Ely.by access token received:', access_token ? 'YES' : 'NO')

        // Get user info (ely.by account info — has internal account ID)
        const infoRes = await axios.get(ELY_BY_API_URL, {
          headers: { Authorization: `Bearer ${access_token}` },
          timeout: 10000
        })
        const { id: accountId, username } = infoRes.data
        console.log('Ely.by user info:', username, 'account id:', accountId)

        // Fetch the MINECRAFT profile UUID — different from ely.by account ID.
        // The game & authlib-injector use the MC profile UUID for skin lookup.
        let minecraftUuid = String(accountId) // fallback to account ID
        try {
          const mcProfileRes = await axios.get(
            `https://account.ely.by/api/authlib-injector/api/users/profiles/minecraft/${encodeURIComponent(username)}`,
            { timeout: 10000 }
          )
          const rawId: string = mcProfileRes.data?.id || ''
          if (rawId && rawId.length >= 32) {
            // Format as UUID with hyphens: 8-4-4-4-12
            minecraftUuid = [
              rawId.substring(0, 8),
              rawId.substring(8, 12),
              rawId.substring(12, 16),
              rawId.substring(16, 20),
              rawId.substring(20)
            ].join('-')
            console.log('Ely.by Minecraft profile UUID:', minecraftUuid)
          }
        } catch (profileErr) {
          console.warn('Could not fetch Minecraft profile UUID from ely.by, using account ID as fallback:', profileErr)
        }

        const profile: ElyByProfile = {
          id: minecraftUuid,
          name: username,
          accessToken: access_token,
          clientToken: state, // reuse state as clientToken for offline compat
          refreshToken: refresh_token
        }
        resolve(profile)
      } catch (e: unknown) {
        const error = e as any
        console.error('Ely.by token exchange error:', error.response?.data || error.message)
        console.error('Ely.by error status:', error.response?.status)
        console.error('Ely.by error code:', error.code)
        
        if (error.response?.status === 400) {
          const errorData = error.response?.data
          console.error('Ely.by 400 error details:', errorData)
          if (errorData?.error === 'invalid_grant') {
            reject(new Error('Token exchange failed: The authorization code has expired or is invalid. Please try logging in again immediately (do not wait).'))
          } else {
            reject(new Error(`Token exchange failed: ${errorData?.error_description || errorData?.error || 'Invalid code or code expired'}. Please try logging in again.`))
          }
        } else if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
          reject(new Error('Token exchange failed: Connection timeout. Please check your internet connection and try again.'))
        } else if (error.response?.status === 401) {
          reject(new Error('Token exchange failed: Invalid client credentials. Please contact the launcher developer.'))
        } else {
          reject(new Error(`Token exchange failed: ${error.message || 'Unknown error'}`))
        }
      }
    })

    server.listen(port, '127.0.0.1', () => {
      // Use simple authorization code flow (no PKCE) for confidential app
      const authUrl = `${ELY_BY_AUTH_URL}?` + new URLSearchParams({
        client_id: ELY_BY_CLIENT_ID,
        response_type: 'code',
        redirect_uri: redirectUri,
        scope: SCOPES,
        state
      }).toString()

      console.log('Opening browser for Ely.by OAuth:', authUrl)

      // Open in default browser with error handling
      shell.openExternal(authUrl).catch(err => {
        console.error('Failed to open browser:', err)
        server.close()
        reject(new Error('Failed to open browser. Please manually open this URL: ' + authUrl))
      })
    })

    server.on('error', (err) => {
      console.error('OAuth server error:', err)
      reject(err)
    })

    // Timeout after 5 minutes
    setTimeout(() => {
      server.close()
      reject(new Error('Login timed out - waiting for browser response'))
    }, 5 * 60 * 1000)
  })
}


// ─── Microsoft OAuth2 Login (Device Code Flow via Azure Consumers) ──────────────

// Use Mojang-approved public client ID until MultiColor Launcher's own ID (a20ce77f-b3d4-4a86-8abe-6031e1329eb4) is approved by Mojang AppID Review.
const MS_CLIENT_ID = 'c36a9fb6-4f2a-41ff-90bd-ae7cc92031eb'
const MS_DEVICE_CODE_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode'
const MS_TOKEN_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token'
const MS_SCOPE = 'XboxLive.signin offline_access'
const MS_XBL_AUTH_URL = 'https://user.auth.xboxlive.com/user/authenticate'
const MS_XSTS_AUTH_URL = 'https://xsts.auth.xboxlive.com/xsts/authorize'
const MC_AUTH_URL = 'https://api.minecraftservices.com/authentication/login_with_xbox'
const MC_ENTITLEMENTS_URL = 'https://api.minecraftservices.com/entitlements/mcstore'
const MC_PROFILE_URL = 'https://api.minecraftservices.com/minecraft/profile'

export async function microsoftOAuthLogin(): Promise<MicrosoftProfile> {
  const { clipboard } = await import('electron')

  // Step 0: Request device code
  const dcRes = await axios.post(
    MS_DEVICE_CODE_URL,
    new URLSearchParams({ client_id: MS_CLIENT_ID, scope: MS_SCOPE }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
  )
  const { device_code, user_code, verification_uri, interval = 5, expires_in = 300 } = dcRes.data as {
    device_code: string; user_code: string; verification_uri: string; interval?: number; expires_in?: number
  }

  // Copy code to clipboard for convenience
  try { clipboard.writeText(user_code) } catch { /* ok */ }

  // Open a clean helper window showing the code + open verification_uri in browser
  const infoWin = new BrowserWindow({
    width: 460,
    height: 300,
    title: 'Microsoft Sign In - MultiColor Launcher',
    autoHideMenuBar: true,
    resizable: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true }
  })

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>Microsoft Sign In</title>
<style>body{font-family:Segoe UI,sans-serif;background:#18181b;color:#f4f4f5;display:flex;align-items:center;justify-content:center;height:100vh;margin:0}
.box{text-align:center;padding:28px;background:#27272a;border-radius:12px;border:1px solid #3f3f46;max-width:380px}
.code{font-size:28px;font-weight:700;letter-spacing:4px;background:#18181b;color:#38bdf8;padding:10px 18px;border-radius:8px;margin:14px 0;user-select:all}
.sub{font-size:12px;color:#a1a1aa;line-height:1.5}</style></head>
<body><div class="box">
  <h3 style="margin:0 0 8px">Microsoft Sign In</h3>
  <p class="sub">Enter this code in the browser window that just opened (copied to clipboard):</p>
  <div class="code">${user_code}</div>
  <p class="sub">Waiting for you to complete sign in...</p>
</div></body></html>`

  void infoWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  const verifyUrl = `${verification_uri}?otc=${encodeURIComponent(user_code)}`
  void shell.openExternal(verifyUrl)

  let cancelled = false
  infoWin.on('closed', () => { cancelled = true })

  try {
    const deadline = Date.now() + expires_in * 1000
    let msAccessToken = ''
    let msRefreshToken = ''

    while (Date.now() < deadline) {
      if (cancelled) throw new Error('Microsoft sign-in was cancelled')
      await new Promise(r => setTimeout(r, interval * 1000))
      if (cancelled) throw new Error('Microsoft sign-in was cancelled')

      try {
        const tokenRes = await axios.post(
          MS_TOKEN_URL,
          new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
            client_id: MS_CLIENT_ID,
            device_code
          }),
          { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
        )
        msAccessToken = tokenRes.data.access_token
        msRefreshToken = tokenRes.data.refresh_token || ''
        break
      } catch (pollErr: unknown) {
        const errData = (pollErr as { response?: { data?: { error?: string; error_description?: string } } }).response?.data
        if (errData?.error === 'authorization_pending' || errData?.error === 'slow_down') {
          continue
        }
        throw new Error(errData?.error_description || errData?.error || (pollErr as Error).message)
      }
    }

    if (!msAccessToken) throw new Error('Microsoft sign-in timed out')

    // Step 2: Authenticate with Xbox Live
    const xblRes = await axios.post(MS_XBL_AUTH_URL, {
      Properties: {
        AuthMethod: 'RPS',
        SiteName: 'user.auth.xboxlive.com',
        RpsTicket: `d=${msAccessToken}`
      },
      RelyingParty: 'http://auth.xboxlive.com',
      TokenType: 'JWT'
    }, { headers: { 'Content-Type': 'application/json', Accept: 'application/json' } })

    const xblToken = xblRes.data.Token

    // Step 3: Get XSTS token
    const xstsRes = await axios.post(MS_XSTS_AUTH_URL, {
      Properties: {
        SandboxId: 'RETAIL',
        UserTokens: [xblToken]
      },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT'
    }, { headers: { 'Content-Type': 'application/json', Accept: 'application/json' } })

    const xstsToken = xstsRes.data.Token
    const userHash = xstsRes.data.DisplayClaims.xui[0].uhs

    // Step 4: Authenticate with Minecraft
    const mcRes = await axios.post(MC_AUTH_URL, {
      identityToken: `XBL3.0 x=${userHash};${xstsToken}`
    }, { headers: { 'Content-Type': 'application/json', Accept: 'application/json' } })

    const mcAccessToken = mcRes.data.access_token

    // Step 4.5: Verify Minecraft ownership (premium account check)
    const entRes = await axios.get(MC_ENTITLEMENTS_URL, {
      headers: { Authorization: `Bearer ${mcAccessToken}` }
    })
    const items = (entRes.data?.items || []) as { name?: string }[]
    const ownsMc = items.some(i => i.name === 'game_minecraft' || i.name === 'product_minecraft')
    if (!ownsMc) {
      throw new Error('This Microsoft account does not own Minecraft (Premium required).')
    }

    // Step 5: Get Minecraft profile
    const profileRes = await axios.get(MC_PROFILE_URL, {
      headers: { Authorization: `Bearer ${mcAccessToken}` }
    })
    const { id, name } = profileRes.data
    if (!id || !name) {
      throw new Error('No Minecraft Java profile found on this Microsoft account.')
    }

    const formattedId = id.length === 32
      ? `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`
      : id

    return {
      id: formattedId,
      name,
      accessToken: mcAccessToken,
      clientToken: MS_CLIENT_ID,
      refreshToken: msRefreshToken
    }
  } finally {
    try { if (!infoWin.isDestroyed()) infoWin.close() } catch { /* ok */ }
  }
}

export async function microsoftRefresh(profile: MicrosoftProfile): Promise<MicrosoftProfile> {
  if (!profile.refreshToken) return profile
  const clientId = profile.clientToken || MS_CLIENT_ID

  const tokenRes = await axios.post(
    MS_TOKEN_URL,
    new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId,
      refresh_token: profile.refreshToken,
      scope: MS_SCOPE
    }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
  )

  const msAccessToken = tokenRes.data.access_token as string
  const msRefreshToken = (tokenRes.data.refresh_token as string) || profile.refreshToken

  const xblRes = await axios.post(MS_XBL_AUTH_URL, {
    Properties: {
      AuthMethod: 'RPS',
      SiteName: 'user.auth.xboxlive.com',
      RpsTicket: `d=${msAccessToken}`
    },
    RelyingParty: 'http://auth.xboxlive.com',
    TokenType: 'JWT'
  }, { headers: { 'Content-Type': 'application/json', Accept: 'application/json' } })

  const xblToken = xblRes.data.Token

  const xstsRes = await axios.post(MS_XSTS_AUTH_URL, {
    Properties: {
      SandboxId: 'RETAIL',
      UserTokens: [xblToken]
    },
    RelyingParty: 'rp://api.minecraftservices.com/',
    TokenType: 'JWT'
  }, { headers: { 'Content-Type': 'application/json', Accept: 'application/json' } })

  const xstsToken = xstsRes.data.Token
  const userHash = xstsRes.data.DisplayClaims.xui[0].uhs

  const mcRes = await axios.post(MC_AUTH_URL, {
    identityToken: `XBL3.0 x=${userHash};${xstsToken}`
  }, { headers: { 'Content-Type': 'application/json', Accept: 'application/json' } })

  const mcAccessToken = mcRes.data.access_token as string

  const profileRes = await axios.get(MC_PROFILE_URL, {
    headers: { Authorization: `Bearer ${mcAccessToken}` }
  })
  const { id, name } = profileRes.data
  const formattedId = id && id.length === 32
    ? `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`
    : (id || profile.id)

  return {
    id: formattedId,
    name: name || profile.name,
    accessToken: mcAccessToken,
    clientToken: clientId,
    refreshToken: msRefreshToken
  }
}

// ─── Legacy username/password (keep for compatibility) ────────────────────────

export async function elybyLogin(username: string, password: string): Promise<ElyByProfile> {
  try {
    const res = await axios.post('https://authserver.ely.by/auth/authenticate', {
      username, password,
      clientToken: randomBytes(16).toString('hex'),
      requestUser: true,
      agent: { name: 'Minecraft', version: 1 }
    })
    const { accessToken, clientToken, selectedProfile } = res.data
    return {
      id: selectedProfile.id,
      name: selectedProfile.name,
      accessToken, clientToken
    }
  } catch (e: unknown) {
    const msg = (e as { response?: { data?: { errorMessage?: string } } })?.response?.data?.errorMessage || (e as Error).message
    throw new Error(msg)
  }
}

export async function elybyRefresh(profile: ElyByProfile): Promise<ElyByProfile> {
  try {
    // Try OAuth refresh token first
    if (profile.refreshToken) {
      const res = await axios.post(ELY_BY_TOKEN_URL, new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: ELY_BY_CLIENT_ID,
        refresh_token: profile.refreshToken
      }), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
      return { ...profile, accessToken: res.data.access_token, refreshToken: res.data.refresh_token }
    }
    // Fallback to authlib refresh
    const res = await axios.post('https://authserver.ely.by/auth/refresh', {
      accessToken: profile.accessToken,
      clientToken: profile.clientToken
    })
    return { ...profile, accessToken: res.data.accessToken }
  } catch {
    throw new Error('Token refresh failed — please log in again')
  }
}

export async function elybyLogout(profile: ElyByProfile): Promise<void> {
  try {
    if (profile.refreshToken) {
      await axios.post(`${ELY_BY_TOKEN_URL}/revoke`, new URLSearchParams({
        client_id: ELY_BY_CLIENT_ID,
        token: profile.refreshToken
      }), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
    } else {
      await axios.post('https://authserver.ely.by/auth/invalidate', {
        accessToken: profile.accessToken,
        clientToken: profile.clientToken
      })
    }
  } catch { /* ignore */ }
}

// ─── Offline Account Validation ──────────────────────────────────────────────

export function validateOfflineUsername(username: string): { valid: boolean; error?: string } {
  if (!username || username.trim().length === 0) {
    return { valid: false, error: 'Username cannot be empty' }
  }

  const trimmed = username.trim()

  if (trimmed.length < 3) {
    return { valid: false, error: 'Username must be at least 3 characters' }
  }

  if (trimmed.length > 16) {
    return { valid: false, error: 'Username must be at most 16 characters' }
  }

  // Minecraft username rules: only alphanumeric and underscores
  if (!/^[a-zA-Z0-9_]+$/.test(trimmed)) {
    return { valid: false, error: 'Username can only contain letters, numbers, and underscores' }
  }

  // Cannot start or end with underscore
  if (trimmed.startsWith('_') || trimmed.endsWith('_')) {
    return { valid: false, error: 'Username cannot start or end with underscore' }
  }

  // Cannot have consecutive underscores
  if (trimmed.includes('__')) {
    return { valid: false, error: 'Username cannot have consecutive underscores' }
  }

  return { valid: true }
}

export function offlineAuth(username: string): { uuid: string; name: string } {
  const uuid = require('crypto').createHash('md5')
    .update(`OfflinePlayer:${username}`)
    .digest('hex')
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
  return { uuid, name: username }
}
