import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { SymbolView } from 'expo-symbols';
import {
  AccessibilityInfo, ActivityIndicator, Animated, Easing, Modal, Platform,
  Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';

import {
  KlippColors, KlippElevation, KlippLayout, KlippMotion, KlippShape, RoleThemes,
  KlippSpacing, KlippState, KlippTypography,
} from '@/lib/brand';

/* One native reduced-motion listener shared by all animated controls. */
let reducedMotionValue = false;
let reducedMotionInitialized = false;
const reducedMotionSubscribers = new Set<() => void>();

function publishReducedMotion(value: boolean) {
  if (reducedMotionValue === value) return;
  reducedMotionValue = value;
  reducedMotionSubscribers.forEach((subscriber) => subscriber());
}

function subscribeReducedMotion(subscriber: () => void) {
  reducedMotionSubscribers.add(subscriber);
  if (!reducedMotionInitialized) {
    reducedMotionInitialized = true;
    AccessibilityInfo.isReduceMotionEnabled().then(publishReducedMotion).catch(() => undefined);
    AccessibilityInfo.addEventListener('reduceMotionChanged', publishReducedMotion);
  }
  return () => { reducedMotionSubscribers.delete(subscriber); };
}

function getReducedMotionSnapshot() {
  return reducedMotionValue;
}

function useReducedMotionPreference() {
  return useSyncExternalStore(subscribeReducedMotion, getReducedMotionSnapshot, getReducedMotionSnapshot);
}

type ScreenEntranceProps = { children: ReactNode; style?: StyleProp<ViewStyle>; delay?: number };

/** Short route entrance that respects the operating-system reduced-motion setting. */
export function ScreenEntrance({ children, style, delay = 0 }: ScreenEntranceProps) {
  const progress = useMemo(() => new Animated.Value(0), []);
  const reducedMotion = useReducedMotionPreference();

  useEffect(() => {
    if (reducedMotion) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1, duration: KlippMotion.screen, delay,
      easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => animation.stop();
  }, [delay, progress, reducedMotion]);

  const translateY = progress.interpolate({
    inputRange: [0, 1], outputRange: [KlippMotion.screenOffset, 0],
  });

  return <Animated.View style={[style, { opacity: progress, transform: [{ translateY }] }]}>{children}</Animated.View>;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type MotionPressableProps = {
  children: ReactNode;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityRole?: 'button' | 'link' | 'tab' | 'radio' | 'checkbox';
  accessibilityState?: { selected?: boolean; checked?: boolean; expanded?: boolean; busy?: boolean };
};

/** Shared tactile feedback with a no-animation path for reduced-motion users. */
export function MotionPressable({
  children, onPress, style, disabled = false, accessibilityLabel, accessibilityRole = 'button', accessibilityState,
}: MotionPressableProps) {
  const scale = useMemo(() => new Animated.Value(1), []);
  const reducedMotion = useReducedMotionPreference();

  function animateScale(value: number) {
    if (reducedMotion) {
      scale.setValue(1);
      return;
    }
    Animated.spring(scale, {
      toValue: value, speed: 32, bounciness: 2, useNativeDriver: Platform.OS !== 'web',
    }).start();
  }

  return (
    <AnimatedPressable
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, ...accessibilityState }}
      disabled={disabled}
      onPress={onPress}
      onPressIn={() => animateScale(KlippMotion.pressScale)}
      onPressOut={() => animateScale(1)}
      style={[style, { transform: [{ scale }] }]}>
      {children}
    </AnimatedPressable>
  );
}

type SurfaceCardProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  variant?: 'default' | 'outlined' | 'muted' | 'raised';
};

export function SurfaceCard({ children, style, variant = 'default' }: SurfaceCardProps) {
  return (
    <View style={[
      styles.surface,
      variant === 'outlined' && styles.surfaceOutlined,
      variant === 'muted' && styles.surfaceMuted,
      variant === 'raised' && styles.surfaceRaised,
      style,
    ]}>
      {children}
    </View>
  );
}

type SectionHeadingProps = { eyebrow?: string; title: string; subtitle?: string; trailing?: ReactNode };

export function SectionHeading({ eyebrow, title, subtitle, trailing }: SectionHeadingProps) {
  return (
    <View style={styles.sectionHeading}>
      <View style={styles.sectionCopy}>
        {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
        <Text style={styles.sectionTitle}>{title}</Text>
        {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
      </View>
      {trailing}
    </View>
  );
}

type StatusPillProps = { label: string; tone?: 'info' | 'success' | 'warning' | 'danger' | 'neutral' | 'pro' | 'admin' };

const toneStyles = {
  info: { backgroundColor: KlippColors.surfaceBlue, color: KlippColors.blueDark },
  success: { backgroundColor: KlippColors.surfaceSuccess, color: KlippColors.success },
  warning: { backgroundColor: KlippColors.surfaceAmber, color: KlippColors.warning },
  danger: { backgroundColor: KlippColors.surfaceRose, color: KlippColors.danger },
  neutral: { backgroundColor: KlippColors.surfaceMuted, color: KlippColors.slate },
  pro: { backgroundColor: RoleThemes.pro.accentSoft, color: RoleThemes.pro.accentStrong },
  admin: { backgroundColor: RoleThemes.admin.accentSoft, color: RoleThemes.admin.accentStrong },
} as const;

export function StatusPill({ label, tone = 'neutral' }: StatusPillProps) {
  const palette = toneStyles[tone];
  return <View style={[styles.statusPill, { backgroundColor: palette.backgroundColor }]}><Text style={[styles.statusPillText, { color: palette.color }]}>{label}</Text></View>;
}

type PrimaryButtonProps = {
  title: string; onPress: () => void; disabled?: boolean; loading?: boolean;
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger'; style?: StyleProp<ViewStyle>; accentColor?: string;
};

export function PrimaryButton({
  title, onPress, disabled = false, loading = false, variant = 'primary', style, accentColor,
}: PrimaryButtonProps) {
  const isPrimary = variant === 'primary';
  const isDanger = variant === 'danger';
  return (
    <MotionPressable
      accessibilityLabel={title}
      accessibilityState={{ busy: loading }}
      onPress={onPress}
      disabled={disabled || loading}
      style={[
        styles.button, isPrimary && styles.buttonPrimary,
        variant === 'secondary' && styles.buttonSecondary,
        variant === 'quiet' && styles.buttonQuiet,
        accentColor && variant === 'secondary' ? { borderColor: accentColor } : null,
        isDanger && styles.buttonDanger,
        accentColor && isPrimary && { backgroundColor: accentColor, shadowColor: accentColor },
        (disabled || loading) && styles.buttonDisabled, style,
      ]}>
      {loading
        ? <ActivityIndicator color={isPrimary || isDanger ? KlippColors.white : KlippColors.navy} />
        : <Text style={[
            styles.buttonText,
            (isPrimary || isDanger) && styles.buttonTextOnColor,
            variant === 'quiet' && styles.buttonTextQuiet,
            accentColor && (variant === 'secondary' || variant === 'quiet') ? { color: accentColor } : null,
          ]}>{title}</Text>}
    </MotionPressable>
  );
}

type KlippTextFieldProps = Omit<TextInputProps, 'style'> & {
  label: string; helperText?: string; error?: string; leading?: ReactNode; trailing?: ReactNode;
  containerStyle?: StyleProp<ViewStyle>; inputStyle?: StyleProp<TextStyle>;
};

export function KlippTextField({
  label, helperText, error, leading, trailing, containerStyle, inputStyle, ...inputProps
}: KlippTextFieldProps) {
  return (
    <View style={[styles.field, containerStyle]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={[styles.fieldControl, !!error && styles.fieldControlError]}>
        {leading ? <View style={styles.fieldAffix}>{leading}</View> : null}
        <TextInput
          accessibilityLabel={inputProps.accessibilityLabel ?? label}
          placeholderTextColor={KlippColors.hint}
          {...inputProps}
          style={[styles.fieldInput, inputStyle]}
        />
        {trailing ? <View style={styles.fieldAffix}>{trailing}</View> : null}
      </View>
      {error ? <Text accessibilityRole="alert" style={styles.fieldError}>{error}</Text> : null}
      {!error && helperText ? <Text style={styles.fieldHelper}>{helperText}</Text> : null}
    </View>
  );
}


type KlippSearchFieldProps = Omit<TextInputProps, 'style'> & {
  accessibilityLabel: string;
  onClear?: () => void;
  containerStyle?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
  accentColor?: string;
};

/** Search input with consistent focus, icon, clear affordance and touch feedback. */
export function KlippSearchField({
  accessibilityLabel, onClear, containerStyle, inputStyle, accentColor = KlippColors.blueDark, ...inputProps
}: KlippSearchFieldProps) {
  return (
    <View style={[styles.searchField, containerStyle]}>
      <SymbolView
        name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
        tintColor={accentColor}
        size={19}
      />
      <TextInput
        {...inputProps}
        accessibilityLabel={accessibilityLabel}
        placeholderTextColor={KlippColors.muted}
        returnKeyType={inputProps.returnKeyType ?? 'search'}
        style={[styles.searchFieldInput, inputStyle]}
      />
      {!!inputProps.value && onClear ? (
        <MotionPressable
          accessibilityRole="button"
          accessibilityLabel="Limpiar búsqueda"
          onPress={onClear}
          style={styles.searchClear}>
          <SymbolView
            name={{ ios: 'xmark.circle.fill', android: 'cancel', web: 'cancel' }}
            tintColor={KlippColors.muted}
            size={18}
          />
        </MotionPressable>
      ) : null}
    </View>
  );
}

type KlippChipProps = {
  label: string; selected?: boolean; onPress: () => void; disabled?: boolean;
  accessibilityRole?: 'button' | 'radio' | 'tab'; accentColor?: string; accentSoftColor?: string;
};

export function KlippChip({
  label, selected = false, onPress, disabled = false, accessibilityRole = 'button', accentColor, accentSoftColor,
}: KlippChipProps) {
  return (
    <MotionPressable
      accessibilityRole={accessibilityRole}
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      disabled={disabled}
      style={[styles.chip, selected && styles.chipSelected, selected && accentColor ? { borderColor: accentColor } : null, selected && accentSoftColor ? { backgroundColor: accentSoftColor } : null, disabled && styles.buttonDisabled]}>
      <Text style={[styles.chipText, selected && styles.chipTextSelected, selected && accentColor ? { color: accentColor } : null]}>{label}</Text>
    </MotionPressable>
  );
}


type KlippChoiceCardProps = {
  title: string;
  subtitle?: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  mode?: 'radio' | 'checkbox';
  style?: StyleProp<ViewStyle>;
  accentColor?: string;
  accentSoftColor?: string;
};

/** Reusable, animated choice surface for booking, onboarding and settings flows. */
export function KlippChoiceCard({
  title, subtitle, selected, onPress, disabled = false, mode = 'radio', style, accentColor, accentSoftColor,
}: KlippChoiceCardProps) {
  return (
    <MotionPressable
      accessibilityRole={mode}
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      accessibilityState={mode === 'checkbox' ? { checked: selected } : { selected }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.choiceCard, selected && styles.choiceCardSelected, selected && accentColor ? { borderColor: accentColor } : null, selected && accentSoftColor ? { backgroundColor: accentSoftColor } : null, disabled && styles.buttonDisabled, style]}>
      <View style={styles.choiceCardCopy}>
        <Text style={[styles.choiceCardTitle, selected && styles.choiceCardTitleSelected, selected && accentColor ? { color: accentColor } : null]}>{title}</Text>
        {subtitle ? <Text style={styles.choiceCardSubtitle}>{subtitle}</Text> : null}
      </View>
      <View style={[mode === 'checkbox' ? styles.choiceCheckbox : styles.choiceRadio, selected && styles.choiceIndicatorSelected, selected && accentColor ? { borderColor: accentColor, backgroundColor: accentColor } : null]}>
        {selected ? <Text style={styles.choiceIndicatorMark}>{mode === 'checkbox' ? '✓' : ''}</Text> : null}
      </View>
    </MotionPressable>
  );
}

type KlippSwitchRowProps = {
  title: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  accentColor?: string;
};

/** Consistent accessible switch row for notification and preference settings. */
export function KlippSwitchRow({
  title, description, value, onValueChange, disabled = false, accentColor = KlippColors.blueDark,
}: KlippSwitchRowProps) {
  return (
    <View style={[styles.switchRow, disabled && styles.switchRowDisabled]}>
      <View style={styles.switchCopy}>
        <Text style={styles.switchTitle}>{title}</Text>
        {description ? <Text style={styles.switchDescription}>{description}</Text> : null}
      </View>
      <Switch
        accessibilityLabel={title}
        accessibilityState={{ disabled, checked: value }}
        disabled={disabled}
        value={value}
        onValueChange={onValueChange}
        trackColor={{ true: accentColor, false: KlippColors.border }}
      />
    </View>
  );
}

type KlippSegmentedControlProps = {
  options: readonly { label: string; value: string }[];
  value: string; onChange: (value: string) => void; accessibilityLabel: string;
  accentColor?: string; accentSoftColor?: string;
};

export function KlippSegmentedControl({
  options, value, onChange, accessibilityLabel, accentColor, accentSoftColor,
}: KlippSegmentedControlProps) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.segmentedContent} accessibilityLabel={accessibilityLabel}>
      {options.map((option) => (
        <KlippChip
          key={option.value}
          label={option.label}
          selected={value === option.value}
          accessibilityRole="tab"
          accentColor={accentColor}
          accentSoftColor={accentSoftColor}
          onPress={() => onChange(option.value)}
        />
      ))}
    </ScrollView>
  );
}

type KlippSelectProps = {
  label: string;
  value: string;
  options: readonly { label: string; value: string }[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  helperText?: string;
  accentColor?: string;
  accentSoftColor?: string;
};

/** Accessible native dropdown using the same bottom-sheet pattern on touch devices. */
export function KlippSelect({
  label, value, options, onChange, placeholder = 'Selecciona una opción', disabled = false, helperText, accentColor, accentSoftColor,
}: KlippSelectProps) {
  const [visible, setVisible] = useState(false);
  const selected = options.find((option) => option.value === value);

  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled, expanded: visible }}
        disabled={disabled}
        onPress={() => setVisible(true)}
        style={[styles.selectTrigger, accentColor ? { borderColor: accentColor } : null, disabled && styles.buttonDisabled]}>
        <Text style={[styles.selectValue, !selected && styles.selectPlaceholder]}>
          {selected?.label ?? placeholder}
        </Text>
        <Text style={[styles.selectChevron, accentColor ? { color: accentColor } : null]}>⌄</Text>
      </Pressable>
      {helperText ? <Text style={styles.fieldHelper}>{helperText}</Text> : null}
      <KlippBottomSheet visible={visible} onClose={() => setVisible(false)} maxHeight={460} accessibilityLabel={label}>
        <Text accessibilityRole="header" style={styles.selectTitle}>{label}</Text>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.selectOptions}>
          {options.map((option) => {
            const active = option.value === value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  onChange(option.value);
                  setVisible(false);
                }}
                style={[styles.selectOption, active && styles.selectOptionSelected, active && accentColor ? { borderColor: accentColor } : null, active && accentSoftColor ? { backgroundColor: accentSoftColor } : null]}>
                <Text style={[styles.selectOptionText, active && styles.selectOptionTextSelected, active && accentColor ? { color: accentColor } : null]}>{option.label}</Text>
                {active ? <Text style={[styles.selectCheck, accentColor ? { color: accentColor } : null]}>✓</Text> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </KlippBottomSheet>
    </View>
  );
}

type KlippAccordionProps = {
  title: string; subtitle?: string; children: ReactNode; defaultExpanded?: boolean; accessibilityLabel?: string;
};

/** Animated disclosure pattern for forms, profile sections and secondary detail. */
export function KlippAccordion({
  title, subtitle, children, defaultExpanded = false, accessibilityLabel,
}: KlippAccordionProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const progress = useMemo(() => new Animated.Value(defaultExpanded ? 1 : 0), [defaultExpanded]);
  const reducedMotion = useReducedMotionPreference();

  useEffect(() => {
    if (reducedMotion) {
      progress.setValue(expanded ? 1 : 0);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue: expanded ? 1 : 0, duration: KlippMotion.standard,
      easing: Easing.out(Easing.cubic), useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [expanded, progress, reducedMotion]);

  const maxHeight = progress.interpolate({ inputRange: [0, 1], outputRange: [0, 6000] });
  const opacity = progress.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0, 1] });
  const rotate = progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] });

  return (
    <View style={styles.accordion}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title}
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((current) => !current)}
        style={styles.accordionHeader}>
        <View style={styles.accordionCopy}>
          <Text style={styles.accordionTitle}>{title}</Text>
          {subtitle ? <Text style={styles.accordionSubtitle}>{subtitle}</Text> : null}
        </View>
        <Animated.Text style={[styles.accordionChevron, { transform: [{ rotate }] }]}>⌄</Animated.Text>
      </Pressable>
      <Animated.View
        pointerEvents={expanded ? 'auto' : 'none'}
        accessibilityElementsHidden={!expanded}
        importantForAccessibility={expanded ? 'auto' : 'no-hide-descendants'}
        style={[styles.accordionBody, { maxHeight, opacity }]}>
        <View style={styles.accordionInner}>{children}</View>
      </Animated.View>
    </View>
  );
}

type KlippBottomSheetProps = { visible: boolean; onClose: () => void; children: ReactNode; maxHeight?: number; accessibilityLabel?: string };

/** Mobile-first sheet used for service detail, selection and secondary flows. */
export function KlippBottomSheet({
  visible, onClose, children, maxHeight, accessibilityLabel = 'Panel de selección',
}: KlippBottomSheetProps) {
  const reducedMotion = useReducedMotionPreference();
  return (
    <Modal animationType={reducedMotion ? 'none' : 'slide'} transparent visible={visible} statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.sheetOverlay}>
        <Pressable accessibilityRole="button" accessibilityLabel="Cerrar panel" onPress={onClose} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal accessibilityLabel={accessibilityLabel} style={[styles.sheetPanel, { maxHeight: maxHeight ?? '92%' }]}>
          <View style={styles.sheetHandle} />
          {children}
        </View>
      </View>
    </Modal>
  );
}

type KlippConfirmDialogProps = {
  visible: boolean; title: string; description: string; confirmLabel: string; cancelLabel?: string;
  busy?: boolean; onConfirm: () => void; onCancel: () => void;
};

/** Confirmation dialog used before irreversible or operational actions. */
export function KlippConfirmDialog({
  visible, title, description, confirmLabel, cancelLabel = 'Cancelar', busy = false, onConfirm, onCancel,
}: KlippConfirmDialogProps) {
  const reducedMotion = useReducedMotionPreference();
  return (
    <Modal visible={visible} transparent animationType={reducedMotion ? 'none' : 'fade'} onRequestClose={onCancel}>
      <View style={styles.dialogOverlay}>
        <Pressable accessibilityRole="button" accessibilityLabel="Cerrar confirmación" disabled={busy} onPress={onCancel} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal style={styles.dialogCard}>
          <Text accessibilityRole="header" style={styles.dialogTitle}>{title}</Text>
          <Text style={styles.dialogDescription}>{description}</Text>
          <View style={styles.dialogActions}>
            <PrimaryButton title={cancelLabel} variant="secondary" disabled={busy} onPress={onCancel} style={styles.dialogButton} />
            <PrimaryButton title={confirmLabel} variant="primary" loading={busy} disabled={busy} onPress={onConfirm} style={styles.dialogButton} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

type EmptyStateProps = { title: string; description?: string; action?: ReactNode; icon?: ReactNode };

export function EmptyState({ title, description, action, icon }: EmptyStateProps) {
  return (
    <View style={styles.emptyState}>
      {icon}
      <Text style={styles.emptyTitle}>{title}</Text>
      {description ? <Text style={styles.emptyDescription}>{description}</Text> : null}
      {action}
    </View>
  );
}

type SkeletonBlockProps = { width?: number | '100%' | '80%' | '75%' | '50%' | '25%'; height?: number; radius?: number };

export function SkeletonBlock({ width = '100%', height = 16, radius = KlippShape.control }: SkeletonBlockProps) {
  return <View accessibilityLabel="Cargando contenido" style={[styles.skeleton, { width, height, borderRadius: radius }]} />;
}

const styles = StyleSheet.create({
  surface: { padding: KlippSpacing[5], borderWidth: 1, borderColor: KlippColors.border, borderRadius: KlippShape.card, backgroundColor: KlippColors.surface, shadowColor: KlippColors.navy, ...KlippElevation.card },
  surfaceOutlined: { backgroundColor: KlippColors.white, shadowOpacity: 0 },
  surfaceMuted: { backgroundColor: KlippColors.surfaceMuted, shadowOpacity: 0, borderColor: 'transparent' },
  surfaceRaised: { ...KlippElevation.raised },
  sectionHeading: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 14 },
  sectionCopy: { flex: 1, gap: 5 },
  eyebrow: { color: KlippColors.blueDark, ...KlippTypography.caption, letterSpacing: 1.1 },
  sectionTitle: { color: KlippColors.navy, ...KlippTypography.titleLarge },
  sectionSubtitle: { color: KlippColors.muted, ...KlippTypography.bodySmall },
  statusPill: { alignSelf: 'flex-start', paddingHorizontal: 11, paddingVertical: 7, borderRadius: KlippShape.chip },
  statusPillText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.25 },
  button: { minHeight: KlippLayout.controlHeight, paddingHorizontal: 22, borderRadius: KlippShape.control, minWidth: 112, alignItems: 'center', justifyContent: 'center' },
  buttonPrimary: { backgroundColor: KlippColors.blueDark, shadowColor: KlippColors.blueDark, shadowOpacity: 0.18, shadowOffset: { width: 0, height: 5 }, shadowRadius: 12, elevation: 3 },
  buttonSecondary: { backgroundColor: KlippColors.white, borderWidth: 1, borderColor: KlippColors.border },
  buttonQuiet: { backgroundColor: KlippColors.surfaceMuted },
  buttonDanger: { backgroundColor: KlippColors.danger },
  buttonDisabled: { opacity: KlippState.disabledOpacity },
  buttonText: { color: KlippColors.navy, fontSize: 14, fontWeight: '800' },
  buttonTextOnColor: { color: KlippColors.white },
  buttonTextQuiet: { color: KlippColors.blueDark },
  field: { gap: 7 },
  selectTrigger: { minHeight: KlippLayout.controlHeight, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 15, borderWidth: 1, borderColor: KlippColors.border, borderRadius: KlippShape.input, backgroundColor: KlippColors.white },
  selectValue: { color: KlippColors.navy, fontSize: 14, fontWeight: '700' },
  selectPlaceholder: { color: KlippColors.hint, fontWeight: '500' },
  selectChevron: { color: KlippColors.blueDark, fontSize: 22, fontWeight: '800' },
  selectTitle: { color: KlippColors.navy, fontSize: 18, fontWeight: '900', marginBottom: 8 },
  selectOptions: { gap: 8, paddingBottom: 6 },
  selectOption: { minHeight: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, borderWidth: 1, borderColor: KlippColors.border, borderRadius: KlippShape.control, backgroundColor: KlippColors.white },
  selectOptionSelected: { borderColor: KlippColors.blueDark, backgroundColor: KlippColors.surfaceBlue },
  selectOptionText: { flex: 1, color: KlippColors.slate, fontSize: 14, fontWeight: '700' },
  selectOptionTextSelected: { color: KlippColors.blueDark },
  selectCheck: { color: KlippColors.blueDark, fontSize: 16, fontWeight: '900' },
  fieldLabel: { color: KlippColors.slate, ...KlippTypography.label },
  fieldControl: { minHeight: KlippLayout.controlHeight, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, borderWidth: 1, borderColor: KlippColors.border, borderRadius: KlippShape.input, backgroundColor: KlippColors.white },
  fieldControlError: { borderColor: KlippColors.danger, backgroundColor: KlippColors.surfaceRose },
  fieldInput: { flex: 1, minWidth: 0, minHeight: 48, paddingVertical: 10, color: KlippColors.navy, fontSize: 15 },
  fieldAffix: { alignItems: 'center', justifyContent: 'center' },
  searchField: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 15, borderWidth: 1, borderColor: KlippColors.border, borderRadius: KlippShape.panel, backgroundColor: KlippColors.white, shadowColor: KlippColors.navy, shadowOpacity: 0.035, shadowOffset: { width: 0, height: 5 }, shadowRadius: 13, elevation: 1 },
  searchFieldInput: { flex: 1, minWidth: 0, minHeight: 48, paddingVertical: 10, color: KlippColors.navy, fontSize: 14 },
  searchClear: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  fieldHelper: { color: KlippColors.muted, fontSize: 11, lineHeight: 16 },
  fieldError: { color: KlippColors.danger, fontSize: 11, lineHeight: 16, fontWeight: '700' },
  chip: { minHeight: 42, paddingHorizontal: 15, borderRadius: KlippShape.chip, borderWidth: 1, borderColor: KlippColors.border, backgroundColor: KlippColors.white, alignItems: 'center', justifyContent: 'center' },
  chipSelected: { borderColor: KlippColors.blueDark, backgroundColor: KlippColors.surfaceBlue },
  chipText: { color: KlippColors.slate, fontSize: 12, fontWeight: '700' },
  chipTextSelected: { color: KlippColors.blueDark },
  choiceCard: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 15, paddingVertical: 12, borderWidth: 1, borderColor: KlippColors.border, borderRadius: KlippShape.panel, backgroundColor: KlippColors.white },
  choiceCardSelected: { borderColor: KlippColors.blueDark, backgroundColor: KlippColors.surfaceBlue },
  choiceCardCopy: { flex: 1, minWidth: 0, gap: 4 },
  choiceCardTitle: { color: KlippColors.navy, fontSize: 14, lineHeight: 19, fontWeight: '800' },
  choiceCardTitleSelected: { color: KlippColors.blueDark },
  choiceCardSubtitle: { color: KlippColors.muted, fontSize: 11, lineHeight: 16 },
  choiceRadio: { width: 20, height: 20, borderWidth: 1.5, borderColor: KlippColors.border, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  choiceCheckbox: { width: 20, height: 20, borderWidth: 1.5, borderColor: KlippColors.border, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  choiceIndicatorSelected: { backgroundColor: KlippColors.blueDark, borderColor: KlippColors.blueDark },
  choiceIndicatorMark: { color: KlippColors.white, fontSize: 12, lineHeight: 16, fontWeight: '900' },
  switchRow: { minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: KlippColors.border, borderRadius: KlippShape.control, backgroundColor: KlippColors.white },
  switchRowDisabled: { opacity: KlippState.disabledOpacity },
  switchCopy: { flex: 1, minWidth: 0, gap: 3 },
  switchTitle: { color: KlippColors.navy, fontSize: 13, fontWeight: '800' },
  switchDescription: { color: KlippColors.muted, fontSize: 11, lineHeight: 16 },
  segmentedContent: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 3 },
  accordion: { borderWidth: 1, borderColor: KlippColors.border, borderRadius: KlippShape.panel, backgroundColor: KlippColors.white, overflow: 'hidden' },
  accordionHeader: { minHeight: 62, paddingHorizontal: 16, paddingVertical: 13, flexDirection: 'row', alignItems: 'center', gap: 12 },
  accordionCopy: { flex: 1, gap: 3 },
  accordionTitle: { color: KlippColors.navy, fontSize: 15, fontWeight: '800' },
  accordionSubtitle: { color: KlippColors.muted, fontSize: 11, lineHeight: 16 },
  accordionChevron: { color: KlippColors.blueDark, fontSize: 22, fontWeight: '800' },
  accordionBody: { overflow: 'hidden' },
  accordionInner: { paddingHorizontal: 16, paddingBottom: 16, gap: 12 },
  sheetOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: KlippColors.overlay },
  sheetPanel: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 10, paddingBottom: Platform.OS === 'ios' ? 30 : 20, borderTopLeftRadius: KlippShape.sheetTop, borderTopRightRadius: KlippShape.sheetTop, backgroundColor: KlippColors.white, overflow: 'hidden' },
  sheetHandle: { width: 42, height: 5, borderRadius: 999, alignSelf: 'center', marginBottom: 12, backgroundColor: KlippColors.border },
  dialogOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 22, backgroundColor: KlippColors.overlay },
  dialogCard: { width: '100%', maxWidth: 440, padding: 22, borderRadius: KlippShape.dialog, backgroundColor: KlippColors.white, gap: 14, ...KlippElevation.raised },
  dialogTitle: { color: KlippColors.navy, fontSize: 20, lineHeight: 26, fontWeight: '900' },
  dialogDescription: { color: KlippColors.slate, fontSize: 14, lineHeight: 22 },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 4 },
  dialogButton: { flex: 1, minWidth: 0 },
  emptyState: { minHeight: 190, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: KlippColors.border, borderRadius: KlippShape.card, backgroundColor: KlippColors.surfaceMuted },
  emptyTitle: { color: KlippColors.navy, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  emptyDescription: { maxWidth: 420, color: KlippColors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  skeleton: { backgroundColor: KlippColors.border },
});
