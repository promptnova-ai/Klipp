import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { KlippColors, KlippLayout, RoleThemes, type KlippRole } from '@/lib/brand';
import { KlippMark } from '@/components/klipp-mark';

type BrandScreenHeaderProps = {
  eyebrow: string;
  title: string;
  subtitle?: string;
  role?: KlippRole;
  trailing?: ReactNode;
};

export function BrandScreenHeader({
  eyebrow,
  title,
  subtitle,
  role = 'client',
  trailing,
}: BrandScreenHeaderProps) {
  const theme = RoleThemes[role];
  const roleLabel = role === 'pro' ? 'PRO' : role === 'admin' ? 'ADMIN' : 'RD';

  return (
    <View style={styles.header}>
      <View style={styles.brandRow}>
        <KlippMark size={38} />
        <View style={styles.brandCopy}>
          <Text accessibilityLabel="Klipp" style={styles.wordmark}>Klipp</Text>
          <Text style={styles.location}>REPÚBLICA DOMINICANA</Text>
        </View>
        <View style={[styles.badge, { backgroundColor: theme.accentSoft }]}>
          <Text style={[styles.badgeText, { color: theme.accentStrong }]}>{roleLabel}</Text>
        </View>
        {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
      </View>

      <View style={styles.heading}>
        <Text style={[styles.eyebrow, { color: theme.accentStrong }]}>{eyebrow}</Text>
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    width: '100%',
    maxWidth: KlippLayout.contentMaxWidth,
    alignSelf: 'center',
    paddingHorizontal: KlippLayout.pageGutter,
    paddingTop: 22,
    paddingBottom: 10,
    gap: 18,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 42 },
  brandCopy: { gap: 1 },
  wordmark: { color: KlippColors.navy, fontSize: 19, lineHeight: 22, fontWeight: '900', letterSpacing: -0.65 },
  location: { color: KlippColors.muted, fontSize: 8, fontWeight: '800', letterSpacing: 0.8 },
  badge: { marginLeft: 'auto', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  badgeText: { fontSize: 9, fontWeight: '900', letterSpacing: 0.6 },
  trailing: { marginLeft: 2 },
  heading: { gap: 6, marginTop: 1 },
  eyebrow: { fontSize: 10, fontWeight: '900', letterSpacing: 1.15 },
  title: { color: KlippColors.navy, fontSize: 30, lineHeight: 36, fontWeight: '900', letterSpacing: -0.9 },
  subtitle: { maxWidth: 720, color: KlippColors.muted, fontSize: 14, lineHeight: 21 },
});
