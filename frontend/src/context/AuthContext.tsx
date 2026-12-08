import React, { createContext, useContext, useState, useEffect } from 'react';
import { api } from '../services/api';
import { neonAuthClient, getFreshNeonToken } from '../lib/neonAuth';

export interface User {
  id: string;
  email: string;
  role: 'STUDENT' | 'COMPANY' | 'TNP' | 'MENTOR' | 'ADMIN';
  profile?: any;
  studentProfile?: any;
  companyProfile?: any;
  mentorProfile?: any;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  login: (token: string, user: User) => void;
  logout: () => void;
  loading: boolean;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(localStorage.getItem('token'));
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = async () => {
    let activeToken = localStorage.getItem('token') || token;

    if (!activeToken && neonAuthClient) {
      try {
        const { data: session } = await neonAuthClient.getSession();
        if (session?.user) {
          const freshToken = await getFreshNeonToken();
          if (freshToken) {
            localStorage.setItem('token', freshToken);
            activeToken = freshToken;
            setToken(freshToken);
            const syncRes = await api.post(
              '/auth/neon-session',
              {},
              { headers: { Authorization: `Bearer ${freshToken}` } }
            );
            if (syncRes.data?.success) {
              setUser(syncRes.data.data.user);
              setLoading(false);
              return;
            }
          }
        }
      } catch (e) {
        console.error('Failed to restore Neon Auth session:', e);
      }
    }

    if (!activeToken) {
      setUser(null);
      setLoading(false);
      return;
    }

    try {
      const res = await api.get('/auth/me');
      if (res.data.success) {
        setUser(res.data.data);
      }
    } catch (e: any) {
      console.error('Failed to fetch current user:', e);
      const status = e?.response?.status;
      if (status === 401 || status === 403 || status === 404) {
        localStorage.removeItem('token');
        setToken(null);
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshUser();
  }, [token]);

  const login = (newToken: string, newUser: User) => {
    localStorage.setItem('token', newToken);
    setToken(newToken);
    setUser(newUser);
  };

  const logout = () => {
    localStorage.removeItem('token');
    setToken(null);
    setUser(null);
    if (neonAuthClient) {
      neonAuthClient.signOut().catch(() => {});
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, login, logout, loading, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};
