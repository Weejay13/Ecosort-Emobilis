import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { api, getToken, setToken } from './api'
import type { User } from './types'

interface SessionValue {
  user: User | null
  loading: boolean
  signIn(email: string, password: string): Promise<User>
  signUp(input: {
    email: string
    password: string
    name: string
    role: 'household' | 'business'
  }): Promise<User>
  signOut(): Promise<void>
  refreshUser(): Promise<void>
}

const SessionContext = createContext<SessionValue | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    if (!getToken()) {
      setLoading(false)
      return
    }
    api
      .me()
      .then(({ user: me }) => {
        if (active) setUser(me)
      })
      .catch(() => {
        setToken(null)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await api.login({ email, password })
    setToken(result.token)
    setUser(result.user)
    return result.user
  }, [])

  const signUp = useCallback(
    async (input: { email: string; password: string; name: string; role: 'household' | 'business' }) => {
      const result = await api.register(input)
      setToken(result.token)
      setUser(result.user)
      return result.user
    },
    [],
  )

  const signOut = useCallback(async () => {
    try {
      await api.logout()
    } catch {
      // The local session is cleared regardless: a server outage must not trap
      // a user in a signed-in state.
    }
    setToken(null)
    setUser(null)
  }, [])

  const refreshUser = useCallback(async () => {
    const { user: me } = await api.me()
    setUser(me)
  }, [])

  const value = useMemo(
    () => ({ user, loading, signIn, signUp, signOut, refreshUser }),
    [user, loading, signIn, signUp, signOut, refreshUser],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error('useSession must be used inside SessionProvider')
  return value
}
