import { apiRequest, ApiError, setUnauthorizedHandler } from './api'

export interface AuthUser {
  id: string
  email: string
  name: string
  must_change_password?: boolean
  created?: string
  updated?: string
}

export type ServerAuthMode = 'has_users' | 'no_users' | 'legacy_unmigrated'

let currentUser: AuthUser | null = null
const authListeners = new Set<(user: AuthUser | null) => void>()

function setCurrentUser(user: AuthUser | null): void {
  currentUser = user
  authListeners.forEach((fn) => fn(currentUser))
}

setUnauthorizedHandler(() => {
  if (currentUser !== null) {
    setCurrentUser(null)
  }
})

export function parseRecoveryKey(input: string): { userId: string; secret: string } | null {
  const cleaned = input.trim().replace(/\s+/g, '')
  const match =
    /^BF-([a-z0-9]{15})-([A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4})$/i.exec(
      cleaned,
    )
  if (!match) return null
  return {
    userId: match[1].toLowerCase(),
    secret: match[2].toUpperCase(),
  }
}

export function isAuthenticated(): boolean {
  return currentUser !== null
}

export function getCurrentUser(): AuthUser | null {
  return currentUser
}

export function subscribeAuth(listener: (user: AuthUser | null) => void): () => void {
  authListeners.add(listener)
  listener(currentUser)
  return () => {
    authListeners.delete(listener)
  }
}

export async function refreshAuthSession(): Promise<AuthUser | null> {
  try {
    const data = await apiRequest<{ user: AuthUser }>('/api/auth/me', {
      method: 'GET',
      skipAuthClear: true,
    })
    setCurrentUser(data.user)
    return data.user
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      setCurrentUser(null)
      return null
    }
    return currentUser
  }
}

export async function checkServerAuthMode(): Promise<ServerAuthMode> {
  try {
    const data = await apiRequest<{ mode: 'has_users' | 'no_users'; userCount: number }>(
      '/api/auth/status',
      { method: 'GET', skipAuthClear: true },
    )
    return data.mode
  } catch {
    return 'has_users'
  }
}

export async function loginWithPassword(email: string, password: string): Promise<AuthUser> {
  const cleanEmail = email.trim().toLowerCase()
  const data = await apiRequest<{ user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: cleanEmail, password }),
    skipAuthClear: true,
  })
  setCurrentUser(data.user)
  return data.user
}

export async function registerHouseholdUser(params: {
  email: string
  password: string
  name?: string
  autoLogin?: boolean
  mustChangePassword?: boolean
}): Promise<{ user: AuthUser; recoveryKey: string }> {
  const cleanEmail = params.email.trim().toLowerCase()
  const cleanName = (params.name || '').trim()
  const shouldLogin = params.autoLogin ?? currentUser === null

  const data = await apiRequest<{ user: AuthUser; recoveryKey: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email: cleanEmail,
      password: params.password,
      name: cleanName,
      mustChangePassword: !!params.mustChangePassword,
      autoLogin: shouldLogin,
    }),
  })

  if (shouldLogin) {
    setCurrentUser(data.user)
  }

  return data
}

export async function completeFirstLoginPasswordChange(
  newPassword: string,
  oldTempPassword?: string,
): Promise<{ user: AuthUser; recoveryKey: string }> {
  const data = await apiRequest<{ user: AuthUser; recoveryKey?: string }>(
    '/api/auth/change-password',
    {
      method: 'POST',
      body: JSON.stringify({
        oldPassword: oldTempPassword,
        newPassword,
        completeFirstLogin: true,
      }),
    },
  )
  setCurrentUser(data.user)
  return {
    user: data.user,
    recoveryKey: data.recoveryKey ?? '',
  }
}

export async function resetPasswordWithRecoveryKey(
  rawRecoveryKey: string,
  newPassword: string,
): Promise<void> {
  if (!parseRecoveryKey(rawRecoveryKey)) {
    throw new Error('INVALID_RECOVERY_KEY_FORMAT')
  }
  await apiRequest('/api/auth/recover', {
    method: 'POST',
    body: JSON.stringify({
      recoveryKey: rawRecoveryKey,
      newPassword,
    }),
    skipAuthClear: true,
  })
}

export async function regenerateRecoveryKey(): Promise<string> {
  const data = await apiRequest<{ recoveryKey: string }>('/api/auth/regenerate-recovery-key', {
    method: 'POST',
    body: JSON.stringify({}),
  })
  return data.recoveryKey
}

export async function changeCurrentUserPassword(
  oldPassword: string,
  newPassword: string,
): Promise<void> {
  const data = await apiRequest<{ user: AuthUser }>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ oldPassword, newPassword }),
  })
  setCurrentUser(data.user)
}

export async function fetchHouseholdUsers(): Promise<AuthUser[]> {
  const data = await apiRequest<{ users: AuthUser[] }>('/api/auth/users', { method: 'GET' })
  return data.users
}

export function logoutUser(): void {
  setCurrentUser(null)
  void apiRequest('/api/auth/logout', {
    method: 'POST',
    body: JSON.stringify({}),
    skipAuthClear: true,
  }).catch(() => {
    // ignore network errors during logout
  })
}
