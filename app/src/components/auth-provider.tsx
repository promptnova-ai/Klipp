import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { supabase } from '../../lib/supabase';
import type { Profile, UserRole } from '@/lib/types';
import { updateActiveProTrackingBookings } from '@/lib/pro-location-task';
import { unregisterPushDeviceAsync } from '@/lib/push-notifications';

if (Platform.OS === 'web') WebBrowser.maybeCompleteAuthSession();

const authCodeExchanges = new Map<string, Promise<void>>();

function exchangeAuthCodeOnce(code: string) {
  const existing = authCodeExchanges.get(code);
  if (existing) return existing;

  const exchange = supabase.auth.exchangeCodeForSession(code).then(({ error }) => {
    if (error) throw error;
  });
  authCodeExchanges.set(code, exchange);
  exchange.catch(() => authCodeExchanges.delete(code));
  return exchange;
}

type AuthContextValue = {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  profileError: string | null;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signUp: (email: string, password: string, fullName: string, role: UserRole, metadata?: Record<string, unknown>) => Promise<boolean>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      if (nextSession) setAuthError(null);
      setProfileError(null);
      setLoading(Boolean(nextSession));
      if (!nextSession) setProfile(null);
    });

    void supabase.auth.getSession().then(({ data: result, error }) => {
      if (!mounted) return;
      if (error) setProfileError(error.message);
      setSession(result.session);
      if (!result.session) setLoading(false);
    }, (cause: unknown) => {
      if (!mounted) return;
      setSession(null);
      setProfile(null);
      setProfileError(cause instanceof Error ? cause.message : 'No pudimos comprobar tu sesión. Comprueba tu conexión e inténtalo de nuevo.');
      setLoading(false);
    });

    return () => {
      mounted = false;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return;

    let mounted = true;
    const handledAuthCodes = new Set<string>();
    async function handleAuthUrl(url: string) {
      const code = Linking.parse(url).queryParams?.code;
      if (typeof code !== 'string' || handledAuthCodes.has(code)) return;
      handledAuthCodes.add(code);

      try {
        await exchangeAuthCodeOnce(code);
      } catch (cause) {
        if (mounted) {
          setAuthError(cause instanceof Error ? cause.message : 'No pudimos confirmar tu cuenta.');
        }
      }
    }

    const subscription = Linking.addEventListener('url', ({ url }) => {
      void handleAuthUrl(url);
    });
    void Linking.getInitialURL()
      .then((url) => {
        if (url) return handleAuthUrl(url);
      })
      .catch((cause: unknown) => {
        if (mounted) {
          setAuthError(cause instanceof Error ? cause.message : 'No pudimos confirmar tu cuenta.');
        }
      });

    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    void Promise.resolve().then(async () => {
      if (!mounted) return;
      if (!session) {
        setProfile(null);
        setProfileError(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, role, full_name, phone, avatar_url, created_at')
          .eq('id', session.user.id)
          .single();
        if (!mounted) return;
        setProfile(data as Profile | null);
        setProfileError(error?.message ?? null);
      } catch (cause) {
        if (!mounted) return;
        setProfile(null);
        setProfileError(cause instanceof Error ? cause.message : 'No pudimos cargar tu perfil.');
      } finally {
        if (mounted) setLoading(false);
      }
    });
    return () => { mounted = false; };
  }, [session]);

  async function signIn(email: string, password: string) {
    setAuthError(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }

  async function signInWithGoogle() {
    setAuthError(null);
    const redirectTo =
      Platform.OS === 'web' && typeof window !== 'undefined'
        ? `${window.location.origin}/`
        : 'klipp://auth/callback';

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        skipBrowserRedirect: Platform.OS !== 'web',
        queryParams: { prompt: 'select_account' },
      },
    });
    if (error) throw error;

    if (Platform.OS === 'web') return;
    if (!data.url) throw new Error('Google no devolvió una dirección de acceso válida.');

    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type !== 'success') return;

    const callbackUrl = new URL(result.url);
    const callbackError =
      callbackUrl.searchParams.get('error_description') ??
      callbackUrl.searchParams.get('error');
    if (callbackError) throw new Error(callbackError);

    const code = callbackUrl.searchParams.get('code');
    if (!code) throw new Error('No pudimos confirmar el acceso con Google. Inténtalo de nuevo.');
    await exchangeAuthCodeOnce(code);
  }

  async function signUp(
    email: string,
    password: string,
    fullName: string,
    role: UserRole,
    metadata: Record<string, unknown> = {},
  ) {
    setAuthError(null);
    const emailRedirectTo =
      Platform.OS === 'web' && typeof window !== 'undefined'
        ? window.location.origin
        : Linking.createURL('/');
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { ...metadata, role, full_name: fullName }, emailRedirectTo },
    });
    if (error) throw error;
    return Boolean(data.session);
  }

  async function signOut() {
    if (session?.user.id) {
      try {
        await unregisterPushDeviceAsync(session.user.id);
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : 'No pudimos desactivar este dispositivo para las notificaciones.';
        setAuthError(message);
        throw cause;
      }
    }
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    if (Platform.OS !== 'web') {
      try {
        await updateActiveProTrackingBookings([]);
      } catch (cause) {
        setAuthError(cause instanceof Error ? cause.message : 'No pudimos detener el seguimiento de ubicación.');
      }
    }
  }

  async function refreshProfile() {
    if (!session) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, role, full_name, phone, avatar_url, created_at')
        .eq('id', session.user.id)
        .single();
      setProfile(data as Profile | null);
      setProfileError(error?.message ?? null);
    } catch (cause) {
      setProfile(null);
      setProfileError(cause instanceof Error ? cause.message : 'No pudimos actualizar tu perfil.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        loading,
        profileError,
        authError,
        signIn,
        signInWithGoogle,
        signUp,
        signOut,
        refreshProfile,
      }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return context;
}