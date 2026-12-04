import { useState } from 'react';
import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { BrandScreenHeader } from '@/components/brand-screen-header';
import {
  KlippConfirmDialog,
  PrimaryButton,
  SectionHeading,
  StatusPill,
  SurfaceCard,
} from '@/components/ui-primitives';
import { useAuth } from '@/components/auth-provider';
import { KlippColors, RoleThemes, type KlippRole } from '@/lib/brand';

export function AccountPanel({ roleLabel }: { roleLabel: string }) {
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const role: KlippRole = profile?.role === 'pro' ? 'pro' : profile?.role === 'admin' ? 'admin' : 'client';
  const theme = RoleThemes[role];
  const displayName = profile?.full_name?.trim() || 'Usuario de Klipp';
  const initial = displayName.slice(0, 1).toUpperCase() || 'K';
  const roleTone = role === 'pro' ? 'pro' : role === 'admin' ? 'admin' : 'info';

  async function confirmSignOutNow() {
    if (signingOut) return;
    setSigningOut(true);
    setError(null);
    try {
      await signOut();
      setConfirmSignOut(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos cerrar tu sesión. Inténtalo de nuevo.');
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <>
      <ScrollView contentContainerStyle={styles.page}>
        <BrandScreenHeader
          role={role}
          eyebrow="TU CUENTA"
          title="Mi cuenta"
          subtitle="Consulta los datos básicos y gestiona el acceso a Klipp."
        />

        <SurfaceCard variant="raised" style={styles.profileCard}>
          <View style={styles.profileRow}>
            <View style={[styles.avatar, { backgroundColor: theme.accentSoft }]}>
              <Text style={[styles.avatarText, { color: theme.accentStrong }]}>{initial}</Text>
            </View>
            <View style={styles.identity}>
              <Text style={styles.profileName}>{displayName}</Text>
              <Text style={styles.profileCaption}>Cuenta de Klipp</Text>
              <StatusPill label={roleLabel} tone={roleTone} />
            </View>
          </View>
        </SurfaceCard>

        <SurfaceCard style={styles.detailsCard}>
          <SectionHeading
            title="Datos de tu cuenta"
            subtitle="Información asociada al perfil que utiliza esta sesión."
          />
          <View style={styles.detailRow}>
            <Text style={styles.label}>Nombre</Text>
            <Text style={styles.value}>{displayName}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.label}>Tipo de cuenta</Text>
            <Text style={styles.value}>{roleLabel}</Text>
          </View>
        </SurfaceCard>

        <SurfaceCard style={styles.securityCard}>
          <Text style={styles.securityTitle}>¿Necesitas ayuda?</Text>
          <Text style={styles.securityBody}>Resuelve dudas habituales con el asistente de Klipp o continúa con el equipo de soporte.</Text>
          <PrimaryButton title="Abrir Centro de ayuda" variant="secondary" onPress={() => router.push("/support")} />
        </SurfaceCard>

        <SurfaceCard variant="muted" style={styles.securityCard}>
          <Text style={styles.securityTitle}>Seguridad y acceso</Text>
          <Text style={styles.securityBody}>
            Cierra tu sesión cuando termines de utilizar Klipp en un dispositivo compartido.
          </Text>
        </SurfaceCard>

        {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <PrimaryButton
          title="Cerrar sesión"
          variant="danger"
          onPress={() => setConfirmSignOut(true)}
          style={styles.signOut}
        />
      </ScrollView>

      <KlippConfirmDialog
        visible={confirmSignOut}
        title="¿Quieres cerrar sesión?"
        description="Tendrás que volver a iniciar sesión para consultar tus reservas y servicios."
        cancelLabel="Seguir en Klipp"
        confirmLabel={signingOut ? 'Cerrando sesión…' : 'Cerrar sesión'}
        busy={signingOut}
        onCancel={() => { if (!signingOut) setConfirmSignOut(false); }}
        onConfirm={() => void confirmSignOutNow()}
      />
    </>
  );
}

const styles = StyleSheet.create({
  page: {
    width: '100%',
    maxWidth: 820,
    alignSelf: 'center',
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 52,
    gap: 18,
    backgroundColor: KlippColors.canvas,
  },
  profileCard: { padding: 22 },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 15 },
  avatar: { width: 64, height: 64, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 26, fontWeight: '900' },
  identity: { flex: 1, alignItems: 'flex-start', gap: 5 },
  profileName: { color: KlippColors.navy, fontSize: 20, lineHeight: 26, fontWeight: '900' },
  profileCaption: { color: KlippColors.muted, fontSize: 12, lineHeight: 17 },
  detailsCard: { gap: 16 },
  detailRow: { paddingTop: 13, borderTopWidth: 1, borderTopColor: KlippColors.border, gap: 5 },
  label: { color: KlippColors.muted, fontSize: 11, fontWeight: '800', letterSpacing: 0.25 },
  value: { color: KlippColors.navy, fontSize: 15, lineHeight: 21, fontWeight: '700' },
  securityCard: { gap: 6 },
  securityTitle: { color: KlippColors.navy, fontSize: 14, fontWeight: '900' },
  securityBody: { color: KlippColors.muted, fontSize: 12, lineHeight: 18 },
  signOut: { width: '100%', marginTop: 3 },
  error: { color: KlippColors.danger, fontSize: 12, lineHeight: 18, fontWeight: '700' },
});
