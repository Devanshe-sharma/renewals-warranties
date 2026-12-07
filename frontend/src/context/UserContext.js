import React, { createContext, useState, useCallback, useEffect } from 'react';

export const UserContext = createContext();

const API = process.env.REACT_APP_API_URL || 'http://localhost:3003';

function readStoredUser() {
  try {
    const raw = localStorage.getItem('authUser');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// Expiry (ms since epoch) from the JWT's `exp` claim, or 0 if unreadable.
// Only used to decide when to refresh the session client-side — the backend
// still verifies the signature on every request.
function tokenExpiry(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(part));
    return typeof exp === 'number' ? exp * 1000 : 0;
  } catch {
    return 0;
  }
}

function isExpired(token) {
  return !token || tokenExpiry(token) <= Date.now();
}

function readStoredToken() {
  const token = localStorage.getItem('authToken');
  return token && !isExpired(token) ? token : null;
}

export function UserProvider({ children }) {
  const [token, setToken] = useState(readStoredToken);
  const [user, setUser] = useState(() => (readStoredToken() ? readStoredUser() : null));
  // Set by logout() so AuthGate shows a real "logged out" screen instead of
  // silently bouncing straight back through HR-Forms's still-active session
  // (there's no HR-Forms logout URL to end that session from here — see
  // AuthGate.js). Cleared by login(), so a fresh sign-in always resets it.
  const [loggedOut, setLoggedOut] = useState(localStorage.getItem('loggedOut') === 'true');

  // Called by the /sso-callback page once it's exchanged HR-Forms's code
  // for a local session — this is the only way to become logged in here.
  const login = useCallback((newToken, newUser) => {
    localStorage.setItem('authToken', newToken);
    localStorage.setItem('authUser', JSON.stringify(newUser));
    localStorage.removeItem('loggedOut');
    setToken(newToken);
    setUser(newUser);
    setLoggedOut(false);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem('authToken');
    localStorage.removeItem('authUser');
    localStorage.setItem('loggedOut', 'true');
    setToken(null);
    setUser(null);
    setLoggedOut(true);
  }, []);

  // Session ran out (JWT expired or rejected) — unlike logout(), this does
  // NOT set loggedOut, so AuthGate immediately re-runs SSO. HR-Forms's own
  // session is normally still active, so the user is bounced straight back
  // with a fresh token instead of being stuck with a stale one whose every
  // API call 401s (previously only fixable by a manual logout + login).
  const expireSession = useCallback(() => {
    localStorage.removeItem('authToken');
    localStorage.removeItem('authUser');
    setToken(null);
    setUser(null);
  }, []);

  // Expire the session the moment the token does, and re-check whenever the
  // tab regains focus (timers don't fire reliably while a laptop sleeps).
  useEffect(() => {
    if (!token) return;
    const check = () => { if (isExpired(token)) expireSession(); };
    const delay = Math.max(0, tokenExpiry(token) - Date.now());
    const timer = setTimeout(check, Math.min(delay, 2 ** 31 - 1));
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [token, expireSession]);

  // Safety net: if the backend rejects our token for any other reason
  // (JWT_SECRET rotated, clock skew, ...), any 401 from our own API ends the
  // session so AuthGate can re-authenticate, rather than each page showing
  // its own "could not load" error.
  useEffect(() => {
    const originalFetch = window.fetch;
    window.fetch = async (...args) => {
      const res = await originalFetch(...args);
      const url = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
      if (res.status === 401 && url.startsWith(API) && !url.includes('/api/auth/sso-login')) {
        expireSession();
      }
      return res;
    };
    return () => { window.fetch = originalFetch; };
  }, [expireSession]);

  return (
    <UserContext.Provider value={{ user, token, isAuthenticated: !!user && !!token, loggedOut, login, logout }}>
      {children}
    </UserContext.Provider>
  );
}
