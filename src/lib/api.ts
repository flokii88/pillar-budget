export class ApiError extends Error {
  public readonly status: number
  public readonly data?: unknown

  constructor(status: number, message: string, data?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

const DEFAULT_TIMEOUT_MS = 10_000

let unauthorizedHandler: (() => void) | null = null

export function setUnauthorizedHandler(handler: () => void): void {
  unauthorizedHandler = handler
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number; skipAuthClear?: boolean } = {},
): Promise<T> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, skipAuthClear = false, ...init } = options
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const headers: Record<string, string> = {
      ...(init.headers as Record<string, string> | undefined),
    }
    if (init.body !== undefined && !(init.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json'
    }

    const res = await fetch(path, {
      ...init,
      credentials: 'include',
      headers,
      signal: controller.signal,
    })

    if (res.status === 401 && !skipAuthClear) {
      unauthorizedHandler?.()
    }

    if (!res.ok) {
      let message = `HTTP ${res.status}`
      let data: unknown
      try {
        data = await res.json()
        if (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string') {
          message = (data as { error: string }).error
        } else if (data && typeof data === 'object' && 'message' in data && typeof (data as { message: unknown }).message === 'string') {
          message = (data as { message: string }).message
        }
      } catch {
        // non-JSON response
      }
      throw new ApiError(res.status, message, data)
    }

    if (res.status === 204) {
      return undefined as T
    }

    return (await res.json()) as T
  } catch (err) {
    if (err instanceof ApiError) {
      throw err
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(0, 'Délai d’attente dépassé (timeout)')
    }
    throw new ApiError(0, err instanceof Error ? err.message : 'Network error')
  } finally {
    clearTimeout(timer)
  }
}

export async function downloadDatabaseBackup(): Promise<void> {
  const res = await fetch('/api/backup/download', {
    method: 'GET',
    credentials: 'include',
  })
  if (!res.ok) {
    throw new ApiError(res.status, `Échec du téléchargement de la sauvegarde (HTTP ${res.status})`)
  }
  const blob = await res.blob()
  const today = new Date().toISOString().slice(0, 10)
  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = `pillar-budget-${today}.db`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export interface PocketBaseMigrationCounts {
  users: number
  categories: number
  budgetTypes: number
  categorizationRules: number
  budgetRules: number
  fixedExpenses: number
  bankConnections: number
  bankAccounts: number
  transactions: number
}

export async function uploadPocketBaseMigration(
  file: File,
): Promise<{ ok: boolean; counts: PocketBaseMigrationCounts }> {
  const form = new FormData()
  form.append('file', file)
  return apiRequest<{ ok: boolean; counts: PocketBaseMigrationCounts }>(
    '/api/migrate/pocketbase',
    {
      method: 'POST',
      body: form,
      timeoutMs: 120_000,
      skipAuthClear: true,
    },
  )
}
