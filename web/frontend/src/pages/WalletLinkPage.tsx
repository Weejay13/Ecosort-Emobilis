import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, ShieldCheck, Wallet as WalletIcon } from 'lucide-react'
import { api, ApiError } from '../api'
import { useSession } from '../session'
import type { WalletChallenge } from '../types'
import { Button, Card, Caveat, ErrorNote, Field, Provenance, Spinner, useToast } from '../ui'

interface EthereumProvider {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>
}

declare global {
  interface Window {
    ethereum?: EthereumProvider
  }
}

function toHex(text: string): string {
  return (
    '0x' +
    Array.from(new TextEncoder().encode(text))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('')
  )
}

export default function WalletLinkPage() {
  const navigate = useNavigate()
  const { user, refreshUser } = useSession()
  const toast = useToast()

  const [challenge, setChallenge] = useState<WalletChallenge | null>(null)
  const [address, setAddress] = useState('')
  const [signature, setSignature] = useState('')
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadChallenge = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await api.walletChallenge()
      setChallenge(result)
      setAddress(result.address ?? '')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not start wallet verification.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadChallenge()
  }, [loadChallenge])

  async function connectWallet() {
    setError(null)
    if (!challenge) return
    if (!window.ethereum) {
      setError('No browser wallet found. Paste an address and signature below instead.')
      return
    }
    try {
      const accounts = (await window.ethereum.request({ method: 'eth_requestAccounts' })) as string[]
      const account = accounts[0]
      if (!account) throw new Error('No account returned')
      const signed = (await window.ethereum.request({
        method: 'personal_sign',
        params: [toHex(challenge.message), account],
      })) as string
      setAddress(account)
      setSignature(signed)
    } catch {
      setError('The wallet did not sign the challenge.')
    }
  }

  async function submit() {
    if (!challenge) return
    setSubmitting(true)
    setError(null)
    try {
      await api.walletProof({ address, signature, nonce: challenge.nonce })
      await refreshUser()
      toast.push('Wallet linked. Confirmed rewards can now be issued to you.')
      navigate('/wallet')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'That signature was not accepted.')
    } finally {
      setSubmitting(false)
    }
  }

  const addressValid = /^0x[0-9a-fA-F]{40}$/.test(address)
  const signatureValid = /^0x[0-9a-fA-F]{130}$/.test(signature)

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Link a wallet</h1>
          <p className="page-subtitle">So your rewards can actually reach you</p>
        </div>
      </div>

      {user?.walletVerified ? (
        <Card tone="info" className="mb-md">
          <div className="row">
            <CheckCircle2 size={18} color="var(--green-700)" />
            <strong>Wallet already linked</strong>
          </div>
          <p className="mono mt-sm">{user.walletAddress}</p>
          <Button variant="secondary" className="mt-md" onClick={() => navigate('/wallet')}>
            Done
          </Button>
        </Card>
      ) : null}

      {error ? <ErrorNote message={error} onRetry={loadChallenge} /> : null}

      <Card className="mb-md">
        <div className="row">
          <ShieldCheck size={18} color="var(--green-700)" />
          <strong>How this works</strong>
        </div>
        <ol className="small muted mt-sm" style={{ paddingLeft: 18, lineHeight: 1.8 }}>
          <li>EcoSort generates a one-time challenge.</li>
          <li>You sign it in your wallet. This costs no gas and moves nothing.</li>
          <li>EcoSort checks the signature matches the address you gave.</li>
          <li>Only then can a confirmed reward be issued to you.</li>
        </ol>
      </Card>

      <Card className="mb-md">
        <strong>1 · The challenge</strong>
        {challenge ? (
          <>
            <pre
              className="mt-md"
              style={{
                background: 'var(--green-50)',
                border: '1px solid var(--green-100)',
                borderRadius: 10,
                padding: 14,
                fontFamily: 'var(--mono)',
                fontSize: 12,
                whiteSpace: 'pre-wrap',
                margin: '12px 0 0',
                color: 'var(--green-900)',
              }}
            >
              {challenge.message}
            </pre>
            <p className="tiny muted mt-sm">
              Expires {new Date(challenge.expiresAt).toLocaleTimeString()}
            </p>
          </>
        ) : (
          <Spinner label="Requesting a challenge…" />
        )}
        <Button variant="ghost" size="sm" className="mt-sm" loading={loading} onClick={() => void loadChallenge()}>
          Request a new challenge
        </Button>
      </Card>

      <Card className="mb-md">
        <strong>2 · Sign it</strong>
        <p className="small muted mt-sm" style={{ lineHeight: 1.65 }}>
          Signing happens in your wallet, never here. If you have a browser wallet, this button
          asks it for an account and a signature. Otherwise paste the address and signature your
          wallet produced.
        </p>

        <Button
          variant="secondary"
          icon={<WalletIcon size={15} />}
          className="mt-md"
          disabled={!challenge}
          onClick={() => void connectWallet()}
        >
          Connect browser wallet
        </Button>

        <div className="mt-md">
          <Field label="Wallet address">
            <input
              className="input"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              placeholder="0x…"
            />
          </Field>
          <Field label="Signature">
            <textarea
              className="input"
              value={signature}
              onChange={(event) => setSignature(event.target.value)}
              placeholder="0x…"
              style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
            />
          </Field>
        </div>

        <Button
          className="mt-sm"
          disabled={!challenge || !addressValid || !signatureValid}
          loading={submitting}
          onClick={() => void submit()}
        >
          Verify and link
        </Button>
        {!addressValid || !signatureValid ? (
          <p className="tiny muted mt-sm">
            Paste the address and the 65-byte signature your wallet produced, then verify.
          </p>
        ) : null}
      </Card>

      <Card tone="pending" className="mb-md">
        <strong>Until you link one</strong>
        <p className="small mt-sm" style={{ lineHeight: 1.65 }}>
          You can scan items and take them to a collection point, and the pending reward is
          recorded. But a collector will not be able to release it to you until there is a
          verified address to send it to.
        </p>
      </Card>

      <Caveat tone="estimate">
        A signature proves control of an address. It says nothing about whether the address is
        safe, and EcoSort cannot vouch for the wallet you use.
      </Caveat>

      <Provenance>
        Challenges are single-use and expire. A signature for one cannot be replayed to claim a
        different account.
      </Provenance>
    </>
  )
}
