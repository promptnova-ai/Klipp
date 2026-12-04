import { isValidElement, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { SymbolView } from 'expo-symbols';
import {
  AccessibilityInfo, Animated, Easing, Platform,
  Pressable, ScrollView, StyleSheet, Text, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';

import { Button as RootNativeButton } from '@rootnative/components/button';
import { Card as RootNativeCard } from '@rootnative/components/card';
import { Chip as RootNativeChip } from '@rootnative/components/chip';
import { TextField as RootNativeTextField } from '@rootnative/components/text-field';
import { Switch as RootNativeSwitch } from '@rootnative/components/switch';
import { BottomSheet as RootNativeBottomSheet } from '@rootnative/components/bottom-sheet';
import { Dialog as RootNativeDialog } from '@rootnative/components/dialog';
import { Menu as RootNativeMenu } from '@rootnative/components/menu';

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
  const rootVariant = variant === 'outlined' ? 'outlined' : variant === 'muted' ? 'filled' : 'elevated';
  const containerColor = variant === 'muted' ? KlippColors.surfaceMuted : KlippColors.white;
  return (
    <RootNativeCard variant={rootVariant} containerColor={containerColor}
      style={[styles.surface, variant === 'outlined' && styles.surfaceOutlined,
        variant === 'muted' && styles.surfaceMuted, variant === 'raised' && styles.surfaceRaised, style]}>
      {children}
    </RootNativeCard>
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
  const rootVariant = variant === 'secondary' ? 'outlined' : variant === 'quiet' ? 'tonal' : 'filled';
  const containerColor = variant === 'danger' ? KlippColors.danger
    : variant === 'primary' ? accentColor ?? RoleThemes.client.accentStrong
    : variant === 'quiet' ? KlippColors.surfaceMuted : KlippColors.white;
  const contentColor = variant === 'primary' || variant === 'danger'
    ? KlippColors.white : accentColor ?? RoleThemes.client.accentStrong;
  return (
    <RootNativeButton accessibilityLabel={title} accessibilityState={{ busy: loading }}
      onPress={onPress} disabled={disabled || loading} loading={loading}
      variant={rootVariant} size="large" shape="square"
      containerColor={containerColor} contentColor={contentColor}
      style={[{ minHeight: KlippLayout.controlHeight, paddingHorizontal: KlippSpacing[5],
        minWidth: 112, borderRadius: KlippShape.control }, style]}>
      {title}
    </RootNativeButton>
  );
}

type KlippTextFieldProps = Omit<TextInputProps, 'style'> & {
  label: string; helperText?: string; error?: string; leading?: ReactNode; trailing?: ReactNode;
  containerStyle?: StyleProp<ViewStyle>; inputStyle?: StyleProp<TextStyle>;
};

export function KlippTextField({
  label, helperText, error, leading, trailing, containerStyle, inputStyle, ...inputProps
}: KlippTextFieldProps) {
  const { editable = true, placeholderTextColor: _placeholderTextColor, ...rootInputProps } = inputProps;
  return (
    <View style={[styles.field, containerStyle]}>
      <RootNativeTextField {...rootInputProps}
        accessibilityLabel={inputProps.accessibilityLabel ?? label}
        label={label} variant="outlined" disabled={!editable}
        supportingText={error ? undefined : helperText} errorText={error}
        leadingIcon={isValidElement(leading) ? leading : undefined}
        trailingIcon={isValidElement(trailing) ? trailing : undefined}
        containerColor={KlippColors.white} contentColor={KlippColors.ink}
        inputStyle={[{ color: KlippColors.ink }, inputStyle]} />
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
  accessibilityLabel, onClear, containerStyle, inputStyle, accentColor = KlippColors.cobaltDark, ...inputProps
}: KlippSearchFieldProps) {
  const { editable = true, placeholderTextColor: _placeholderTextColor, ...rootInputProps } = inputProps;
  const canClear = Boolean(inputProps.value) && Boolean(onClear);
  return (
    <View style={[{ width: '100%' }, containerStyle]}>
      <RootNativeTextField {...rootInputProps}
        accessibilityLabel={accessibilityLabel} variant="outlined" disabled={!editable}
        leadingIcon={<SymbolView name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }} tintColor={accentColor} size={19} />}
        trailingIcon={canClear ? <SymbolView name={{ ios: 'xmark.circle.fill', android: 'cancel', web: 'cancel' }} tintColor={KlippColors.muted} size={18} /> : undefined}
        onTrailingIconPress={canClear ? onClear : undefined}
        trailingIconAccessibilityLabel="Limpiar búsqueda"
        containerColor={KlippColors.white} contentColor={KlippColors.ink}
        inputStyle={[{ minHeight: 48, fontSize: 14, color: KlippColors.ink }, inputStyle]} />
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
    <RootNativeChip variant="filter" selected={selected} onPress={onPress}
      disabled={disabled} accessibilityRole={accessibilityRole}
      containerColor={selected ? accentSoftColor ?? KlippColors.surfaceBlue : KlippColors.white}
      contentColor={selected ? accentColor ?? KlippColors.cobaltDark : KlippColors.slate}
      labelStyle={{ fontWeight: '700' }}>
      {label}
    </RootNativeChip>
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
    <RootNativeCard variant="outlined"
      containerColor={selected ? accentSoftColor ?? KlippColors.surfaceBlue : KlippColors.white}
      onPress={onPress} disabled={disabled}
      style={[{ minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 12,
        paddingHorizontal: 15, paddingVertical: 12, borderWidth: selected ? 1.5 : 1,
        borderColor: selected ? accentColor ?? KlippColors.cobaltDark : KlippColors.border,
        borderRadius: KlippShape.panel, opacity: disabled ? KlippState.disabledOpacity : 1 }, style]}>
      <View style={styles.choiceCardCopy}>
        <Text style={[styles.choiceCardTitle, selected && { color: accentColor ?? KlippColors.cobaltDark }]}>{title}</Text>
        {subtitle ? <Text style={styles.choiceCardSubtitle}>{subtitle}</Text> : null}
      </View>
      <View style={[mode === 'checkbox' ? styles.choiceCheckbox : styles.choiceRadio,
        selected && { borderColor: accentColor ?? KlippColors.cobaltDark, backgroundColor: accentColor ?? KlippColors.cobaltDark }]}>
        {selected ? <Text style={styles.choiceIndicatorMark}>{mode === 'checkbox' ? '✓' : ''}</Text> : null}
      </View>
    </RootNativeCard>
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
  title, description, value, onValueChange, disabled = false, accentColor = KlippColors.cobaltDark,
}: KlippSwitchRowProps) {
  return (
    <View style={[styles.switchRow, disabled && styles.switchRowDisabled]}>
      <View style={styles.switchCopy}>
        <Text style={styles.switchTitle}>{title}</Text>
        {description ? <Text style={styles.switchDescription}>{description}</Text> : null}
      </View>
      <RootNativeSwitch accessibilityLabel={title}
        accessibilityState={{ disabled, checked: value }} disabled={disabled}
        value={value} onValueChange={onValueChange}
        containerColor={value ? accentColor : undefined} />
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
      <RootNativeMenu visible={visible} onDismiss={() => setVisible(false)}
        maxHeight={460} containerColor={KlippColors.white}
        anchorStyle={{ width: '100%' }}
        anchor={
          <RootNativeButton accessibilityLabel={label}
            accessibilityState={{ disabled, expanded: visible }} disabled={disabled}
            onPress={() => setVisible(true)} variant="outlined" size="large" shape="square"
            containerColor={KlippColors.white} contentColor={accentColor ?? KlippColors.ink}
            trailingIcon={<SymbolView name={{ ios: 'chevron.down', android: 'arrow_drop_down', web: 'arrow_drop_down' }}
              tintColor={accentColor ?? KlippColors.cobaltDark} size={19} />}
            style={{ minHeight: KlippLayout.controlHeight, width: '100%', paddingHorizontal: 15,
              justifyContent: 'space-between', borderRadius: KlippShape.input }}>
            {selected?.label ?? placeholder}
          </RootNativeButton>
        }>
        {options.map((option) => {
          const active = option.value === value;
          return (
            <RootNativeMenu.Item
              key={option.value}
              label={option.label}
              trailingText={active ? '✓' : undefined}
              onPress={() => { onChange(option.value); setVisible(false); }}
              containerColor={active ? accentSoftColor ?? KlippColors.surfaceBlue : undefined}
              contentColor={active ? accentColor ?? KlippColors.cobaltDark : undefined}
            />
          );
        })}
      </RootNativeMenu>
      {helperText ? <Text style={styles.fieldHelper}>{helperText}</Text> : null}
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
  return (
    <RootNativeBottomSheet visible={visible} onDismiss={onClose} variant="modal"
      containerColor={KlippColors.white} showDragHandle insetBottom
      scrimAccessibilityLabel={`Cerrar ${accessibilityLabel}`}
      style={{ width: '100%', maxWidth: 760, maxHeight: maxHeight ?? '92%',
        alignSelf: 'center', paddingHorizontal: 20, paddingTop: 10,
        borderTopLeftRadius: KlippShape.sheetTop, borderTopRightRadius: KlippShape.sheetTop }}>
      {children}
    </RootNativeBottomSheet>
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
  return (
    <RootNativeDialog visible={visible} onDismiss={onCancel} dismissable={!busy}
      variant="basic" containerColor={KlippColors.white} role="dialog"
      style={{ width: '100%', maxWidth: 440, padding: 22, borderRadius: KlippShape.dialog }}>
      <RootNativeDialog.Title style={styles.dialogTitle}>{title}</RootNativeDialog.Title>
      <RootNativeDialog.Content style={{ paddingTop: 8 }}>
        <Text style={styles.dialogDescription}>{description}</Text>
      </RootNativeDialog.Content>
      <RootNativeDialog.Actions style={styles.dialogActions}>
        <RootNativeButton variant="outlined" size="medium" shape="square"
          disabled={busy} onPress={onCancel} containerColor={KlippColors.white}
          contentColor={KlippColors.cobaltDark} style={styles.dialogButton}>{cancelLabel}</RootNativeButton>
        <RootNativeButton variant="filled" size="medium" shape="square"
          loading={busy} disabled={busy} onPress={onConfirm}
          containerColor={KlippColors.cobaltDark} contentColor={KlippColors.white}
          style={styles.dialogButton}>{confirmLabel}</RootNativeButton>
      </RootNativeDialog.Actions>
    </RootNativeDialog>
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
  surface: { padding: KlippSpacing[5], borderWidth: 1, borderColor: KlippColors.border, borderRadius: KlippShape.card, backgroundColor: KlippColors.surface, ...KlippElevation.card },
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
