import { Redirect } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ReactNode } from 'react';

import { useAuth } from '@/components/auth-provider';
import { KlippMark } from '@/components/klipp-mark';
import { KlippColors } from '@/lib/brand';
import type { ExtractRole } from '@/lib/types';

export function RoleGuard({ role, children }: { role: ExtractRole; children: ReactNode }) {
  const { session, profile, loading, profileError, refreshProfile, signOut } = useAuth();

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
        <Pressable onPress={() => void refreshProfile()} style={styles.button}>
          <Text style={styles.buttonText}>Reintentar</Text>
        </Pressable>
        <Pressable onPress={() => void signOut()} style={styles.link}>
          <Text style={styles.linkText}>Cerrar sesión</Text>
        </Pressable>
      </View>
    );
  }

  return <>{children}</>;
}

const styles = StyleSheet.create({
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 12, backgroundColor: KlippColors.canvas },
  title: { color: KlippColors.navy, fontSize: 20, fontWeight: '700', textAlign: 'center' },
  message: { color: KlippColors.muted, fontSize: 14, textAlign: 'center' },
  button: { paddingHorizontal: 20, paddingVertical: 12, borderRadius: 7, backgroundColor: KlippColors.blueDark },
  buttonText: { color: '#fff', fontWeight: '700' },
  link: { padding: 10 },
  linkText: { color: KlippColors.blueDark, fontWeight: '700' },
});