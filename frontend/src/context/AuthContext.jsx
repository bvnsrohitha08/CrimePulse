import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { AuthContext } from './authContextInstance';
import {
  loginUser,
  registerUser,
  getCurrentUser,
  setUnauthorizedSessionHandler,
} from '../services/apiService';
import { getToken, setToken as persistToken, clearToken } from '../services/tokenService';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setTokenState] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const navigate = useNavigate();
  const location = useLocation();
  const sessionExpiredInFlightRef = useRef(false);

  const logout = useCallback(() => {
    clearToken();
    setTokenState(null);
    setUser(null);
  }, []);

  // Centralized, deduplicated handler for genuine user-session 401 expiry
  const handleSessionExpired = useCallback(() => {
    if (sessionExpiredInFlightRef.current) return;
    sessionExpiredInFlightRef.current = true;

    clearToken();
    setTokenState(null);
    setUser(null);

    if (location.pathname !== '/login' && location.pathname !== '/register') {
      navigate('/login', {
        replace: true,
        state: {
          from: location,
          message: 'Your session has expired. Please sign in again to continue.',
        },
      });
    }
  }, [navigate, location]);

  useEffect(() => {
    setUnauthorizedSessionHandler(handleSessionExpired);
    return () => {
      setUnauthorizedSessionHandler(null);
    };
  }, [handleSessionExpired]);

  // Restore and validate session on initial application load
  useEffect(() => {
    let isMounted = true;

    async function restoreSession() {
      const storedToken = getToken();
      if (!storedToken) {
        if (isMounted) setIsLoading(false);
        return;
      }

      try {
        // Query backend GET /api/auth/me as the single source of truth
        const response = await getCurrentUser(storedToken);
        if (isMounted) {
          if (response && response.user) {
            sessionExpiredInFlightRef.current = false;
            setUser(response.user);
            setTokenState(storedToken);
          } else {
            clearToken();
            setUser(null);
            setTokenState(null);
          }
        }
      } catch (err) {
        // Clear stored token only on genuine auth rejection (401); preserve on transient 503/network
        if (err && err.status === 401) {
          clearToken();
        }
        if (isMounted) {
          setUser(null);
          setTokenState(null);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    restoreSession();
    return () => {
      isMounted = false;
    };
  }, []);

  const login = useCallback(async ({ email, password }) => {
    const result = await loginUser({ email, password });
    if (result && result.token && result.user) {
      sessionExpiredInFlightRef.current = false;
      persistToken(result.token);
      setTokenState(result.token);
      setUser(result.user);
      return result;
    }
    throw new Error('Malformed login response received from server.');
  }, []);

  const register = useCallback(async ({ name, email, password }) => {
    const result = await registerUser({ name, email, password });
    if (result && result.token && result.user) {
      sessionExpiredInFlightRef.current = false;
      persistToken(result.token);
      setTokenState(result.token);
      setUser(result.user);
      return result;
    }
    throw new Error('Malformed registration response received from server.');
  }, []);

  const value = {
    user,
    token,
    isAuthenticated: Boolean(token && user),
    isLoading,
    login,
    register,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
