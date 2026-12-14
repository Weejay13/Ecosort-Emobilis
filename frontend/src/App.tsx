import { useEffect, useState, type ReactNode } from 'react'
import {
  BrowserRouter,
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom'
import {
  Activity,
  ChevronsLeft,
  ChevronsRight,
  House,
  LayoutDashboard,
  LogOut,
  MapPin,
  QrCode,
  ScanLine,
  ShieldCheck,
  Wallet,
} from 'lucide-react'
import { api } from './api'
import { formatEst, formatKes } from './format'
import type { WalletSummary } from './types'
import { SessionProvider, useSession } from './session'
import { Spinner, ToastProvider } from './ui'
import AuthPage from './pages/AuthPage'
import HomePage from './pages/HomePage'
import LandingPage from './pages/LandingPage'
import ScanPage from './pages/ScanPage'
import ScanResultPage from './pages/ScanResultPage'
import ActivityPage from './pages/ActivityPage'
import WalletPage from './pages/WalletPage'
import WalletLinkPage from './pages/WalletLinkPage'
import VerifyPage from './pages/VerifyPage'
import DashboardPage from './pages/DashboardPage'
import PointsPage from './pages/PointsPage'

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useSession()
  if (loading) {
    return (
      <div className="loading-page">
        <Spinner label="Restoring your session…" />
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace />
  return <>{children}</>
}

function Layout({ children }: { children: ReactNode }) {
  const { user, signOut } = useSession()
  const location = useLocation()
  const isVerifier = user?.role === 'collector' || user?.role === 'recycler'
  const [walletSummary, setWalletSummary] = useState<WalletSummary | null>(null)
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem('ecosort.sidebarCollapsed') === '1',
  )

  useEffect(() => {
    if (!user) return
    let cancelled = false
    api
      .wallet()
      .then((result) => {
        if (!cancelled) setWalletSummary(result)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [user, location.pathname])

  function toggleCollapsed() {
    setCollapsed((value) => {
      localStorage.setItem('ecosort.sidebarCollapsed', value ? '0' : '1')
      return !value
    })
  }

  const pendingCount = walletSummary?.pending.length ?? 0

  const links = [
    { to: '/', label: 'Home', icon: <House size={16} />, end: true, badge: 0 },
    { to: '/scan', label: 'Scan', icon: <ScanLine size={16} />, badge: 0 },
    { to: '/activity', label: 'Activity', icon: <Activity size={16} />, badge: 0 },
    { to: '/wallet', label: 'Wallet', icon: <Wallet size={16} />, badge: pendingCount },
    { to: '/points', label: 'Points', icon: <MapPin size={16} />, badge: 0 },
  ]
  const verifierLinks = [
    { to: '/verify', label: 'Verify', icon: <QrCode size={16} /> },
    { to: '/dashboard', label: 'Dashboard', icon: <LayoutDashboard size={16} /> },
  ]

  function renderLink(link: {
    to: string
    label: string
    icon: ReactNode
    end?: boolean
    badge?: number
  }) {
    const badge = link.badge ?? 0
    return (
      <NavLink
        key={link.to}
        to={link.to}
        end={link.end}
        title={link.label}
        className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
      >
        <span className="side-link-icon">{link.icon}</span>
        <span className="side-nav-text">{link.label}</span>
        {badge > 0 ? <span className="side-badge">{badge}</span> : null}
      </NavLink>
    )
  }

  return (
    <div className={`app-shell${collapsed ? ' sidebar-collapsed' : ''}`}>
      <aside className="sidebar">
        <div className="sidebar-top">
          <Link to="/" className="brand" title="EcoSort home">
            <span className="brand-mark">♻</span>
            <span className="brand-word">EcoSort</span>
          </Link>
          <button
            className="icon-button sidebar-collapse"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
          </button>
        </div>

        {walletSummary ? (
          <Link to="/wallet" className="side-balance" title="Open your wallet">
            <span className="side-balance-label">Available balance</span>
            <span className="side-balance-value">
              {formatEst(walletSummary.balance.available)}{' '}
              <span className="side-balance-unit">EST</span>
            </span>
            <span className="side-balance-kes">
              ≈{' '}
              {formatKes(
                Number(walletSummary.balance.available) *
                  (Number(walletSummary.mpesa.rate) || 1),
              )}
            </span>
            <span className="side-balance-sub">
              {pendingCount} pending · {formatEst(walletSummary.balance.pending)} EST locked
            </span>
          </Link>
        ) : null}

        <nav className="side-nav" aria-label="Main">
          <span className="side-nav-section">Menu</span>
          {links.map(renderLink)}
          {user && !user.walletVerified ? (
            <NavLink
              to="/wallet/link"
              title="Link a wallet to get paid"
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              <span className="side-link-icon">
                <ShieldCheck size={16} />
              </span>
              <span className="side-nav-text">Link wallet</span>
              <span className="side-dot" aria-label="Action needed" />
            </NavLink>
          ) : null}
          {isVerifier ? (
            <>
              <span className="side-nav-section">Collections</span>
              {verifierLinks.map(renderLink)}
            </>
          ) : null}
        </nav>

        {user ? (
          <div className="sidebar-foot">
            <div className="user-chip">
              <span className="avatar">{user.name.slice(0, 1)}</span>
              <span className="user-chip-text">
                <span className="name">{user.name}</span>
                <span className="role">{user.role}</span>
              </span>
            </div>
            <button
              className="side-signout"
              onClick={() => void signOut()}
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut size={16} />
              <span className="side-nav-text">Sign out</span>
            </button>
            {walletSummary ? (
              <p className="sidebar-version">
                1 EST = {formatKes(walletSummary.mpesa.rate)} via M-Pesa
              </p>
            ) : null}
          </div>
        ) : null}
      </aside>

      <div className="app-main">
        <main className="page">{children}</main>

        <footer className="footer">
          <div className="footer-inner">
            <span>EcoSort · AI-verified recycling rewards</span>
            <span>Every balance is derived from items a collector confirmed.</span>
          </div>
        </footer>
      </div>
    </div>
  )
}

function RootGate() {
  const { user, loading } = useSession()
  if (loading) {
    return (
      <div className="loading-page">
        <Spinner label="Restoring your session…" />
      </div>
    )
  }
  // Signed out: a public landing page. Signed in: the app home, as before.
  if (!user) return <LandingPage />
  return (
    <Layout>
      <HomePage />
    </Layout>
  )
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/register" element={<AuthPage mode="register" />} />
      <Route path="/" element={<RootGate />} />
      <Route
        path="/*"
        element={
          <Protected>
            <Layout>
              <Routes>
                <Route path="/scan" element={<ScanPage />} />
                <Route path="/scan/:scanId" element={<ScanResultPage />} />
                <Route path="/activity" element={<ActivityPage />} />
                <Route path="/wallet" element={<WalletPage />} />
                <Route path="/wallet/link" element={<WalletLinkPage />} />
                <Route path="/verify" element={<VerifyPage />} />
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/points" element={<PointsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Layout>
          </Protected>
        }
      />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <ToastProvider>
          <AppRoutes />
        </ToastProvider>
      </SessionProvider>
    </BrowserRouter>
  )
}
