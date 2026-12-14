export const MATERIALS = [
  'plastic',
  'paper',
  'glass',
  'metal',
  'organic',
  'ewaste',
  'residual',
] as const

export type Material = (typeof MATERIALS)[number]

export const MATERIAL_LABELS: Record<Material, string> = {
  plastic: 'Plastic',
  paper: 'Paper & Cardboard',
  glass: 'Glass',
  metal: 'Metal',
  organic: 'Organic Waste',
  ewaste: 'E-waste',
  residual: 'Residual / Non-recyclable',
}

export const MATERIAL_ICONS: Record<Material, string> = {
  plastic: '♻️',
  paper: '📦',
  glass: '🍾',
  metal: '🥫',
  organic: '🌿',
  ewaste: '🔌',
  residual: '🗑️',
}

export type UserRole = 'household' | 'business' | 'collector' | 'recycler'
export type ScanStatus = 'pending' | 'verified' | 'expired' | 'rejected'
export type RewardStatus =
  | 'pending'
  | 'verified'
  | 'minted'
  | 'failed'
  | 'expired'
  | 'void'
  | 'revoked'

export interface User {
  id: string
  name: string
  email: string | null
  walletAddress: string | null
  walletVerified: boolean
  phoneNumber: string | null
  role: UserRole
  collectionPointId: string | null
  isDemo: boolean
  createdAt: string
}

export interface Scan {
  id: string
  userId: string
  material: Material
  claimedMaterial: Material | null
  imageHash: string | null
  classifierProbabilities: number[] | null
  materialLabel: string | null
  confidenceScore: number
  status: ScanStatus
  classifierProvider: string
  disposalGuidance: string
  imageUrl: string | null
  verificationCode: string
  scannedAt: string
  scanLocation: { lat: number; lng: number } | null
  expiresAt: string
  verifiedAt: string | null
  isDemo: boolean
}

export interface Reward {
  id: string
  scanId: string
  userId: string
  amount: string
  status: RewardStatus
  tokenTxHash: string | null
  chainId: number | null
  proofStatus: string
  idempotencyKey: string | null
  failureReason: string | null
  createdAt: string
  settledAt: string | null
  expiresAt: string
  isDemo: boolean
}

export interface CollectionPoint {
  id: string
  name: string
  address: string
  lat: number
  lng: number
  qrIdentifier: string
  acceptedMaterials: Material[]
  operatorUserId: string | null
  active: boolean
  isDemo: boolean
  distanceMeters?: number | null
}

export interface Balance {
  settled: string
  available: string
  paidOut: string
  pending: string
  lifetimeMinted: string
  counts: { pending: number; minted: number; expired: number }
}

export type MpesaPayoutStatus = 'initiated' | 'pending' | 'success' | 'failed'

export interface MpesaPayout {
  id: string
  phone: string
  amountKes: string
  tokenAmount: string
  status: MpesaPayoutStatus
  mode: 'simulate' | 'daraja'
  simulated: boolean
  environment: 'sandbox' | 'production'
  receipt: string | null
  resultCode: number | null
  resultDesc: string | null
  failureReason: string | null
  createdAt: string
  completedAt: string | null
  isDemo: boolean
}

export interface MpesaConfig {
  mode: 'simulate' | 'daraja'
  simulated: boolean
  environment: string
  currency: string
  rate: string
  minKes: string
  maxKes: string
  detail: string
  configured: boolean
}

export interface MpesaInfo extends MpesaConfig {
  payouts: MpesaPayout[]
}

export interface WalletTransaction {
  rewardId: string
  scanId: string
  material: Material
  amount: string
  tokenTxHash: string
  chainId: number | null
  settledAt: string | null
  explorerUrl: string | null
  isDemo: boolean
}

export interface PendingReward {
  rewardId: string
  scanId: string
  material: Material
  amount: string
  expiresAt: string
  verificationCode: string
  isDemo: boolean
}

export interface WalletSummary {
  userId: string
  walletAddress: string | null
  walletVerified: boolean
  balance: Balance
  transactions: WalletTransaction[]
  pending: PendingReward[]
  chain: { network: string; chainId: number; provider: string; simulated: boolean }
  onChain: { available: boolean; balance: string | null; detail: string }
  mpesa: MpesaInfo
}

export interface RecyclerMaterialVolume {
  material: Material
  items: number
  weightGrams: number
  itemsWithWeight: number
}

export interface RecyclerTrendPoint {
  date: string
  items: number
  weightGrams: number
}

export interface RecyclerSiteVolume {
  collectionPointId: string | null
  collectionPointName: string
  items: number
  weightGrams: number
  itemsWithWeight: number
}

export interface RecyclerDashboard {
  collectionPointId: string | null
  collectionPointName: string
  windowDays: number
  totalVerifiedItems: number
  rejectedItems: number
  totalWeightGrams: number
  weightDataCompleteness: number
  byMaterial: RecyclerMaterialVolume[]
  byCollectionPoint: RecyclerSiteVolume[]
  trend: RecyclerTrendPoint[]
  totalMintedRewards: string
  isDemoData: boolean
}

export interface RateMaterial {
  baseAmount: number
  basis: string
  perKgRate: number
  recyclableStream: boolean
}

export interface RatesResponse {
  rates: Record<Material, RateMaterial>
  pendingRewardTtlHours: number
  note: string
}

export interface RecentVerification {
  verificationId: string
  scanId: string
  outcome: 'accepted' | 'rejected'
  material: Material
  observedMaterial: Material | null
  weightGrams: number | null
  tokenTxHash: string | null
  rewardStatus: string
  createdAt: string
}

export interface PublicConfirmation {
  id: string
  material: Material
  observedMaterial: Material | null
  outcome: 'accepted' | 'rejected'
  weightGrams: number | null
  rewardAmount: string | null
  siteName: string
  createdAt: string
}

export interface VerificationPreview {
  scan: Scan
  reward: Reward | null
  canVerify: boolean
  expired: boolean
  canSettle: boolean
  blockedReason: string | null
}

export interface VerifyResponse {
  verification: {
    id: string
    outcome: 'accepted' | 'rejected'
    weightGrams: number | null
    observedMaterial: Material | null
    rejectionReason: string | null
    createdAt: string
  } | null
  scan: Scan
  reward: Reward
  minted: boolean
  chain: { txHash: string | null; chainId: number | null; network: string; simulated: boolean }
}

export interface CreateScanResponse {
  scan: Scan
  reward: Reward
  classification: {
    material: Material
    materialLabel: string
    materialBlurb: string
    confidence: number
    disposalGuidance: string
    modelAuthoritative: boolean
    classifierProvider: string
  }
  minted: boolean
  rewardWithheld: boolean
  reason?: 'low_confidence' | 'unrewardable_material'
  expiresAt: string
  needsWalletToSettle: boolean
}

export interface WalletChallenge {
  nonce: string
  address: string | null
  message: string
  expiresAt: string
}

export interface AuthResult {
  user: User
  token: string
  expiresAt: string | null
}
