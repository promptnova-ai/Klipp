import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/components/auth-provider';
import { BrandScreenHeader } from '@/components/brand-screen-header';
import { KlippColors, type KlippRole } from '@/lib/brand';

export function AccountPanel({ roleLabel }: { roleLabel: string }) {
  const { profile, signOut } = useAuth();
  const role: KlippRole = profile?.role === 'pro' ? 'pro' : profile?.role === 'admin' ? 'admin' : 'client';

  return (
    <View style={styles.screen}>
      <BrandScreenHeader role={role} eyebrow="TU CUENTA" title="Mi cuenta" inset />
      <View style={styles.details}>
        <Text style={styles.label}>Nombre</Text>
        <Text style={styles.value}>{profile?.full_name || 'Sin nombre'}</Text>
        <Text style={styles.label}>Tipo de cuenta</Text>
        <Text style={styles.value}>{roleLabel}</Text>
      </View>
      <Pressable accessibilityRole="button" onPress={() => void signOut()} style={({ pressed }) => [styles.signOut, pressed && styles.pressed]}>
        <Text style={styles.signOutText}>Cerrar sesión</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: KlippColors.canvas },
  details: { width: '100%', maxWidth: 720, alignSelf: 'center', marginTop: 16, paddingHorizontal: 24, backgroundColor: KlippColors.white, borderWidth: 1, borderColor: KlippColors.border, borderRadius: 24, padding: 24, gap: 8 },
  label: { color: KlippColors.muted, fontSize: 12, fontWeight: '700', marginTop: 6 },
  value: { color: KlippColors.navy, fontSize: 16 },
  signOut: { width: '100%', maxWidth: 720, alignSelf: 'center', marginHorizontal: 22, minHeight: 52, borderWidth: 1, borderColor: KlippColors.surfaceRose, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginTop: 20, backgroundColor: KlippColors.white },
  signOutText: { color: KlippColors.danger, fontWeight: '700', fontSize: 15 },
  pressed: { opacity: 0.75 },
});