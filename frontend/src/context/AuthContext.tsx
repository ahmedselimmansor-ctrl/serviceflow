import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiError, setApiToken, setUnauthorizedHandler } from '../lib/api';
import type { AuthUser } from '../types';
import { useToast } from './ToastContext';

const STORAGE_KEY = 'serviceflow.auth.v1';

interface StoredSession {
  token: string;
  user: AuthUser;
}

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  initializing: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => void;
  expireSession: (rejectedToken?: string | null) => void;
  refreshUser: () => Promise<AuthUser | null>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function readStoredSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (
      typeof parsed.token !== 'string' ||
      !parsed.user ||
      typeof parsed.user.id !== 'string' ||
      typeof parsed.user.role !== 'string'
    ) {
      return null;
    }
    return { token: parsed.token, user: parsed.user as AuthUser };
  } catch {
    return null;
  }
}

function writeStoredSession(session: StoredSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Storage may be unavailable (private mode); the in-memory session still works.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { pushToast } = useToast();
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [initializing, setInitializing] = useState(true);
  const sessionActiveRef = useRef(false);
  const activeTokenRef = useRef<string | null>(null);

  const clearSession = useCallback(() => {
    sessionActiveRef.current = false;
    activeTokenRef.current = null;
    setApiToken(null);
    setToken(null);
    setUser(null);
    writeStoredSession(null);
  }, []);

  // Restore a stored session and validate it against the API on first load.
  useEffect(() => {
    let cancelled = false;

    async function restore() {
      const stored = readStoredSession();
      if (!stored) {
        setInitializing(false);
        return;
      }

      setApiToken(stored.token);
      try {
        const freshUser = await api.me();
        if (cancelled) return;
        sessionActiveRef.current = true;
        activeTokenRef.current = stored.token;
        setToken(stored.token);
        setUser(freshUser);
        writeStoredSession({ token: stored.token, user: freshUser });
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) {
          sessionActiveRef.current = false;
          activeTokenRef.current = null;
          setApiToken(null);
          writeStoredSession(null);
        } else {
          // Network hiccup: keep the user signed in with the cached profile.
          sessionActiveRef.current = true;
          activeTokenRef.current = stored.token;
          setToken(stored.token);
          setUser(stored.user);
        }
      } finally {
        if (!cancelled) setInitializing(false);
      }
    }

    void restore();
    return () => {
      cancelled = true;
    };
  }, []);

  // Ends the active session once, ignoring stale 401s from a previous token.
  const expireSession = useCallback(
    (rejectedToken?: string | null) => {
      if (rejectedToken !== undefined && rejectedToken !== activeTokenRef.current) return;
      if (!sessionActiveRef.current) return;
      clearSession();
      pushToast({
        type: 'warning',
        title: 'Session expired',
        message: 'Please sign in again to continue.',
      });
    },
    [clearSession, pushToast],
  );

  // Any 401 from an authenticated API call ends the session with a clear message.
  useEffect(() => {
    if (initializing) return undefined;
    setUnauthorizedHandler((rejectedToken) => expireSession(rejectedToken));
    return () => setUnauthorizedHandler(null);
  }, [initializing, expireSession]);

  const login = useCallback(async (email: string, password: string): Promise<AuthUser> => {
    const result = await api.login(email, password);
    sessionActiveRef.current = true;
    activeTokenRef.current = result.accessToken;
    setApiToken(result.accessToken);
    setToken(result.accessToken);
    setUser(result.user);
    writeStoredSession({ token: result.accessToken, user: result.user });
    return result.user;
  }, []);

  const logout = useCallback(() => {
    clearSession();
  }, [clearSession]);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    if (!token) return null;
    const freshUser = await api.me();
    setUser(freshUser);
    writeStoredSession({ token, user: freshUser });
    return freshUser;
  }, [token]);

  const value = useMemo(
    () => ({ user, token, initializing, login, logout, expireSession, refreshUser }),
    [user, token, initializing, login, logout, expireSession, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return context;
}
