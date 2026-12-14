import type { ReactNode } from 'react'
import {
  BrowserRouter,
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
} from 'react-router-dom'
import {
  Activity,
  House,
  LayoutDashboard,
  LogOut,
  MapPin,
  QrCode,
  ScanLine,
  Wallet,
} from 'lucide-react'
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
  const isVerifier = user?.role === 'collector' || user?.role === 'recycler'

  const links = [
    { to: '/', label: 'Home', icon: <House size={16} />, end: true },
    { to: '/scan', label: 'Scan', icon: <ScanLine size={16} /> },
    { to: '/activity', label: 'Activity', icon: <Activity size={16} /> },
    { to: '/wallet', label: 'Wallet', icon: <Wallet size={16} /> },
    { to: '/points', label: 'Points', icon: <MapPin size={16} /> },
  ]
  const verifierLinks = [
    { to: '/verify', label: 'Verify', icon: <QrCode size={16} /> },
    { to: '/dashboard', label: 'Dashboard', icon: <LayoutDashboard size={16} /> },
  ]

  function renderLink(link: (typeof links)[number]) {
    return (
      <NavLink
        key={link.to}
        to={link.to}
        end={'end' in link ? link.end : undefined}
        title={link.label}
        className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
      >
        {link.icon}
        <span className="side-nav-text">{link.label}</span>
      </NavLink>
    )
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link to="/" className="brand" title="EcoSort home">
          <span className="brand-mark">♻</span>
          <span className="brand-word">EcoSort</span>
        </Link>

        <nav className="side-nav" aria-label="Main">
          <span className="side-nav-section">Menu</span>
          {links.map(renderLink)}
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
              <span className="name">{user.name.split(' ')[0]}</span>
              <span className="role">{user.role}</span>
            </div>
            <button
              className="icon-button"
              onClick={() => void signOut()}
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut size={17} />
            </button>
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
