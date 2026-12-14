import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  QrCode,
  RefreshCw,
  Send,
  Smartphone,
  Wallet as WalletIcon,
} from 'lucide-react'
import { api, ApiError } from '../api'
import { formatEst, formatKes, relativeTime, shortHash } from '../format'
import { useSession } from '../session'
import type { MpesaPayout, PendingReward, WalletSummary } from '../types'
import { MATERIAL_ICONS, MATERIAL_LABELS } from '../types'
import {
  Button,
  Card,
  Caveat,
  DemoTag,
  EmptyState,
  ErrorNote,
  Field,
  Modal,
  Provenance,
  SectionHeader,
  Skeleton,
  StatusChip,
  useToast,
} from '../ui'

export default function WalletPage() {
  const { user } = useSession()
  const toast = useToast()
  const [wallet, setWallet] = useState<WalletSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [qr, setQr] = useState<PendingReward | null>(null)

  const [phone, setPhone] = useState('')
  const [amountKes, setAmountKes] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [lastPayout, setLastPayout] = useState<MpesaPayout | null>(null)
  const idemRef = useRef('')
  const phoneSeeded = useRef(false)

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

  useEffect(() => {
    if (!user?.phoneNumber || phoneSeeded.current) return
    phoneSeeded.current = true
    setPhone(user.phoneNumber)
  }, [user?.phoneNumber])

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

  const { balance, transactions, pending, chain, onChain, walletAddress, mpesa } = wallet

  const rate = Number(mpesa.rate) || 1
  const minKes = Number(mpesa.minKes) || 0
  const maxKesSetting = Number(mpesa.maxKes) || 0
  const availableNumber = Number(balance.available) || 0
  const availableKes = Math.floor(availableNumber * rate)
  const amountNumber = Number(amountKes)
  const tokenPreview =
    Number.isFinite(amountNumber) && amountNumber > 0 ? amountNumber / rate : 0

  const phoneDigits = phone.replace(/\D/g, '')
  const phoneValid = /^(?:254|0)?[17]\d{8}$/.test(phoneDigits)
  const amountValid =
    Number.isFinite(amountNumber) &&
    Number.isInteger(amountNumber) &&
    amountNumber >= minKes &&
    amountNumber <= maxKesSetting &&
    amountNumber <= availableKes
  const blocked = mpesa.mode === 'daraja' && !mpesa.configured
  const canSubmit = phoneValid && amountValid && !blocked

  const modeLabel =
    mpesa.mode === 'simulate'
      ? 'Simulator'
      : mpesa.environment === 'production'
        ? 'Live money'
        : 'Daraja sandbox'
  const modeChip =
    mpesa.mode === 'simulate'
      ? 'chip-demo'
      : mpesa.environment === 'production'
        ? 'chip-danger'
        : 'chip-pending'

  async function copyAddress() {
    if (!walletAddress) return
    await navigator.clipboard.writeText(walletAddress)
    setCopied(true)
    toast.push('Wallet address copied to the clipboard.')
    window.setTimeout(() => setCopied(false), 1800)
  }

  function resetIdempotency() {
    idemRef.current = ''
  }

  function openConfirm(event: FormEvent) {
    event.preventDefault()
    setFormError(null)
    if (!phoneValid) {
      setFormError('Enter a Kenyan M-Pesa number, for example 0712 345 678.')
      return
    }
    if (!Number.isInteger(amountNumber)) {
      setFormError('M-Pesa payouts are whole shillings.')
      return
    }
    if (amountNumber < minKes) {
      setFormError(`The minimum cash-out is ${formatKes(minKes, 0)}.`)
      return
    }
    if (amountNumber > availableKes) {
      setFormError(
        `You can cash out up to ${formatKes(availableKes, 0)} from ${formatEst(balance.available)} available EST.`,
      )
      return
    }
    if (amountNumber > maxKesSetting) {
      setFormError(`The maximum cash-out is ${formatKes(maxKesSetting, 0)}.`)
      return
    }
    setConfirming(true)
  }

  async function submitCashout() {
    if (!canSubmit || submitting) return
    setSubmitting(true)
    setFormError(null)
    if (!idemRef.current) {
      idemRef.current =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `cashout-${Date.now()}-${Math.random().toString(16).slice(2)}`
    }

    try {
      const result = await api.mpesaCashout({
        phone,
        amountKes: amountNumber,
        idempotencyKey: idemRef.current,
      })
      idemRef.current = ''
      setConfirming(false)
      setLastPayout(result.payout)
      setAmountKes('')
      const payout = result.payout
      if (payout.simulated) {
        toast.push(
          `Simulated payout ${payout.receipt ?? ''} complete. No money moved.`.replace('  ', ' '),
        )
      } else if (payout.status === 'success') {
        toast.push(`M-Pesa paid ${formatKes(payout.amountKes)} to ${payout.phone}.`)
      } else {
        toast.push('Payout accepted. Waiting for the M-Pesa result callback.')
      }
      await load()
    } catch (err) {
      setConfirming(false)
      const message = err instanceof ApiError ? err.message : 'Cash-out failed.'
      setFormError(message)
      toast.push(message, 'error')
      // A network failure (status 0) or a 5xx may still have created a payout,
      // so the retry key is kept and the history is refreshed. A 4xx created
      // nothing, so the next attempt may use a fresh key.
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
        resetIdempotency()
      }
      await load()
    } finally {
      setSubmitting(false)
    }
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
          <span className="balance-label">Available to cash out</span>
          <WalletIcon size={16} color="var(--green-300)" />
        </div>
        <div className="balance-value">
          <span className="number">{formatEst(balance.available)}</span>
          <span className="unit">EST</span>
        </div>
        <p className="balance-sub">
          {formatEst(balance.settled)} EST issued from {balance.counts.minted} confirmed item
          {balance.counts.minted === 1 ? '' : 's'}
          {Number(balance.paidOut) > 0
            ? ` · ${formatEst(balance.paidOut)} EST already cashed out or reserved`
            : ''}
          .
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

      <SectionHeader title="Cash out" />
      <Card>
        <div className="row-between">
          <div>
            <strong>M-Pesa payout</strong>
            <p className="tiny muted">Turn confirmed EcoTokens into M-Pesa.</p>
          </div>
          <span className={`chip ${modeChip}`}>{modeLabel}</span>
        </div>
        <p className="small muted mt-sm">{mpesa.detail}</p>

        <div className="cashout-quote">
          <div>
            <span className="tiny muted">Rate</span>
            <strong>1 EST = {formatKes(rate)}</strong>
          </div>
          <div>
            <span className="tiny muted">Available</span>
            <strong>{formatEst(balance.available)} EST</strong>
          </div>
        </div>

        {blocked ? (
          <Caveat tone="demo">
            Daraja is selected but the credentials are incomplete. Add the missing values in
            <code> backend/.env</code>, or set <code>MPESA_MODE=simulate</code>.
          </Caveat>
        ) : null}

        <form onSubmit={openConfirm}>
          <div className="form-grid">
            <Field label="M-Pesa phone" hint="Safaricom number, e.g. 0712 345 678">
              <input
                className="input"
                value={phone}
                onChange={(event) => {
                  setPhone(event.target.value)
                  resetIdempotency()
                }}
                placeholder="0712 345 678"
                inputMode="tel"
                autoComplete="tel"
              />
            </Field>
            <Field
              label="Amount (KES)"
              hint={`Minimum ${formatKes(minKes, 0)} · up to ${formatKes(availableKes, 0)} available`}
            >
              <input
                className="input"
                value={amountKes}
                onChange={(event) => {
                  setAmountKes(event.target.value)
                  resetIdempotency()
                }}
                placeholder={String(minKes || 10)}
                inputMode="decimal"
              />
            </Field>
          </div>

          <div className="row-between">
            <span className="small muted">Debits from your wallet</span>
            <strong>{formatEst(tokenPreview)} EST</strong>
          </div>

          {formError ? (
            <div className="mt-sm">
              <ErrorNote message={formError} />
            </div>
          ) : null}

          <Button
            type="submit"
            block
            className="mt-md"
            icon={<Send size={15} />}
            disabled={!canSubmit}
          >
            {mpesa.simulated ? 'Review simulated cash-out' : 'Review M-Pesa cash-out'}
          </Button>
          <p className="tiny muted mt-sm">
            Only confirmed rewards can be cashed out. Pending rewards stay locked until a collector
            verifies the item.
          </p>
        </form>
      </Card>

      {lastPayout ? (
        <Card tone={lastPayout.status === 'pending' ? 'pending' : 'info'} className="mt-md">
          <div className="row-between">
            <div className="row" style={{ gap: 8 }}>
              <CheckCircle2
                size={17}
                color={lastPayout.status === 'failed' ? 'var(--danger-700)' : 'var(--green-700)'}
              />
              <strong>
                {lastPayout.status === 'failed'
                  ? 'M-Pesa refused the payout'
                  : lastPayout.status === 'pending'
                    ? 'Waiting for M-Pesa'
                    : lastPayout.simulated
                      ? 'Simulation complete'
                      : 'M-Pesa paid'}
              </strong>
            </div>
            <StatusChip status={lastPayout.status} />
          </div>
          <p className="small muted mt-sm">
            {formatKes(lastPayout.amountKes)} to {lastPayout.phone} ·{' '}
            {formatEst(lastPayout.tokenAmount)} EST debited
            {lastPayout.receipt ? ` · receipt ${lastPayout.receipt}` : ''}
          </p>
          <Caveat tone="simulated">
            {lastPayout.simulated
              ? 'Simulated transaction. No request left this server and no money moved.'
              : lastPayout.environment === 'production'
                ? 'Live B2C. Real money moved.'
                : 'Daraja sandbox. Safaricom processed a test payout; no real money moved.'}
          </Caveat>
        </Card>
      ) : null}

      <SectionHeader
        title="M-Pesa history"
        action={
          <Button
            variant="ghost"
            size="sm"
            icon={<RefreshCw size={13} />}
            onClick={() => void load()}
          >
            Refresh
          </Button>
        }
      />
      {mpesa.payouts.length === 0 ? (
        <Card>
          <EmptyState icon={<Smartphone size={22} />} title="No cash-outs yet">
            A payout appears here after you send confirmed tokens to an M-Pesa number.
          </EmptyState>
        </Card>
      ) : (
        <div className="stack-sm">
          {mpesa.payouts.map((payout) => (
            <Card key={payout.id}>
              <div className="row-between">
                <div className="row" style={{ gap: 10 }}>
                  <span className="material-badge">
                    <Smartphone size={18} />
                  </span>
                  <div>
                    <strong>{formatKes(payout.amountKes)}</strong>
                    <p className="tiny muted">
                      {payout.phone} · {formatEst(payout.tokenAmount)} EST ·{' '}
                      {relativeTime(payout.createdAt)}
                    </p>
                  </div>
                </div>
                <StatusChip status={payout.status} />
              </div>
              <p className="tiny muted mt-sm">
                {payout.simulated
                  ? 'Simulated · no request left this server and no money moved'
                  : payout.environment === 'production'
                    ? 'Live B2C'
                    : 'Daraja sandbox · test payout'}
                {payout.receipt ? ` · receipt ${payout.receipt}` : ''}
              </p>
              {payout.status === 'failed' && payout.resultDesc ? (
                <p className="tiny mt-sm" style={{ color: 'var(--danger-700)' }}>
                  {payout.resultDesc}
                </p>
              ) : null}
              {payout.status === 'pending' ? (
                <p className="tiny muted mt-sm">
                  Safaricom has accepted the request. The wallet stays reserved until its result
                  callback arrives.
                </p>
              ) : null}
            </Card>
          ))}
        </div>
      )}

      <Card className="mt-md">
        <div className="row-between">
          <strong>On-chain issued balance</strong>
          <strong style={{ color: onChain.available ? 'var(--green-700)' : 'var(--slate-500)' }}>
            {onChain.available ? `${formatEst(onChain.balance ?? '0')} EST` : 'Unavailable'}
          </strong>
        </div>
        <p className="tiny muted mt-sm">
          {onChain.available
            ? `Read from ${chain.network} (chain ${chain.chainId}). This is the issued total; M-Pesa cash-outs happen off-chain and do not reduce this figure.`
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
        collection. A payout reserves its tokens the moment it is created, and a failed payout
        releases them again.
      </Provenance>

      <Modal
        open={confirming}
        onClose={() => {
          if (!submitting) setConfirming(false)
        }}
        title="Confirm cash-out"
      >
        <div className="stack-sm">
          <div className="row-between">
            <span className="muted">To</span>
            <strong>{phone}</strong>
          </div>
          <div className="row-between">
            <span className="muted">Amount</span>
            <strong>{formatKes(amountNumber || 0)}</strong>
          </div>
          <div className="row-between">
            <span className="muted">Debits</span>
            <strong>{formatEst(tokenPreview)} EST</strong>
          </div>
          <Caveat tone={mpesa.simulated ? 'simulated' : 'estimate'}>
            {mpesa.simulated
              ? 'Simulation only. No request leaves this server and no money moves.'
              : mpesa.environment === 'production'
                ? 'This is a live B2C payout. Real money moves to this phone.'
                : 'Daraja sandbox. Safaricom will process a test payout; no real money moves.'}
          </Caveat>
          <Button block loading={submitting} icon={<Send size={15} />} onClick={() => void submitCashout()}>
            {mpesa.simulated ? 'Simulate cash-out' : 'Send to M-Pesa'}
          </Button>
          <Button variant="ghost" block disabled={submitting} onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        </div>
      </Modal>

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
