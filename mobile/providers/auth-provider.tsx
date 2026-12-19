import type { Session, User } from "@supabase/supabase-js"
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { supabase } from "@/lib/supabase"
import { authStorage } from "@/lib/storage"

const GUEST_MODE_STORAGE_KEY = "vibetravel:mobile:guest-mode"

function readGuestMode() {
  try {
    return authStorage?.getItem(GUEST_MODE_STORAGE_KEY) === "1"
  } catch {
    return false
  }
}

function persistGuestMode(enabled: boolean) {
  try {
    if (enabled) authStorage?.setItem(GUEST_MODE_STORAGE_KEY, "1")
    else authStorage?.removeItem(GUEST_MODE_STORAGE_KEY)
  } catch {
    // Guest mode persistence is a convenience. Routing still works in-session.
  }
}

interface AuthValue {
  session: Session | null
  user: User | null
  loading: boolean
  isGuest: boolean
  continueAsGuest: () => void
  leaveGuest: () => void
}

const AuthContext = createContext<AuthValue>({
  session: null,
  user: null,
  loading: true,
  isGuest: false,
  continueAsGuest: () => undefined,
  leaveGuest: () => undefined,
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [isGuest, setIsGuest] = useState(readGuestMode)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let mounted = true
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return
      setSession(data.session)
      if (data.session) {
        persistGuestMode(false)
        setIsGuest(false)
      }
      setLoading(false)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      if (nextSession) {
        persistGuestMode(false)
        setIsGuest(false)
      }
      setLoading(false)
    })
    return () => {
      mounted = false
      listener.subscription.unsubscribe()
    }
  }, [])

  const continueAsGuest = useCallback(() => {
    if (session) return
    persistGuestMode(true)
    setIsGuest(true)
  }, [session])

  const leaveGuest = useCallback(() => {
    persistGuestMode(false)
    setIsGuest(false)
  }, [])

  const value = useMemo(
    () => ({
      session,
      user: session?.user ?? null,
      loading,
      isGuest: !session && isGuest,
      continueAsGuest,
      leaveGuest,
    }),
    [continueAsGuest, isGuest, leaveGuest, loading, session]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  return useContext(AuthContext)
}
