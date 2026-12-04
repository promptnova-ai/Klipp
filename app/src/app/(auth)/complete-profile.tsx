import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { useRouter } from 'expo-router';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/auth-provider';
import { KlippMark } from '@/components/klipp-mark';
import { KlippTextField, PrimaryButton } from '@/components/ui-primitives';
import { KlippColors } from '@/lib/brand';
import type { Profile } from '@/lib/types';
import { supabase } from '../../../lib/supabase';

export default function CompleteProfileScreen() {
  const router = useRouter();
  const { session, profile, loading, refreshProfile } = useAuth();

  useEffect(() => {
    if (!loading && !session) router.replace('/(auth)/login');
  }, [loading, router, session]);

  if (loading || !session) {
    return <View style={styles.loading}><KlippMark size={48} /></View>;
  }

  return (
    <CompleteProfileForm
      key={`${session.user.id}:${profile?.full_name ?? ''}:${profile?.phone ?? ''}`}
      session={session}
      profile={profile}
      refreshProfile={refreshProfile}
    />
  );
}

type CompleteProfileFormProps = {
  session: Session;
  profile: Profile | null;
  refreshProfile: () => Promise<void>;
};

function CompleteProfileForm({ session, profile, refreshProfile }: CompleteProfileFormProps) {
  const router = useRouter();
  const metadata = session.user.user_metadata ?? {};
  const metadataName =
    typeof metadata.full_name === 'string'
      ? metadata.full_name
      : typeof metadata.name === 'string'
        ? metadata.name
        : '';
  const [fullName, setFullName] = useState(() => profile?.full_name?.trim() || metadataName);
  const [phone, setPhone] = useState(() => profile?.phone ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !session) router.replace('/(auth)/login');
  }, [loading, router, session]);

  async function handleSubmit() {
    setError(null);
    const normalizedName = fullName.trim().replace(/\\s+/g, ' ');
    const digits = phone.replace(/\\D/g, '');

    if (normalizedName.length < 2) {
      setError('Escribe tu nombre y apellido para continuar.');
      return;
    }
    if (digits.length < 10 || digits.length > 15) {
      setError('Introduce un teléfono válido con su código de país.');
      return;
    }
    if (!session) {
      setError('Tu sesión ha caducado. Inicia sesión de nuevo.');
      return;
    }

    const normalizedPhone = phone.trim().startsWith('+')
      ? `+${digits}`
      : digits.length === 10
        ? `+1${digits}`
        : `+${digits}`;

    setBusy(true);
    try {
      const { data: updatedProfile, error: updateError } = await supabase
        .from('profiles')
        .update({ full_name: normalizedName, phone: normalizedPhone })
        .eq('id', session.user.id)
        .select('id')
        .single();
      if (updateError) throw updateError;
      if (!updatedProfile) throw new Error('No pudimos verificar los datos guardados. Inténtalo de nuevo.');

      await refreshProfile();
      router.replace('/(client)');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos guardar tus datos. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  if (loading || !session) {
    return <View style={styles.loading}><KlippMark size={48} /></View>;
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <KlippMark size={48} />
            <Text style={styles.eyebrow}>UN ÚLTIMO PASO</Text>
            <Text style={styles.title}>Completa tu perfil</Text>
            <Text style={styles.subtitle}>
              Necesitamos estos datos para que los profesionales puedan identificar tu reserva y ponerse en contacto contigo.
            </Text>
            <View style={styles.account}>
              <Text style={styles.accountLabel}>CUENTA GOOGLE</Text>
              <Text style={styles.accountEmail}>{session.user.email ?? 'Correo verificado por Google'}</Text>
            </View>
            <KlippTextField
              label="Nombre completo"
              autoComplete="name"
              autoCapitalize="words"
              value={fullName}
              onChangeText={setFullName}
              placeholder="Tu nombre y apellido"
            />
            <KlippTextField
              label="Teléfono móvil"
              autoComplete="tel"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="phone-pad"
              value={phone}
              onChangeText={setPhone}
              placeholder="+1 809 555 1234"
              helperText="Incluye el prefijo internacional. Para números dominicanos de 10 dígitos añadiremos +1."
            />
            {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            <PrimaryButton
              title="Guardar y continuar"
              onPress={() => void handleSubmit()}
              loading={busy}
              disabled={busy || !fullName.trim() || !phone.trim()}
              style={styles.submit}
            />
            <Text style={styles.privacy}>Tus datos se utilizan para gestionar tus servicios en Klipp.</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: KlippColors.canvas },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: KlippColors.canvas },
  scrollContent: { flexGrow: 1, justifyContent: 'center', padding: 22 },
  card: { width: '100%', maxWidth: 480, alignSelf: 'center', gap: 16, padding: 26, borderWidth: 1, borderColor: KlippColors.border, borderRadius: 22, backgroundColor: KlippColors.white },
  eyebrow: { color: KlippColors.cobaltDark, fontSize: 10, fontWeight: '900', letterSpacing: 1.2, marginTop: 6 },
  title: { color: KlippColors.ink, fontSize: 29, lineHeight: 35, fontWeight: '900', letterSpacing: -0.6 },
  subtitle: { color: KlippColors.muted, fontSize: 14, lineHeight: 21, marginBottom: 3 },
  account: { gap: 4, padding: 13, borderRadius: 13, backgroundColor: KlippColors.surfaceBlue },
  accountLabel: { color: KlippColors.cobaltDark, fontSize: 9, fontWeight: '900', letterSpacing: 1 },
  accountEmail: { color: KlippColors.ink, fontSize: 13, fontWeight: '700' },
  error: { padding: 12, borderWidth: 1, borderColor: KlippColors.border, borderRadius: 12, backgroundColor: KlippColors.surfaceRose, color: KlippColors.danger, fontSize: 13, lineHeight: 19 },
  submit: { width: '100%', marginTop: 2 },
  privacy: { color: KlippColors.muted, fontSize: 10, lineHeight: 15, textAlign: 'center' },
});
