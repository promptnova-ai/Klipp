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
        <KlippMark size={40} />
        <View style={styles.brandCopy}>
          <View style={styles.brandLine}>
            <View style={[styles.badge, { backgroundColor: theme.accentSoft }]}>
              <Text style={[styles.badgeText, { color: theme.accentStrong }]}>{roleLabel}</Text>
            </View>
          </View>
          <Text style={styles.location}>REPÚBLICA DOMINICANA</Text>
        </View>
        {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
      </View>

      <View style={styles.heading}>
        <Text style={[styles.eyebrow, { color: theme.accentStrong }]}>{eyebrow}</Text>
        <Text style={styles.title}>{title}</Text>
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
    paddingBottom: 12,
    gap: 16,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 42 },
  brandCopy: { gap: 2 },
  brandLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 9, fontWeight: '900', letterSpacing: 0.5 },
  location: { color: KlippColors.muted, fontSize: 8, fontWeight: '800', letterSpacing: 0.8 },
  trailing: { marginLeft: 'auto' },
  heading: { gap: 6, marginTop: 2 },
  eyebrow: { fontSize: 10, fontWeight: '900', letterSpacing: 1.15 },
  title: { color: KlippColors.navy, fontSize: 32, lineHeight: 38, fontWeight: '900', letterSpacing: -0.9 },
  subtitle: { maxWidth: 720, color: KlippColors.muted, fontSize: 14, lineHeight: 21 },
});
