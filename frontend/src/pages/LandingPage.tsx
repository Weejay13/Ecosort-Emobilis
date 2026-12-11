import { Link } from 'react-router-dom'
import {
  ArrowRight,
  BadgeCheck,
  Lock,
  MapPin,
  QrCode,
  Recycle,
  ScanLine,
  ShieldCheck,
  Wallet,
} from 'lucide-react'
import { Button } from '../ui'

const STEPS = [
  {
    icon: <ScanLine size={20} />,
    title: 'Scan an item',
    body: 'Photograph what you are throwing away. EcoSort identifies the material and tells you exactly how to dispose of it.',
  },
  {
    icon: <MapPin size={20} />,
    title: 'Take it to a collection point',
    body: 'Hand the item in at a registered site and show your reward code. A collector checks what you actually brought.',
  },
  {
    icon: <Wallet size={20} />,
    title: 'Get paid once it is confirmed',
    body: 'The reward unlocks only after an independent collector accepts the item. It lands in your linked wallet.',
  },
]

const FACTS = [
  {
    value: '1 per scan',
    label: 'An accepted verification is unique per scan, enforced by a partial unique index.',
  },
  {
    value: '0 mint routes',
    label: 'No HTTP route mints. Only a collector confirmation can settle a reward.',
  },
  {
    value: '100% derived',
    label: 'Balances are summed from settled rewards, never a writable counter.',
  },
]

const FAQ = [
  {
    q: 'Why is my reward pending?',
    a: 'A scan opens a reward as pending. It becomes spendable only after a collector at a registered collection point confirms the item you brought. If you scan and then bin it, nothing is issued.',
  },
  {
    q: 'What stops someone from scanning rubbish and claiming tokens?',
    a: 'The collector. They physically receive the item, check it, and can reject it -- and a collector cannot confirm their own scan. The payout follows what they observed, not what the app claimed.',
  },
  {
    q: 'Where do the tokens live?',
    a: 'On the blockchain once the chain provider is configured. In this development build the chain is simulated, so every balance and transaction is labelled and no block-explorer link is offered.',
  },
  {
    q: 'What do the reward rates mean?',
    a: 'They are prices EcoSort sets per accepted item, not measured environmental outcomes. Nothing in the app presents a rate as an achieved carbon or diversion figure.',
  },
]

export default function LandingPage() {
  return (
    <div className="landing">
      <header className="landing-nav">
        <Link to="/" className="brand">
          <span className="brand-mark">♻</span>
          EcoSort
        </Link>
        <div className="row">
          <Link to="/login">
            <Button variant="ghost">Sign in</Button>
          </Link>
          <Link to="/register">
            <Button>Get started</Button>
          </Link>
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-hero-split">
          <div className="landing-hero-copy fade-up">
            <span className="chip chip-success">
              <BadgeCheck size={12} /> AI-verified recycling rewards
            </span>
            <h1>Rewards for recycling that actually happened.</h1>
            <p className="landing-lede">
              Scan an item and a reward opens as <strong>pending</strong>. No token is ever
              minted from a photo alone -- an independent collector has to confirm the item at a
              registered collection point first. Scan it and bin it, and nothing is issued.
            </p>
            <div className="row landing-cta">
              <Link to="/register">
                <Button icon={<ArrowRight size={16} />}>Create an account</Button>
              </Link>
              <Link to="/login">
                <Button variant="secondary">I already have one</Button>
              </Link>
            </div>
            <p className="tiny muted mt-md">
              Household and business accounts are self-service. Collector accounts are
              provisioned by EcoSort.
            </p>
          </div>

          <div className="fade-up delay-2" aria-hidden="true">
            <div className="preview-shell">
              <div className="preview-bar">
                <span className="preview-dot" />
                <span className="preview-dot" />
                <span className="preview-dot" />
                <span className="preview-url">ecosort.app/wallet</span>
              </div>
              <div className="preview-body">
                <div className="preview-balance">
                  <span className="balance-label">Settled balance</span>
                  <div className="balance-value">
                    <span className="number">128.5</span>
                    <span className="unit">EST</span>
                  </div>
                  <p className="balance-sub">
                    Confirmed by a collector, traceable to a transaction.
                  </p>
                  <div className="preview-pending">
                    <Lock size={13} /> 15 EST pending · waiting on collection
                  </div>
                </div>
                <div className="preview-row">
                  <span className="material-badge">♻️</span>
                  <div>
                    <strong>PET bottle</strong>
                    <span className="preview-sub">Minted · 2 min ago</span>
                  </div>
                  <span className="chip chip-success">Minted</span>
                </div>
                <div className="preview-row">
                  <span className="material-badge">📦</span>
                  <div>
                    <strong>Cardboard box</strong>
                    <span className="preview-sub">Pending · expires in 3d</span>
                  </div>
                  <span className="chip chip-pending">Pending</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="fact-strip fade-up delay-3">
          {FACTS.map((fact) => (
            <div key={fact.value} className="fact">
              <strong>{fact.value}</strong>
              <span>{fact.label}</span>
            </div>
          ))}
        </section>

        <section className="landing-steps">
          {STEPS.map((step, index) => (
            <div key={step.title} className="landing-step">
              <div className="landing-step-top">
                <span className="landing-step-icon">{step.icon}</span>
                <span className="landing-step-num">0{index + 1}</span>
              </div>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </div>
          ))}
        </section>

        <section className="landing-rule">
          <div className="landing-rule-grid">
            <div>
              <span className="chip chip-success">
                <ShieldCheck size={12} /> The core rule
              </span>
              <h2>A photo is not proof. A collector is.</h2>
              <p>
                Most recycling-reward apps pay on a photo, which makes the photo worthless -- you
                could photograph anything and walk away. EcoSort only issues tokens once an
                independent collector has physically received the item at a registered site.
              </p>
              <ul>
                <li>A scan creates a pending reward, never a spendable balance.</li>
                <li>A collector cannot confirm their own scan.</li>
                <li>What the collector observes sets the payout, not the claim.</li>
                <li>Rejecting an item voids the reward -- nothing is issued.</li>
              </ul>
            </div>
            <div className="landing-rule-card">
              <div className="landing-rule-row">
                <QrCode size={18} />
                <div>
                  <strong>Your code</strong>
                  <span>Shown at the counter, tied to one pending item.</span>
                </div>
              </div>
              <div className="landing-rule-row">
                <Recycle size={18} />
                <div>
                  <strong>The item</strong>
                  <span>Weighed, checked and accepted or rejected on the spot.</span>
                </div>
              </div>
              <div className="landing-rule-row">
                <BadgeCheck size={18} />
                <div>
                  <strong>The reward</strong>
                  <span>Released only after confirmation, traceable to a transaction.</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="faq">
          <h2>Questions people actually ask</h2>
          {FAQ.map((entry) => (
            <details key={entry.q}>
              <summary>{entry.q}</summary>
              <p>{entry.a}</p>
            </details>
          ))}
        </section>

        <section className="landing-final">
          <h2>Start sorting. Get paid for what you actually hand in.</h2>
          <p>
            Create an account, scan your first item, and find a collection point near you. The
            reward stays locked until a collector confirms it -- that is the whole point.
          </p>
          <div className="row">
            <Link to="/register">
              <Button icon={<ArrowRight size={16} />}>Create an account</Button>
            </Link>
            <Link to="/login">
              <Button variant="secondary">Sign in</Button>
            </Link>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span>EcoSort · AI-verified recycling rewards</span>
          <span>
            Development build · the classifier is a stub and the chain is simulated · no real
            tokens exist
          </span>
        </div>
      </footer>
    </div>
  )
}
