import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import { Copy, ExternalLink, QrCode, Wallet as WalletIcon } from 'lucide-react'
import { api, ApiError } from '../api'
import { formatEst, relativeTime, shortHash } from '../format'
import type { PendingReward, WalletSummary } from '../types'
import { MATERIAL_ICONS, MATERIAL_LABELS } from '../types'
import {
  Button,
  Card,
  Caveat,
  DemoTag,
  EmptyState,
  ErrorNote,
  Modal,
  Provenance,
  SectionHeader,
  Skeleton,
  StatusChip,
  useToast,
} from '../ui'

export default function WalletPage() {
  const toast = useToast()
  const [wallet, setWallet] = useState<WalletSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [qr, setQr] = useState<PendingReward | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      setWallet(await api.wallet())
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Wallet unavailable.')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (error) return <ErrorNote message={error} onRetry={() => void load()} />
  if (!wallet) {
    return (
      <div className="stack-sm">
        <Skeleton width="32%" height={30} />
        <div className="skeleton-card" style={{ padding: 26 }}>
          <Skeleton width={96} height={11} />
          <Skeleton width={180} height={46} className="mt-sm" />
          <Skeleton width="70%" height={12} className="mt-md" />
        </div>
        <div className="skeleton-card">
          <Skeleton width="38%" height={14} />
          <Skeleton width="58%" height={11} className="mt-sm" />
        </div>
        <div className="skeleton-card">
          <Skeleton width="46%" height={14} />
          <Skeleton width="72%" height={11} className="mt-sm" />
        </div>
      </div>
    )
  }

  const { balance, transactions, pending, chain, onChain, walletAddress } = wallet

  async function copyAddress() {
    if (!walletAddress) return
    await navigator.clipboard.writeText(walletAddress)
    setCopied(true)
    toast.push('Wallet address copied to the clipboard.')
    window.setTimeout(() => setCopied(false), 1800)
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Wallet</h1>
          <p className="page-subtitle">EcoTokens, and what is still locked</p>
        </div>
      </div>

      <Card tone="brand" className="balance-card">
        <div className="row-between">
          <span className="balance-label">Issued</span>
          <WalletIcon size={16} color="var(--green-300)" />
        </div>
        <div className="balance-value">
          <span className="number">{formatEst(balance.settled)}</span>
          <span className="unit">EST</span>
        </div>
        <p className="balance-sub">
          {balance.counts.minted} confirmed item{balance.counts.minted === 1 ? '' : 's'}, each
          traceable to a transaction.
        </p>
        {chain.simulated ? (
          <div className="mt-md">
            <Caveat tone="simulated">
              The blockchain is simulated. No network is contacted, so nothing here is on a real
              chain.
            </Caveat>
          </div>
        ) : null}
      </Card>

      <Card className="mt-md">
        <div className="row-between">
          <strong>On-chain balance</strong>
          <strong style={{ color: onChain.available ? 'var(--green-700)' : 'var(--slate-500)' }}>
            {onChain.available ? `${formatEst(onChain.balance ?? '0')} EST` : 'Unavailable'}
          </strong>
        </div>
        <p className="tiny muted mt-sm">
          {onChain.available
            ? `Read from ${chain.network} (chain ${chain.chainId}).`
            : onChain.detail}
        </p>
      </Card>

      {pending.length > 0 ? (
        <>
          <SectionHeader title="Locked" />
          <p className="small muted mb-md" style={{ marginTop: -4 }}>
            Not spendable. Each unlocks when a collector confirms the item.
          </p>
          <div className="stack-sm">
            {pending.map((item) => (
              <Card key={item.rewardId}>
                <div className="row">
                  <span className="material-badge">
                    {MATERIAL_ICONS[item.material] ?? '♻️'}
                  </span>
                  <div className="grow">
                    <div className="row" style={{ gap: 6 }}>
                      <strong>{MATERIAL_LABELS[item.material] ?? item.material}</strong>
                      {item.isDemo ? <DemoTag /> : null}
                    </div>
                    <p className="tiny muted">
                      {formatEst(item.amount)} EST · expires {relativeTime(item.expiresAt)}
                    </p>
                  </div>
                  <StatusChip status="pending" />
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<QrCode size={14} />}
                  className="mt-md"
                  onClick={() => setQr(item)}
                >
                  Show code
                </Button>
              </Card>
            ))}
          </div>
        </>
      ) : null}

      {balance.counts.expired > 0 ? (
        <Card tone="pending" className="mt-md">
          <p className="small">
            {balance.counts.expired} reward{balance.counts.expired === 1 ? '' : 's'} expired
            unclaimed. Scan those items again to start a fresh claim.
          </p>
        </Card>
      ) : null}

      <SectionHeader title="Wallet address" />
      <Card>
        <div className="address-box">
          <span className="mono">{walletAddress ?? 'No wallet linked'}</span>
          {walletAddress ? (
            <Button variant="ghost" size="sm" icon={<Copy size={14} />} onClick={() => void copyAddress()}>
              {copied ? 'Copied' : 'Copy'}
            </Button>
          ) : (
            <Link to="/wallet/link">
              <Button variant="ghost" size="sm">
                Link
              </Button>
            </Link>
          )}
        </div>
        <p className="tiny muted mt-sm" style={{ lineHeight: 1.6 }}>
          {!walletAddress
            ? 'No wallet linked yet, so a confirmed reward cannot be issued to you yet.'
            : walletAddress.startsWith('0x000000000000000000000000000000')
              ? 'This is a seeded demo address. Nobody controls it, and nothing can be delivered to it.'
              : 'Tokens are issued to this address when your items are confirmed.'}
        </p>
      </Card>

      <SectionHeader title="Transactions" />
      {transactions.length === 0 ? (
        <Card>
          <EmptyState icon={<WalletIcon size={22} />} title="No transactions yet">
            A transaction appears here once a collector confirms one of your items and the tokens
            are issued.
          </EmptyState>
        </Card>
      ) : (
        <div className="stack-sm">
          {transactions.map((tx) => (
            <Card key={tx.rewardId}>
              <div className="row">
                <span className="material-badge">{MATERIAL_ICONS[tx.material] ?? '♻️'}</span>
                <div className="grow">
                  <div className="row-between">
                    <strong>{MATERIAL_LABELS[tx.material] ?? tx.material}</strong>
                    <strong style={{ color: 'var(--green-700)' }}>+{formatEst(tx.amount)}</strong>
                  </div>
                  <p className="tiny muted">
                    {tx.settledAt ? relativeTime(tx.settledAt) : '--'}
                    {tx.isDemo ? ' · demo data' : ''}
                  </p>
                  <p className="tx-hash" title={tx.tokenTxHash}>
                    {tx.tokenTxHash}
                  </p>
                </div>
              </div>
              <div className="row mt-sm">
                {tx.explorerUrl ? (
                  <a href={tx.explorerUrl} target="_blank" rel="noreferrer">
                    <Button variant="ghost" size="sm" icon={<ExternalLink size={13} />}>
                      View on explorer
                    </Button>
                  </a>
                ) : (
                  <Caveat tone="simulated">
                    No explorer link while the chain is simulated -- the hash does not resolve to
                    any block explorer.
                  </Caveat>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Provenance>
        Every line above corresponds to an item a named collector confirmed. There are no bonus,
        referral, streak or daily-login rewards, because none of those are backed by a verified
        collection.
      </Provenance>

      <Modal
        open={qr !== null}
        onClose={() => setQr(null)}
        title="Show this to the collector"
      >
        {qr ? (
          <div className="center">
            <div className="qr-frame">
              <QRCodeSVG value={`ECOSORT:1:${qr.verificationCode}`} size={220} />
            </div>
            <p className="tiny muted mt-md" style={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Or read out
            </p>
            <p className="code-text">{qr.verificationCode}</p>
            <p className="small muted mt-md">
              {formatEst(qr.amount)} EST · expires {relativeTime(qr.expiresAt)}
            </p>
            <p className="small muted mt-sm">
              Transaction hash: {shortHash(qr.rewardId)}
            </p>
          </div>
        ) : null}
      </Modal>
    </>
  )
}
