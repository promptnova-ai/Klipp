import { Link, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/auth-provider';
import { KlippTextField, MotionPressable, PrimaryButton, ScreenEntrance } from '@/components/ui-primitives';
import { KlippMark } from '@/components/klipp-mark';
import { KlippColors } from '@/lib/brand';
import type { ExtractRole } from '@/lib/types';
import { supabase } from '../../lib/supabase';

type AuthScreenProps = { mode: 'login' | 'register' };

const serviceHighlights = [
  {
    title: 'Profesionales verificados',
    detail: 'Perfiles revisados antes de trabajar.',
    icon: { ios: 'checkmark.seal.fill', android: 'verified', web: 'verified' },
  },
  {
    title: 'Tarifas claras',
    detail: 'Conoces el precio antes de pagar.',
    icon: { ios: 'tag.fill', android: 'sell', web: 'sell' },
  },
  {
    title: 'Seguimiento en vivo',
    detail: 'Sigue la llegada del profesional.',
    icon: { ios: 'location.fill', android: 'location_on', web: 'place' },
  },
] as const;

function AuthShowcase({ compact }: { compact: boolean }) {
  return (
    <View style={[styles.showcase, compact && styles.showcaseCompact]}>
      <View style={styles.showcaseCopy}>
        <View style={styles.showcaseBrandLine}>
          <KlippMark size={34} />
          <Text style={styles.showcaseWordmark}>Klipp</Text>
          <Text style={styles.showcaseRegion}>SANTO DOMINGO · RD</Text>
        </View>
        <Text style={styles.showcaseKicker}>SERVICIOS A DOMICILIO</Text>
        <Text style={styles.showcaseTitle}>Tu día, más fácil. Tu servicio, en buenas manos.</Text>
        <Text style={styles.showcaseDescription}>
          Encuentra profesionales para limpieza, barbería, peluquería, estética, vehículos y mantenimiento.
        </Text>
        <View style={styles.showcaseHighlights}>
          {serviceHighlights.map((item) => (
            <View key={item.title} style={styles.showcaseHighlight}>
              <View style={styles.showcaseHighlightIcon}>
                <SymbolView name={item.icon} tintColor={KlippColors.teal} size={18} />
              </View>
              <View style={styles.showcaseHighlightCopy}>
                <Text style={styles.showcaseHighlightTitle}>{item.title}</Text>
                <Text style={styles.showcaseHighlightDetail}>{item.detail}</Text>
              </View>
            </View>
          ))}
        </View>
      </View>
      {!compact && (
        <View style={styles.bookingPreview}>
          <View style={styles.previewHeader}>
            <Text style={styles.previewEyebrow}>ASÍ FUNCIONA</Text>
            <View style={styles.previewLive}><View style={styles.previewLiveDot} /><Text style={styles.previewLiveText}>EN VIVO</Text></View>
          </View>
          <View style={styles.previewService}>
            <View style={styles.previewServiceIcon}>
              <SymbolView name={{ ios: 'scissors', android: 'content_cut', web: 'content_cut' }} tintColor={KlippColors.blue} size={23} />
            </View>
            <View style={styles.previewServiceCopy}>
              <Text style={styles.previewServiceTitle}>Barbería a domicilio</Text>
              <Text style={styles.previewServiceDetail}>Ejemplo de una reserva</Text>
            </View>
          </View>
          <View style={styles.previewDivider} />
          <Text style={styles.previewSectionTitle}>Tu servicio, paso a paso</Text>
          <View style={styles.previewTimeline}>
            <View style={styles.previewTimelineRail}>
              <View style={styles.previewTimelineDot} />
              <View style={styles.previewTimelineLine} />
              <View style={[styles.previewTimelineDot, styles.previewTimelineDotActive]} />
            </View>
            <View style={styles.previewTimelineCopy}>
              <Text style={styles.previewTimelineTitle}>Profesional asignado</Text>
              <Text style={styles.previewTimelineDetail}>Precio confirmado antes del pago</Text>
              <Text style={styles.previewTimelineTitle}>En camino</Text>
              <Text style={styles.previewTimelineDetail}>Ubicación y ETA actualizadas</Text>
            </View>
          </View>
          <View style={styles.previewFooter}>
            <SymbolView name={{ ios: 'shield.lefthalf.filled', android: 'verified_user', web: 'verified_user' }} tintColor={KlippColors.teal} size={15} />
            <Text style={styles.previewFooterText}>Todo desde la app Klipp</Text>
          </View>
        </View>
      )}
    </View>
  );
}

export function AuthScreen({ mode }: AuthScreenProps) {
  const isRegister = mode === 'register';
  const { width } = useWindowDimensions();
  const wide = width >= 1024;
  const router = useRouter();
  const { session, signIn, signInWithGoogle, signUp, authError } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<ExtractRole>('client');
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (session) router.replace('/');
  }, [router, session]);

  async function handleGoogleSignIn() {
    setError(null);
    setNotice(null);
    setGoogleBusy(true);
    try {
      await signInWithGoogle();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos conectar con Google. Inténtalo de nuevo.');
    } finally {
      setGoogleBusy(false);
    }
  }

  async function handlePasswordReset() {
    setError(null);
    setNotice(null);
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Escribe un correo electrónico válido para recuperar tu contraseña.');
      return;
    }
    setResetBusy(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(normalizedEmail);
      if (resetError) throw resetError;
      setNotice('Si el correo está registrado, recibirás un enlace para restablecer tu contraseña.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos enviar el enlace. Inténtalo de nuevo.');
    } finally {
      setResetBusy(false);
    }
  }

  async function handleSubmit() {
    setError(null);
    setNotice(null);
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Escribe un correo electrónico válido.');
      return;
    }
    if (!password) {
      setError('Escribe tu contraseña para continuar.');
      return;
    }
    if (isRegister && password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (isRegister && !fullName.trim()) {
      setError('Escribe tu nombre para continuar.');
      return;
    }
    setBusy(true);
    try {
      if (isRegister) {
        const hasSession = await signUp(normalizedEmail, password, fullName.trim(), role);
        if (hasSession) router.replace('/');
        else setNotice('Revisa tu correo para confirmar la cuenta y luego inicia sesión.');
      } else {
        await signIn(normalizedEmail, password);
        router.replace('/');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos completar la solicitud.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.authShell}>
            <View style={styles.topBar}>
              <View style={styles.brandRow}>
                <KlippMark size={44} />
              </View>
            </View>

            <ScreenEntrance delay={30}>
              <View style={[styles.main, wide && styles.mainWide]}>
              <AuthShowcase compact={!wide} />
              <View style={[styles.formCard, wide && styles.formCardWide]}>
                <Text style={styles.eyebrow}>{isRegister ? 'ÚNETE A KLIPP' : 'QUÉ BUENO VERTE'}</Text>
                <Text style={styles.title}>{isRegister ? 'Crea tu cuenta' : 'Inicia sesión'}</Text>
                <Text style={styles.subtitle}>
                  {isRegister
                    ? 'Configura tu acceso para reservar servicios de profesionales de confianza.'
                    : 'Entra en tu cuenta y continúa donde lo dejaste.'}
                </Text>

                <MotionPressable
                  accessibilityRole="button"
                  accessibilityLabel="Continuar con Google"
                  accessibilityState={{ busy: googleBusy }}
                  disabled={googleBusy || busy || resetBusy}
                  onPress={() => void handleGoogleSignIn()}
                  style={styles.googleButton}>
                  <View style={styles.googleLogo}>
                    <Text style={styles.googleLogoText}>G</Text>
                  </View>
                  <Text style={styles.googleButtonText}>
                    {googleBusy ? 'Conectando con Google…' : 'Continuar con Google'}
                  </Text>
                </MotionPressable>

                {isRegister && (
                  <MotionPressable
                    accessibilityRole="link"
                    onPress={() => router.push('/(auth)/pro-register')}
                    style={styles.proSignupLink}>
                    <Text style={styles.proSignupText}>¿Quieres ofrecer servicios? Regístrate como profesional</Text>
                  </MotionPressable>
                )}

                <View style={styles.authDivider}>
                  <View style={styles.authDividerLine} />
                  <Text style={styles.authDividerText}>O CONTINÚA CON</Text>
                  <View style={styles.authDividerLine} />
                </View>

                <MotionPressable
                  accessibilityRole="button"
                  accessibilityLabel={showEmailForm ? 'Ocultar acceso con correo' : 'Continuar con correo'}
                  accessibilityState={{ expanded: showEmailForm }}
                  onPress={() => setShowEmailForm((current) => !current)}
                  style={styles.emailToggle}>
                  <Text style={styles.emailToggleText}>
                    {showEmailForm ? 'Ocultar acceso con correo' : 'Continuar con correo'}
                  </Text>
                  <SymbolView
                    name={{ ios: showEmailForm ? 'chevron.up' : 'chevron.down', android: showEmailForm ? 'expand_less' : 'expand_more', web: showEmailForm ? 'expand_less' : 'expand_more' }}
                    tintColor={KlippColors.cobaltDark}
                    size={16}
                  />
                </MotionPressable>

                {showEmailForm && (
                  <View style={styles.emailForm}>
                    {isRegister && (
                      <>
                        <KlippTextField
                          label="Nombre completo"
                          autoComplete="name"
                          autoCapitalize="words"
                          onChangeText={setFullName}
                          placeholder="Tu nombre y apellido"
                          value={fullName}
                        />
                        <View style={styles.field}>
                          <Text style={styles.label}>¿Cómo usarás Klipp?</Text>
                          <View style={styles.roleOptions}>
                            <MotionPressable
                              accessibilityRole="radio"
                              accessibilityState={{ selected: role === 'client' }}
                              onPress={() => setRole('client')}
                              style={[styles.roleOption, role === 'client' && styles.roleOptionSelected]}>
                              <View style={[styles.roleIcon, role === 'client' && styles.roleIconSelected]}>
                                <SymbolView name={{ ios: 'house.fill', android: 'home', web: 'home' }} tintColor={role === 'client' ? KlippColors.blue : KlippColors.muted} size={19} />
                              </View>
                              <View style={styles.roleCopy}>
                                <Text style={[styles.roleTitle, role === 'client' && styles.roleTitleSelected]}>Quiero contratar</Text>
                                <Text style={styles.roleDescription}>Buscar y reservar servicios</Text>
                              </View>
                              <View style={[styles.radio, role === 'client' && styles.radioSelected]}>
                                {role === 'client' && <View style={styles.radioDot} />}
                              </View>
                            </MotionPressable>
                            <MotionPressable
                              accessibilityRole="button"
                              onPress={() => router.push('/(auth)/pro-register')}
                              style={styles.roleOption}>
                              <View style={styles.roleIcon}>
                                <SymbolView name={{ ios: 'briefcase.fill', android: 'work', web: 'work' }} tintColor={KlippColors.teal} size={19} />
                              </View>
                              <View style={styles.roleCopy}>
                                <Text style={styles.roleTitle}>Soy profesional</Text>
                                <Text style={styles.roleDescription}>Ofrecer mis servicios</Text>
                              </View>
                              <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }} tintColor={KlippColors.muted} size={16} />
                            </MotionPressable>
                          </View>
                        </View>
                      </>
                    )}

                    <KlippTextField
                      label="Correo electrónico"
                      autoCapitalize="none"
                      autoComplete="email"
                      autoCorrect={false}
                      keyboardType="email-address"
                      onChangeText={setEmail}
                      placeholder="nombre@correo.com"
                      value={email}
                    />
                    <KlippTextField
                      label="Contraseña"
                      autoComplete={isRegister ? 'new-password' : 'current-password'}
                      autoCapitalize="none"
                      autoCorrect={false}
                      spellCheck={false}
                      onChangeText={setPassword}
                      placeholder={isRegister ? 'Al menos 8 caracteres' : 'Tu contraseña'}
                      secureTextEntry={!showPassword}
                      value={password}
                      trailing={(
                        <MotionPressable
                          accessibilityRole="button"
                          accessibilityLabel={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                          onPress={() => setShowPassword((current) => !current)}
                          style={{ padding: 8 }}>
                          <SymbolView
                            name={{ ios: showPassword ? 'eye.slash' : 'eye', android: showPassword ? 'visibility_off' : 'visibility', web: showPassword ? 'visibility_off' : 'visibility' }}
                            tintColor={KlippColors.muted}
                            size={18}
                          />
                        </MotionPressable>
                      )}
                    />

                    {!isRegister && (
                      <View style={styles.forgotRow}>
                        <MotionPressable accessibilityRole="button" disabled={resetBusy || busy} onPress={() => void handlePasswordReset()}>
                          <Text style={styles.forgotText}>{resetBusy ? 'Enviando enlace…' : '¿Olvidaste tu contraseña?'}</Text>
                        </MotionPressable>
                      </View>
                    )}

                    <PrimaryButton
                      title={isRegister ? 'Crear cuenta' : 'Entrar'}
                      loading={busy}
                      disabled={busy || resetBusy || !email.trim() || !password || (isRegister && !fullName.trim())}
                      onPress={() => void handleSubmit()}
                      style={{ width: '100%', marginTop: 5 }}
                    />
                  </View>
                )}

                {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
                {authError && <Text accessibilityRole="alert" style={styles.error}>{authError}</Text>}
                {notice && <Text accessibilityRole="status" style={styles.notice}>{notice}</Text>}

                <View style={styles.switchRow}>
                  <Text style={styles.switchText}>{isRegister ? '¿Ya tienes cuenta?' : '¿Aún no tienes cuenta?'}</Text>
                  <Link href={isRegister ? '/(auth)/login' : '/(auth)/register'} asChild>
                    <Text style={styles.link}>{isRegister ? 'Inicia sesión' : 'Regístrate'}</Text>
                  </Link>
                </View>
                <Text style={styles.legalNote}>Al continuar, aceptas las condiciones de uso y la política de privacidad de Klipp.</Text>
              </View>
              </View>
            </ScreenEntrance>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: KlippColors.canvas },
  scrollContent: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 28 },
  authShell: { width: '100%', maxWidth: 1200, alignSelf: 'center', gap: 22 },
  topBar: { minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  main: { gap: 18 },
  mainWide: { flexDirection: 'row', alignItems: 'stretch', gap: 24 },
  showcase: { width: '100%', flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'stretch', gap: 20, padding: 32, borderWidth: 1, borderColor: KlippColors.darkSurfaceSelected, borderRadius: 30, backgroundColor: KlippColors.ink, shadowColor: KlippColors.ink, shadowOpacity: 0.18, shadowOffset: { width: 0, height: 18 }, shadowRadius: 34, elevation: 7 },
  showcaseCompact: { flexDirection: 'column', padding: 26, minHeight: 330 },
  showcaseCopy: { flex: 1, minWidth: 0, gap: 13, justifyContent: 'center' },
  showcaseBrandLine: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 4 },
  showcaseWordmark: { color: KlippColors.white, fontSize: 23, fontWeight: '900', letterSpacing: -0.8 },
  showcaseRegion: { color: KlippColors.darkMuted, fontSize: 8, fontWeight: '800', letterSpacing: 0.8, marginLeft: 'auto' },
  showcaseKicker: { color: KlippColors.mint, fontSize: 10, fontWeight: '900', letterSpacing: 1.5 },
  showcaseTitle: { color: KlippColors.white, fontSize: 34, lineHeight: 41, fontWeight: '900', maxWidth: 500, letterSpacing: -1.0 },
  showcaseDescription: { color: KlippColors.darkInk, fontSize: 14, lineHeight: 23, maxWidth: 470 },
  showcaseHighlights: { gap: 12, marginTop: 8 },
  showcaseHighlight: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  showcaseHighlightIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: KlippColors.darkSurface, borderWidth: 1, borderColor: KlippColors.darkSurfaceSelected },
  showcaseHighlightCopy: { flex: 1, gap: 2 },
  showcaseHighlightTitle: { color: KlippColors.white, fontSize: 13, fontWeight: '800' },
  showcaseHighlightDetail: { color: KlippColors.darkMuted, fontSize: 11, lineHeight: 16 },
  bookingPreview: { width: 250, alignSelf: 'center', padding: 20, borderWidth: 1, borderColor: KlippColors.darkSurfaceSelected, borderRadius: 24, backgroundColor: KlippColors.darkSurface },
  previewHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 15 },
  previewEyebrow: { color: KlippColors.darkMuted, fontSize: 8, fontWeight: '900', letterSpacing: 1.1 },
  previewLive: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 20, backgroundColor: KlippColors.surfaceSuccess },
  previewLiveDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: KlippColors.success },
  previewLiveText: { color: KlippColors.success, fontSize: 7, fontWeight: '900' },
  previewService: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  previewServiceIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: KlippColors.surfaceBlue },
  previewServiceCopy: { flex: 1, gap: 3 },
  previewServiceTitle: { color: KlippColors.white, fontSize: 11, fontWeight: '900' },
  previewServiceDetail: { color: KlippColors.darkMuted, fontSize: 9 },
  previewDivider: { height: 1, backgroundColor: KlippColors.border, marginVertical: 15 },
  previewSectionTitle: { color: KlippColors.white, fontSize: 11, fontWeight: '900', marginBottom: 11 },
  previewTimeline: { flexDirection: 'row', gap: 10 },
  previewTimelineRail: { width: 12, alignItems: 'center', paddingTop: 3 },
  previewTimelineDot: { width: 8, height: 8, borderWidth: 2, borderColor: KlippColors.hint, borderRadius: 5, backgroundColor: KlippColors.surfaceMuted },
  previewTimelineDotActive: { borderColor: KlippColors.teal, backgroundColor: KlippColors.teal },
  previewTimelineLine: { width: 1, height: 28, backgroundColor: KlippColors.border },
  previewTimelineCopy: { flex: 1, gap: 3 },
  previewTimelineTitle: { color: KlippColors.white, fontSize: 10, fontWeight: '800' },
  previewTimelineDetail: { color: KlippColors.darkMuted, fontSize: 9, lineHeight: 13, marginBottom: 7 },
  previewFooter: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12, paddingTop: 11, borderTopWidth: 1, borderTopColor: KlippColors.border },
  previewFooterText: { color: KlippColors.darkMuted, fontSize: 9, fontWeight: '700' },
  formCard: { width: '100%', maxWidth: 480, alignSelf: 'center', gap: 15, padding: 30, borderWidth: 1, borderColor: KlippColors.border, borderRadius: 28, backgroundColor: KlippColors.white, shadowColor: KlippColors.ink, shadowOpacity: 0.09, shadowOffset: { width: 0, height: 16 }, shadowRadius: 30, elevation: 5 },
  formCardWide: { width: 430, alignSelf: 'auto', padding: 28 },
  eyebrow: { color: KlippColors.blueDark, fontSize: 10, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: KlippColors.navy, fontSize: 30, lineHeight: 36, fontWeight: '900', letterSpacing: -0.6 },
  subtitle: { color: KlippColors.muted, fontSize: 14, lineHeight: 21, marginBottom: 5 },
  googleButton: { minHeight: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 18, borderWidth: 1, borderColor: '#DADCE0', borderRadius: 18, backgroundColor: KlippColors.white },
  googleLogo: { width: 25, height: 25, alignItems: 'center', justifyContent: 'center', borderRadius: 99, backgroundColor: KlippColors.white },
  googleLogoText: { color: '#4285F4', fontSize: 23, lineHeight: 26, fontWeight: '900' },
  googleButtonText: { color: KlippColors.navy, fontSize: 14, fontWeight: '800' },
  proSignupLink: { alignSelf: 'center', paddingVertical: 2, paddingHorizontal: 8 },
  proSignupText: { color: KlippColors.cobaltDark, fontSize: 11, fontWeight: '800', textAlign: 'center' },
  authDivider: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 1 },
  authDividerLine: { flex: 1, height: 1, backgroundColor: KlippColors.border },
  authDividerText: { color: KlippColors.muted, fontSize: 9, fontWeight: '800', letterSpacing: 0.9 },
  emailToggle: { minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16, borderRadius: 17, backgroundColor: KlippColors.surfaceBlue, borderWidth: 1, borderColor: KlippColors.surfaceBlue },
  emailToggleText: { color: KlippColors.cobaltDark, fontSize: 12, fontWeight: '800' },
  emailForm: { gap: 13 },
  field: { gap: 7 },
  forgotRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: -4 },
  forgotText: { color: KlippColors.cobaltDark, fontSize: 12, fontWeight: '800' },
  label: { color: KlippColors.slate, fontSize: 12, fontWeight: '800' },
  input: { minHeight: 54, paddingHorizontal: 16, borderWidth: 1, borderColor: KlippColors.border, borderRadius: 16, backgroundColor: KlippColors.input, color: KlippColors.navy, fontSize: 15 },
  roleOptions: { gap: 9 },
  roleOption: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: KlippColors.border, borderRadius: 18, backgroundColor: KlippColors.input },
  roleOptionSelected: { borderColor: KlippColors.blue, backgroundColor: KlippColors.surfaceBlue },
  roleIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: KlippColors.surfaceMuted },
  roleIconSelected: { backgroundColor: KlippColors.surfaceBlue },
  roleCopy: { flex: 1, gap: 3 },
  roleTitle: { color: KlippColors.navy, fontSize: 13, fontWeight: '800' },
  roleTitleSelected: { color: KlippColors.blueDark },
  roleDescription: { color: KlippColors.muted, fontSize: 11, lineHeight: 15 },
  radio: { width: 19, height: 19, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: KlippColors.border, borderRadius: 99 },
  radioSelected: { borderColor: KlippColors.blue },
  radioDot: { width: 9, height: 9, borderRadius: 99, backgroundColor: KlippColors.blue },
  error: { padding: 12, borderWidth: 1, borderColor: KlippColors.border, borderRadius: 13, backgroundColor: KlippColors.surfaceRose, color: KlippColors.danger, fontSize: 13, lineHeight: 19 },
  notice: { padding: 12, borderWidth: 1, borderColor: KlippColors.surfaceSuccess, borderRadius: 13, backgroundColor: KlippColors.surfaceSuccess, color: KlippColors.success, fontSize: 13, lineHeight: 19 },
  submit: { minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, marginTop: 5, borderRadius: 16, backgroundColor: KlippColors.blueDark },
  submitDisabled: { opacity: 0.5 },
  submitPressed: { opacity: 0.9, transform: [{ scale: 0.99 }] },
  submitText: { color: KlippColors.white, fontSize: 14, fontWeight: '900' },
  switchRow: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' },
  switchText: { color: KlippColors.muted, fontSize: 12 },
  link: { color: KlippColors.blueDark, fontSize: 12, fontWeight: '900' },
  legalNote: { color: KlippColors.muted, fontSize: 10, lineHeight: 15, textAlign: 'center', marginTop: 2 },
});
