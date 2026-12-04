import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { PrimaryButton } from '@/components/ui-primitives';

import { useAuth } from '@/components/auth-provider';
import { KlippMark } from '@/components/klipp-mark';
import { KlippColors } from '@/lib/brand';

export default function HomeScreen() {
  const router = useRouter();
  const { session, profile, loading, profileError, refreshProfile } = useAuth();

  useEffect(() => {
    if (loading) return;
    if (!session) {
      router.replace('/(auth)/login');
      return;
    }
    if (profileError || !profile) return;
    if (profile.role === 'client') {
      const linkedProviders = session.user.app_metadata?.providers;
      const isGoogleAccount =
        session.user.app_metadata?.provider === 'google' ||
        (Array.isArray(linkedProviders) && linkedProviders.includes('google'));
      const needsContactDetails = !profile.full_name?.trim() || !profile.phone?.trim();
      if (isGoogleAccount && needsContactDetails) {
        router.replace('/(auth)/complete-profile');
      } else {
        router.replace('/(client)');
      }
    } else if (profile.role === 'pro') router.replace('/(pro)');
    else router.replace('/admin');
  }, [loading, session, profile, profileError, router]);

  if (loading || (session && !profileError && !profile)) {
    return (
      <View style={styles.centered}>
        <KlippMark size={54} />
        <ActivityIndicator color={KlippColors.blueDark} />
        <Text style={styles.message}>Cargando tu cuenta...</Text>
      </View>
    );
  }

  if (profileError || !profile) {
    return (
      <View style={styles.centered}>
        <KlippMark size={48} />
        <Text style={styles.title}>No pudimos cargar tu perfil</Text>
        <Text style={styles.message}>{profileError ?? 'Intenta de nuevo en unos segundos.'}</Text>
        <PrimaryButton title="Reintentar" onPress={() => void refreshProfile()} style={styles.retry} />
      </View>
    );
  }

  return (
    <View style={styles.centered}>
      <ActivityIndicator color={KlippColors.tealDark} />
      <Text style={styles.message}>Abriendo tu espacio...</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 28,
    backgroundColor: KlippColors.canvas,
  },
  message: { color: KlippColors.muted, fontSize: 15, textAlign: 'center' },
  title: { color: KlippColors.navy, fontSize: 22, fontWeight: '700', textAlign: 'center' },
  retry: { minWidth: 180, marginTop: 4 },
});
