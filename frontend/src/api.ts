import type {
  AuthResult,
  Balance,
  CollectionPoint,
  CreateScanResponse,
  RecentVerification,
  RecyclerDashboard,
  Reward,
  Scan,
  User,
  VerificationPreview,
  VerifyResponse,
  WalletChallenge,
  WalletSummary,
  Material,
  MpesaConfig,
  MpesaPayout,
  PublicConfirmation,
  RatesResponse,
} from './types'

const BASE = import.meta.env.VITE_API_URL ?? ''
const TOKEN_KEY = 'ecosort.token'

export class ApiError extends Error {
  code: string
  status: number

  constructor(message: string, code: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  const token = getToken()
  if (token) headers.Authorization = `Token ${token}`

  let response: Response
  try {
    response = await fetch(`${BASE}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })
  } catch {
    throw new ApiError('Cannot reach the EcoSort API. Is the Django server running?', 'network', 0)
  }

  const text = await response.text()
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : {}

  if (!response.ok) {
    throw new ApiError(
      typeof data.error === 'string' ? data.error : `Request failed (${response.status})`,
      typeof data.code === 'string' ? data.code : 'error',
      response.status,
    )
  }
  return data as unknown as T
}

export const api = {
  rates(): Promise<RatesResponse> {
    return request('/api/v1/rates/')
  },

  recentConfirmations(limit = 8): Promise<{ confirmations: PublicConfirmation[] }> {
    return request(`/api/v1/public/recent-confirmations/?limit=${limit}`)
  },

  register(input: {
    email: string
    password: string
    name: string
    role: 'household' | 'business'
  }): Promise<AuthResult> {
    return request('/api/v1/auth/register/', { method: 'POST', body: input })
  },

  login(input: { email: string; password: string }): Promise<AuthResult> {
    return request('/api/v1/auth/login/', { method: 'POST', body: input })
  },

  me(): Promise<{ user: User }> {
    return request('/api/v1/auth/me/')
  },

  logout(): Promise<{ revoked: boolean }> {
    return request('/api/v1/auth/logout/', { method: 'POST' })
  },

  logoutAll(): Promise<{ revoked: number }> {
    return request('/api/v1/auth/logout-all/', { method: 'POST' })
  },

  createScan(input: {
    imageBase64: string
    mimeType: string
    hint?: string
    onDevice?: {
      material: Material
      confidence: number
      imageHash: string
      provider: string
      probabilities: number[] | null
    }
  }): Promise<CreateScanResponse> {
    return request('/api/v1/scans/', { method: 'POST', body: input })
  },

  listScans(limit = 50): Promise<{ scans: Scan[] }> {
    return request(`/api/v1/scans/?limit=${limit}`)
  },

  getScan(id: string): Promise<{ scan: Scan; reward: Reward }> {
    return request(`/api/v1/scans/${id}/`)
  },

  balance(): Promise<{ balance: Balance }> {
    return request('/api/v1/balance/')
  },

  wallet(): Promise<WalletSummary> {
    return request('/api/v1/wallet/')
  },

  collectionPoints(from?: { lat: number; lng: number } | null): Promise<{ collectionPoints: CollectionPoint[] }> {
    const query = from ? `?lat=${from.lat}&lng=${from.lng}` : ''
    return request(`/api/v1/collection-points/${query}`)
  },

  previewVerification(code: string): Promise<VerificationPreview> {
    return request(`/api/v1/verifications/preview/?code=${encodeURIComponent(code)}`)
  },

  verify(input: {
    collectionPointQr: string
    verificationCode: string
    weightGrams?: number | null
    photoBase64?: string | null
    photoMimeType?: string | null
    observedMaterial?: Material | null
    outcome?: 'accepted' | 'rejected'
    rejectionReason?: string | null
  }): Promise<VerifyResponse> {
    return request('/api/v1/verifications/', { method: 'POST', body: input })
  },

  dashboard(windowDays = 30, collectionPointId?: string | null): Promise<RecyclerDashboard> {
    const params = new URLSearchParams({ windowDays: String(windowDays) })
    if (collectionPointId) params.set('collectionPointId', collectionPointId)
    return request(`/api/v1/recycler/dashboard/?${params.toString()}`)
  },

  recentVerifications(limit = 25): Promise<{ verifications: RecentVerification[] }> {
    return request(`/api/v1/recycler/verifications/?limit=${limit}`)
  },

  mpesaCashout(input: {
    phone: string
    amountKes: number
    idempotencyKey?: string
  }): Promise<{ payout: MpesaPayout; balance: Balance; mpesa: MpesaConfig }> {
    return request('/api/v1/mpesa/cashout/', { method: 'POST', body: input })
  },

  mpesaPayouts(limit = 20): Promise<{ payouts: MpesaPayout[] }> {
    return request(`/api/v1/mpesa/payouts/?limit=${limit}`)
  },

  walletChallenge(): Promise<WalletChallenge> {
    return request('/api/v1/wallet/challenge/', { method: 'POST' })
  },

  walletProof(input: { address: string; signature: string; nonce: string }): Promise<{ user: User }> {
    return request('/api/v1/wallet/proof/', { method: 'POST', body: input })
  },
}
