import { useState } from 'react';
import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import type { ReactNode } from 'react';

import { useAuth } from '@/components/auth-provider';
import { PrimaryButton } from '@/components/ui-primitives';
import { KlippMark } from '@/components/klipp-mark';
import { KlippColors } from '@/lib/brand';
import type { UserRole } from '@/lib/types';

export function RoleGuard({ role, children }: { role: UserRole; children: ReactNode }) {
  const { session, profile, loading, profileError, refreshProfile, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError(null);
    try {
      await signOut();
    } catch (cause) {
      setSignOutError(cause instanceof Error ? cause.message : 'No pudimos cerrar tu sesión.');
    } finally {
      setSigningOut(false);
    }
  }

  if (loading) {
    return (
      <View style={styles.centered}>
        <KlippMark size={48} />
        <ActivityIndicator color={KlippColors.blueDark} />
        <Text style={styles.message}>Cargando tu cuenta...</Text>
      </View>
    );
  }

  if (!session) return <Redirect href="/(auth)/login" />;
  if (profile?.role && profile.role !== role) {
    return <Redirect href={profile.role === 'pro' ? '/(pro)' : profile.role === 'client' ? '/(client)' : '/'} />;
  }

  if (!profile) {
    return (
      <View style={styles.centered}>
        <KlippMark size={48} />
        <Text style={styles.title}>No pudimos cargar tu perfil</Text>
        <Text style={styles.message}>{profileError ?? 'Intenta de nuevo en unos segundos.'}</Text>
        {signOutError && <Text accessibilityRole="alert" style={styles.error}>{signOutError}</Text>}
        <PrimaryButton title="Reintentar" onPress={() => void refreshProfile()} style={styles.action} />
        <PrimaryButton
          title={signingOut ? 'Cerrando sesión…' : 'Cerrar sesión'}
          variant="quiet"
          loading={signingOut}
          disabled={signingOut}
          onPress={() => void handleSignOut()}
          style={styles.action}
        />
      </View>
    );
  }

  return <>{children}</>;
}

const styles = StyleSheet.create({
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 12, backgroundColor: KlippColors.canvas },
  title: { color: KlippColors.navy, fontSize: 20, fontWeight: '700', textAlign: 'center' },
  message: { color: KlippColors.muted, fontSize: 14, textAlign: 'center' },
  action: { width: '100%', maxWidth: 280 },
  error: { color: KlippColors.danger, fontSize: 13, textAlign: 'center' },
});