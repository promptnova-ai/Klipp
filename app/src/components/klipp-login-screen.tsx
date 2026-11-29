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
      <StatusBar style="dark" />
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
            <View style={styles.brand}>
              <View style={styles.brandMark}>
                <Text style={styles.brandMarkText}>K</Text>
              </View>
              <Text style={styles.brandName}>klipp</Text>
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
                    placeholderTextColor="#8A91A3"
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
                      placeholderTextColor="#8A91A3"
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
                        tintColor="#8993A5"
                        size={19}
                      />
                    </Pressable>
                  </View>
                </View>
              </View>

              <View style={styles.forgotRow}>
                <View style={styles.keepSession}>
                  <SymbolView
                    name={{ ios: 'lock.fill', android: 'lock', web: 'lock' }}
                    tintColor={KlippColors.teal}
                    size={13}
                  />
                  <Text style={styles.keepSessionText}>Acceso seguro</Text>
                </View>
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
                  ? <ActivityIndicator color="#FFFFFF" />
                  : (
                    <>
                      <Text style={styles.submitText}>Iniciar sesión</Text>
                      <SymbolView
                        name={{ ios: 'arrow.right', android: 'arrow_forward', web: 'arrow_forward' }}
                        tintColor="#FFFFFF"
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

            <View style={styles.footer}>
              <SymbolView
                name={{ ios: 'shield.lefthalf.filled', android: 'verified_user', web: 'verified_user' }}
                tintColor="#64748B"
                size={14}
              />
              <Text style={styles.footerText}>Tus datos están protegidos por Klipp</Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: '#F8FAFF' },
  background: { ...StyleSheet.absoluteFillObject, overflow: 'hidden' },
  blueGlow: {
    position: 'absolute',
    width: 430,
    height: 430,
    borderRadius: 215,
    top: -225,
    left: -155,
    backgroundColor: '#B9D7FF',
    opacity: 0.9,
  },
  lilacGlow: {
    position: 'absolute',
    width: 410,
    height: 410,
    borderRadius: 205,
    top: -170,
    right: -210,
    backgroundColor: '#D8C8FF',
    opacity: 0.75,
  },
  bottomFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '48%',
    backgroundColor: '#FFFFFF',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingTop: 26,
    paddingBottom: 28,
  },
  container: { width: '100%', maxWidth: 430, alignSelf: 'center', alignItems: 'center', gap: 25 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandMark: {
    width: 27,
    height: 27,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: KlippColors.blue,
  },
  brandMarkText: { color: '#FFFFFF', fontSize: 17, fontWeight: '900' },
  brandName: { color: '#17213B', fontSize: 21, fontWeight: '900', letterSpacing: -0.8 },
  card: {
    width: '100%',
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 25,
    borderRadius: 25,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: 'rgba(230,235,246,0.9)',
    shadowColor: '#34466F',
    shadowOpacity: 0.08,
    shadowOffset: { width: 0, height: 12 },
    shadowRadius: 28,
    elevation: 3,
    gap: 23,
  },
  heading: { alignItems: 'center', gap: 8 },
  title: { color: '#18213B', fontSize: 27, lineHeight: 34, fontWeight: '900', letterSpacing: -0.8 },
  subtitle: { color: '#6E7483', fontSize: 12, lineHeight: 18, textAlign: 'center' },
  fields: { gap: 18 },
  field: { gap: 7 },
  label: { color: '#626B7C', fontSize: 12, fontWeight: '600' },
  input: {
    height: 47,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: '#E8ECF4',
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    color: '#18213B',
    fontSize: 14,
    shadowColor: '#17213A',
    shadowOpacity: 0.025,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 5,
  },
  passwordWrap: { position: 'relative', justifyContent: 'center' },
  passwordInput: { paddingRight: 45 },
  visibilityButton: { position: 'absolute', right: 13, height: 44, justifyContent: 'center' },
  forgotRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: -7 },
  keepSession: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  keepSessionText: { color: '#737B8A', fontSize: 11 },
  forgotText: { color: KlippColors.blue, fontSize: 11, fontWeight: '700' },
  error: {
    padding: 11,
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    backgroundColor: '#FEF2F2',
    color: KlippColors.danger,
    fontSize: 12,
    lineHeight: 17,
  },
  notice: {
    padding: 11,
    borderWidth: 1,
    borderColor: '#B7E4D1',
    borderRadius: 10,
    backgroundColor: '#ECFDF5',
    color: '#067647',
    fontSize: 12,
    lineHeight: 17,
  },
  submit: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: 13,
    backgroundColor: KlippColors.blue,
    shadowColor: KlippColors.blue,
    shadowOpacity: 0.2,
    shadowOffset: { width: 0, height: 5 },
    shadowRadius: 10,
    elevation: 2,
  },
  submitDisabled: { opacity: 0.65 },
  submitPressed: { opacity: 0.9, transform: [{ scale: 0.99 }] },
  submitText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  signupRow: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 6 },
  signupText: { color: '#707888', fontSize: 11 },
  signupLink: { color: KlippColors.blue, fontSize: 11, fontWeight: '800' },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  footerText: { color: '#737D8D', fontSize: 10 },
});
