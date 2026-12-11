import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { ArrowRight, QrCode, Recycle, ShieldCheck } from 'lucide-react'
import { ApiError } from '../api'
import { useSession } from '../session'
import { Button, Field } from '../ui'

const DEMO_ACCOUNTS = [
  { role: 'Household', email: 'household@demo.ecosort.local' },
  { role: 'Collector', email: 'collector@demo.ecosort.local' },
  { role: 'Recycler', email: 'recycler@demo.ecosort.local' },
]

export default function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { user, signIn, signUp } = useSession()
  const navigate = useNavigate()

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<'household' | 'business'>('household')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (user) return <Navigate to="/" replace />

  const isLogin = mode === 'login'

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (isLogin) await signIn(email, password)
      else await signUp({ email, password, name, role })
      navigate('/', { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  function fillDemo(demoEmail: string) {
    setEmail(demoEmail)
    setPassword('ecosort-demo-password')
  }

  return (
    <div className="auth-shell">
      <aside className="auth-hero">
        <div>
          <div className="brand">
            <span className="brand-mark">♻</span>
            EcoSort
          </div>
          <h1>Rewards that only exist once the item does.</h1>
          <p className="lede">
            Scan an item and a reward opens as <strong>pending</strong>. No token is minted until
            an independent collector confirms the item at a registered collection point.
          </p>
          <div className="auth-points">
            <div className="auth-point">
              <span className="auth-point-icon">
                <Recycle size={15} />
              </span>
              Identify the material and get disposal guidance in seconds.
            </div>
            <div className="auth-point">
              <span className="auth-point-icon">
                <QrCode size={15} />
              </span>
              Show your code at a collection point; a collector confirms what you actually brought.
            </div>
            <div className="auth-point">
              <span className="auth-point-icon">
                <ShieldCheck size={15} />
              </span>
              A collector cannot confirm their own scan, and a photo alone never pays.
            </div>
          </div>
        </div>
        <p className="auth-footnote">
          Development build · classifier and chain are simulated · no real tokens exist
        </p>
      </aside>

      <section className="auth-panel">
        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          <h2>{isLogin ? 'Welcome back' : 'Create your account'}</h2>
          <p className="sub">
            {isLogin
              ? 'Sign in to scan items, track rewards and confirm collections.'
              : 'Household and business accounts are self-service. Collector accounts are provisioned by EcoSort.'}
          </p>

          {error ? <div className="banner banner-danger">{error}</div> : null}

          {!isLogin ? (
            <Field label="Name">
              <input
                className="input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Sam Okafor"
                autoComplete="name"
                required
              />
            </Field>
          ) : null}

          <Field label="Email">
            <input
              className="input"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              required
            />
          </Field>

          <Field
            label="Password"
            hint={isLogin ? undefined : 'At least 12 characters. Length beats symbols.'}
          >
            <input
              className="input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••••••"
              autoComplete={isLogin ? 'current-password' : 'new-password'}
              required
            />
          </Field>

          {!isLogin ? (
            <Field label="Account type">
              <select
                className="input"
                value={role}
                onChange={(event) => setRole(event.target.value as 'household' | 'business')}
              >
                <option value="household">Household</option>
                <option value="business">Business</option>
              </select>
            </Field>
          ) : null}

          <Button type="submit" block loading={busy} icon={<ArrowRight size={16} />}>
            {isLogin ? 'Sign in' : 'Create account'}
          </Button>

          <p className="auth-switch">
            {isLogin ? (
              <>
                New here? <Link to="/register">Create an account</Link>
              </>
            ) : (
              <>
                Already have one? <Link to="/login">Sign in</Link>
              </>
            )}
          </p>

          {isLogin ? (
            <div className="demo-box">
              <strong>Seeded demo accounts</strong> · password <code>ecosort-demo-password</code>
              <div className="stack-sm mt-sm">
                {DEMO_ACCOUNTS.map((account) => (
                  <button
                    key={account.email}
                    type="button"
                    className="link-button"
                    onClick={() => fillDemo(account.email)}
                  >
                    {account.role} · {account.email}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </form>
      </section>
    </div>
  )
}
