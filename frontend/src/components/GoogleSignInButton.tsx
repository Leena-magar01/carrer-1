import React, { useState } from 'react';
import { useGoogleLogin } from '@react-oauth/google';
import { api } from '../services/api';
import { useAuth, User } from '../context/AuthContext';
import { GOOGLE_CLIENT_ID } from '../config/auth';

const GoogleIcon = () => (
  <svg width="16" height="16" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

interface GoogleSignInButtonProps {
  role: string;
  onSuccess?: (token: string, user: User) => void;
  onError: (msg: string) => void;
  label?: string;
  loadingLabel?: string;
  compact?: boolean;
}

export const GoogleSignInButton: React.FC<GoogleSignInButtonProps> = ({
  role,
  onSuccess,
  onError,
  label = 'Continue with Google',
  loadingLabel = 'Signing in with Google...',
  compact = false,
}) => {
  const { login } = useAuth();
  const [loading, setLoading] = useState(false);

  const googleLogin = useGoogleLogin({
    onSuccess: async (tokenResponse) => {
      setLoading(true);
      try {
        if (!tokenResponse?.access_token) {
          throw new Error('No access token returned by Google.');
        }

        const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: `Bearer ${tokenResponse.access_token}` },
        });
        if (!userInfoRes.ok) {
          throw new Error('Could not retrieve your Google profile.');
        }

        const userInfo = await userInfoRes.json();
        if (!userInfo?.email) {
          throw new Error('Google account email is unavailable.');
        }

        const res = await api.post('/auth/google', {
          accessToken: tokenResponse.access_token,
          email: userInfo.email,
          name: userInfo.name,
          googleId: userInfo.sub,
          picture: userInfo.picture,
          role,
        });

        if (res.data?.success && res.data?.data?.token) {
          if (onSuccess) {
            onSuccess(res.data.data.token, res.data.data.user);
          } else {
            login(res.data.data.token, res.data.data.user);
          }
        } else {
          onError(res.data?.error?.message || 'Google sign-in failed. Please try again.');
        }
      } catch (err: any) {
        const msg =
          err?.response?.data?.error?.message ||
          err?.message ||
          'Google sign-in failed. Please try again.';
        onError(msg);
      } finally {
        setLoading(false);
      }
    },
    onError: (err: any) => {
      setLoading(false);
      onError(err?.error_description || 'Google sign-in failed. Please try again.');
    },
    onNonOAuthError: (err: any) => {
      setLoading(false);
      if (err?.type === 'popup_failed_to_open') {
        onError('Google sign-in popup was blocked by your browser. Please allow popups and try again.');
      } else if (err?.type === 'popup_closed') {
        onError('Google sign-in was cancelled.');
      } else {
        onError('Google sign-in could not be completed. Please try again.');
      }
    },
  });

  const handleClick = () => {
    onError('');
    if (!GOOGLE_CLIENT_ID) {
      onError('Google Sign-In is not configured.');
      return;
    }
    try {
      setLoading(true);
      googleLogin();
    } catch {
      setLoading(false);
      onError('Google Sign-In is unavailable right now. Please try email sign-in or refresh the page.');
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={loading}
      className={`w-full flex items-center justify-center gap-2.5 border border-[#D8E2E6] rounded-lg bg-white hover:bg-[#F8FAFC] hover:border-[#66A3BF] text-[#243447] text-xs font-medium transition-all shadow-sm disabled:opacity-60 disabled:cursor-not-allowed ${
        compact ? 'px-3 py-2' : 'px-4 py-2.5'
      }`}
    >
      <GoogleIcon />
      <span>{loading ? loadingLabel : label}</span>
    </button>
  );
};
