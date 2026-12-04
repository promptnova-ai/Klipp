import { Link, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/auth-provider';
import { KlippColors } from '@/lib/brand';
import { KlippMark } from '@/components/klipp-mark';
import { supabase } from '../../lib/supabase';

export function KlippLoginScreen() {
  const router = useRouter();
  const { session, signIn, authError } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (session) router.replace('/');
  }, [router, session]);

  async function handleSignIn() {
    setError(null);
    setNotice(null);
    if (!email.trim() || !password) {
      setError('Introduce tu correo y contraseña para continuar.');
      return;
    }
    setBusy(true);
    try {
      await signIn(email.trim(), password);
      router.replace('/');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos iniciar sesión. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePasswordReset() {
    setError(null);
    setNotice(null);
    if (!email.trim()) {
      setError('Escribe tu correo electrónico para enviarte el enlace de recuperación.');
      return;
    }
    setResetBusy(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim());
      if (resetError) throw resetError;
      setNotice('Si el correo está registrado, recibirás un enlace para restablecer tu contraseña.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos enviar el enlace. Inténtalo de nuevo.');
    } finally {
      setResetBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <View pointerEvents="none" style={styles.background}>
        <View style={styles.blueGlow} />
        <View style={styles.lilacGlow} />
        <View style={styles.bottomFade} />
      </View>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled">
          <View style={styles.container}>
            <View style={styles.brand} accessibilityLabel="Klipp">
              <KlippMark size={52} />
              <Text style={styles.wordmark}>Klipp</Text>
            </View>

            <View style={styles.card}>
              <View style={styles.heading}>
                <Text style={styles.title}>¡Qué bueno verte!</Text>
                <Text style={styles.subtitle}>Inicia sesión para continuar con Klipp</Text>
              </View>

              <View style={styles.fields}>
                <View style={styles.field}>
                  <Text style={styles.label}>Correo electrónico</Text>
                  <TextInput
                    accessibilityLabel="Correo electrónico"
                    autoCapitalize="none"
                    autoComplete="email"
                    autoCorrect={false}
                    keyboardType="email-address"
                    onChangeText={setEmail}
                    onSubmitEditing={() => undefined}
                    placeholder="nombre@correo.com"
                    placeholderTextColor={KlippColors.hint}
                    returnKeyType="next"
                    style={styles.input}
                    value={email}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={styles.label}>Contraseña</Text>
                  <View style={styles.passwordWrap}>
                    <TextInput
                      accessibilityLabel="Contraseña"
                      autoComplete="current-password"
                      onChangeText={setPassword}
                      onSubmitEditing={() => void handleSignIn()}
                      placeholder="Introduce tu contraseña"
                      placeholderTextColor={KlippColors.hint}
                      returnKeyType="go"
                      secureTextEntry={!showPassword}
                      style={[styles.input, styles.passwordInput]}
                      value={password}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      hitSlop={10}
                      onPress={() => setShowPassword((value) => !value)}
                      style={styles.visibilityButton}>
                      <SymbolView
                        name={showPassword
                          ? { ios: 'eye.slash', android: 'visibility_off', web: 'visibility_off' }
                          : { ios: 'eye', android: 'visibility', web: 'visibility' }}
                        tintColor={KlippColors.hint}
                        size={19}
                      />
                    </Pressable>
                  </View>
                </View>
              </View>

              <View style={styles.forgotRow}>
                <Pressable
                  accessibilityRole="button"
                  disabled={resetBusy}
                  onPress={() => void handlePasswordReset()}>
                  <Text style={styles.forgotText}>
                    {resetBusy ? 'Enviando…' : '¿Olvidaste tu contraseña?'}
                  </Text>
                </Pressable>
              </View>

              {(error || authError) && (
                <Text accessibilityRole="alert" style={styles.error}>
                  {error ?? authError}
                </Text>
              )}
              {notice && <Text accessibilityRole="status" style={styles.notice}>{notice}</Text>}

              <Pressable
                accessibilityRole="button"
                disabled={busy || resetBusy}
                onPress={() => void handleSignIn()}
                style={({ pressed }) => [
                  styles.submit,
                  (busy || resetBusy) && styles.submitDisabled,
                  pressed && !busy && styles.submitPressed,
                ]}>
                {busy
                  ? <ActivityIndicator color={KlippColors.navyDeep} />
                  : (
                    <>
                      <Text style={styles.submitText}>Iniciar sesión</Text>
                      <SymbolView
                        name={{ ios: 'arrow.right', android: 'arrow_forward', web: 'arrow_forward' }}
                        tintColor={KlippColors.navyDeep}
                        size={18}
                      />
                    </>
                  )}
              </Pressable>

              <View style={styles.signupRow}>
                <Text style={styles.signupText}>¿Todavía no tienes cuenta?</Text>
                <Link href="/(auth)/register" asChild>
                  <Text style={styles.signupLink}>Regístrate</Text>
                </Link>
              </View>
            </View>

           </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: KlippColors.canvas },
  background: { ...StyleSheet.absoluteFill, backgroundColor: KlippColors.canvas },
  blueGlow: { display: 'none' },
  lilacGlow: { display: 'none' },
  bottomFade: { display: 'none' },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingTop: 26,
    paddingBottom: 28,
  },
  container: { width: '100%', maxWidth: 430, alignSelf: 'center', alignItems: 'center', gap: 25 },
  brand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  wordmark: { color: KlippColors.navy, fontSize: 28, fontWeight: '900', letterSpacing: -1 },
  card: {
    width: '100%',
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 25,
    borderRadius: 20,
    backgroundColor: KlippColors.surface,
    borderWidth: 1,
    borderColor: KlippColors.border,
    shadowColor: KlippColors.navy,
    shadowOpacity: 0.08,
    shadowOffset: { width: 0, height: 12 },
    shadowRadius: 28,
    elevation: 3,
    gap: 23,
  },
  heading: { alignItems: 'center', gap: 8 },
  title: { color: KlippColors.navy, fontSize: 27, lineHeight: 34, fontWeight: '900', letterSpacing: -0.8 },
  subtitle: { color: KlippColors.muted, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  fields: { gap: 18 },
  field: { gap: 7 },
  label: { color: KlippColors.muted, fontSize: 12, fontWeight: '600' },
  input: {
    height: 47,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: 10,
    backgroundColor: KlippColors.input,
    color: KlippColors.navy,
    fontSize: 14,
    shadowColor: KlippColors.navy,
    shadowOpacity: 0.025,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 5,
  },
  passwordWrap: { position: 'relative', justifyContent: 'center' },
  passwordInput: { paddingRight: 45 },
  visibilityButton: { position: 'absolute', right: 13, height: 44, justifyContent: 'center' },
  forgotRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: -7 },
   forgotText: { color: KlippColors.blueDark, fontSize: 11, fontWeight: '700' },
  error: {
    padding: 11,
    borderWidth: 1,
    borderColor: KlippColors.border,
    borderRadius: 10,
    backgroundColor: KlippColors.surfaceRose,
    color: KlippColors.danger,
    fontSize: 12,
    lineHeight: 17,
  },
  notice: {
    padding: 11,
    borderWidth: 1,
    borderColor: KlippColors.surfaceTeal,
    borderRadius: 10,
    backgroundColor: KlippColors.surfaceTeal,
    color: KlippColors.success,
    fontSize: 12,
    lineHeight: 17,
  },
  submit: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: 10,
    backgroundColor: KlippColors.blueDark,
    shadowColor: KlippColors.blueDark,
    shadowOpacity: 0.2,
    shadowOffset: { width: 0, height: 5 },
    shadowRadius: 10,
    elevation: 2,
  },
  submitDisabled: { opacity: 0.65 },
  submitPressed: { opacity: 0.9, transform: [{ scale: 0.99 }] },
  submitText: { color: KlippColors.navyDeep, fontSize: 14, fontWeight: '800' },
  signupRow: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 6 },
  signupText: { color: KlippColors.muted, fontSize: 11 },
  signupLink: { color: KlippColors.blueDark, fontSize: 11, fontWeight: '800' },
 });
