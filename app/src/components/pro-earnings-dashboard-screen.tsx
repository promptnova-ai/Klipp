import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';

import { useAuth } from '@/components/auth-provider';
import { BrandScreenHeader } from '@/components/brand-screen-header';
import { KlippColors, RoleThemes } from '@/lib/brand';
import { formatBusinessDate, formatDop } from '@/lib/format';
import { supabase } from '../../lib/supabase';

type Period = '7d' | '30d' | '90d';
type BookingEarning = {
  id: string;
  status: string;
  created_at: string;
  scheduled_start: string;
  completed_at: string | null;
  confirmed_at: string | null;
  pro_payout_dop: number | string;
  service_types: { name: string } | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const TIME_ZONE = 'America/Santo_Domingo';
const periodLabels: Record<Period, string> = { '7d': '7 días', '30d': '30 días', '90d': '90 días' };

function businessDayKey(value: string | Date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}

function shortDay(value: Date) {
  return new Intl.DateTimeFormat('es-DO', {
    timeZone: TIME_ZONE,
    weekday: 'short',
  }).format(value).replace('.', '');
}

function getPeriodStart(period: Period) {
  const now = new Date();
  const start = new Date(now.getTime() - (period === '7d' ? 6 : period === '30d' ? 29 : 89) * DAY_MS);
  return start;
}

export function ProEarningsDashboardScreen() {
  const { session, profile } = useAuth();
  const userId = session?.user.id;
  const [bookings, setBookings] = useState<BookingEarning[]>([]);
  const [rating, setRating] = useState<number | null>(null);
  const [ratingCount, setRatingCount] = useState(0);
  const [period, setPeriod] = useState<Period>('7d');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!userId) return;
    setError(null);
    const since = new Date(Date.now() - 90 * DAY_MS).toISOString();
    const [bookingResult, profileResult] = await Promise.all([
      supabase
        .from('bookings')
        .select('id, status, created_at, scheduled_start, completed_at, confirmed_at, pro_payout_dop, service_types(name)')
        .eq('pro_id', userId)
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(250),
      supabase
        .from('pro_profiles')
        .select('rating_avg, rating_count')
        .eq('user_id', userId)
        .maybeSingle(),
    ]);

    if (bookingResult.error) setError(bookingResult.error.message);
    else setBookings((bookingResult.data ?? []) as unknown as BookingEarning[]);

    if (profileResult.error) setError((current) => current ?? profileResult.error.message);
    else {
      setRating(profileResult.data?.rating_avg == null ? null : Number(profileResult.data.rating_avg));
      setRatingCount(profileResult.data?.rating_count ?? 0);
    }
    setLoading(false);
  }, [userId]);

  useFocusEffect(useCallback(() => {
    void loadDashboard();
  }, [loadDashboard]));

  const refresh = async () => {
    setRefreshing(true);
    await loadDashboard();
    setRefreshing(false);
  };

  const metrics = useMemo(() => {
    const start = getPeriodStart(period);
    const inPeriod = bookings.filter((booking) => new Date(booking.created_at) >= start);
    const confirmed = inPeriod.filter((booking) => booking.status === 'confirmed');
    const pending = inPeriod.filter((booking) => booking.status === 'completed');
    const earnings = confirmed.reduce((sum, booking) => sum + Number(booking.pro_payout_dop || 0), 0);
    const pendingAmount = pending.reduce((sum, booking) => sum + Number(booking.pro_payout_dop || 0), 0);
    const rangeDays = period === '7d' ? 7 : period === '30d' ? 30 : 90;
    const bucketDays = rangeDays / 7;
    const rangeStart = Date.now() - (rangeDays - 1) * DAY_MS;
    const days = Array.from({ length: 7 }, (_, index) => {
      const bucketStart = rangeStart + index * bucketDays * DAY_MS;
      const bucketEnd = index === 6 ? Date.now() + DAY_MS : rangeStart + (index + 1) * bucketDays * DAY_MS;
      const amount = confirmed
        .filter((booking) => {
          const earnedAt = new Date(booking.confirmed_at ?? booking.created_at).getTime();
          return earnedAt >= bucketStart && earnedAt < bucketEnd;
        })
        .reduce((sum, booking) => sum + Number(booking.pro_payout_dop || 0), 0);
      const date = new Date(bucketStart);
      const label = period === '7d'
        ? shortDay(date)
        : new Intl.DateTimeFormat('es-DO', { timeZone: TIME_ZONE, day: 'numeric', month: 'short' }).format(date);
      return { key: `${period}-${index}`, label, amount };
    });
    const maxAmount = Math.max(...days.map((day) => day.amount), 1);
    const average = confirmed.length ? earnings / confirmed.length : 0;
    const recent = bookings.filter((booking) => ['confirmed', 'completed'].includes(booking.status)).slice(0, 5);
    return {
      earnings,
      pendingAmount,
      confirmedCount: confirmed.length,
      pendingCount: pending.length,
      average,
      days,
      maxAmount,
      recent,
    };
  }, [bookings, period]);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={RoleThemes.pro.accent} />
        <Text style={styles.loadingText}>Preparando tu resumen...</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={RoleThemes.pro.accent} />}
    >
      <BrandScreenHeader
        role="pro"
        eyebrow="TU ACTIVIDAD"
        title={profile?.full_name ? `Hola, ${profile.full_name.split(' ')[0]}` : 'Tu resumen'}
        subtitle="Controla tus servicios, ganancias y rendimiento en Klipp."
      />

      {error ? (
        <View style={styles.errorCard}>
          <Text style={styles.errorTitle}>No pudimos actualizar todos tus datos</Text>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => void loadDashboard()}><Text style={styles.retry}>Reintentar</Text></Pressable>
        </View>
      ) : null}

      <View style={styles.periodRow}>
        <Text style={styles.sectionTitle}>Resumen de ganancias</Text>
        <View style={styles.periodPicker}>
          {(['7d', '30d', '90d'] as Period[]).map((value) => (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: period === value }}
              onPress={() => setPeriod(value)}
              style={[styles.periodButton, period === value && styles.periodButtonActive]}
            >
              <Text style={[styles.periodText, period === value && styles.periodTextActive]}>{periodLabels[value]}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={styles.earningsCard}>
        <View style={styles.earningsTopline}>
          <Text style={styles.earningsLabel}>GANANCIAS CONFIRMADAS</Text>
          <View style={styles.earningsIcon}><Text style={styles.earningsIconText}>↗</Text></View>
        </View>
        <Text style={styles.earningsAmount}>{formatDop(metrics.earnings)}</Text>
        <Text style={styles.earningsCaption}>Tu parte de los servicios confirmados por clientes</Text>
        <View style={styles.earningsDivider} />
        <View style={styles.earningsFooter}>
          <View>
            <Text style={styles.earningsFooterLabel}>Servicios confirmados</Text>
            <Text style={styles.earningsFooterValue}>{metrics.confirmedCount}</Text>
          </View>
          <View>
            <Text style={styles.earningsFooterLabel}>Promedio por servicio</Text>
            <Text style={styles.earningsFooterValue}>{formatDop(metrics.average)}</Text>
          </View>
        </View>
      </View>

      <View style={styles.statsGrid}>
        <View style={styles.statCard}>
          <View style={[styles.statDot, { backgroundColor: '#D49700' }]} />
          <Text style={styles.statLabel}>Pendiente de confirmación</Text>
          <Text style={styles.statValue}>{formatDop(metrics.pendingAmount)}</Text>
          <Text style={styles.statHint}>{metrics.pendingCount} servicios completados</Text>
        </View>
        <View style={styles.statCard}>
          <View style={[styles.statDot, { backgroundColor: RoleThemes.pro.accent }]} />
          <Text style={styles.statLabel}>Tu valoración</Text>
          <Text style={styles.statValue}>{rating == null ? '—' : rating.toFixed(2)} <Text style={styles.star}>★</Text></Text>
          <Text style={styles.statHint}>{ratingCount} opiniones recibidas</Text>
        </View>
      </View>

      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.sectionTitle}>Tu actividad</Text>
            <Text style={styles.sectionSubtitle}>{`Ganancias confirmadas · ${periodLabels[period]}`}</Text>
          </View>
          <View style={styles.chartLegend}><View style={styles.legendDot} /><Text style={styles.legendText}>Ganancias</Text></View>
        </View>
        <View style={styles.chart}>
          {metrics.days.map((day) => (
            <View key={day.key} style={styles.chartColumn}>
              <Text style={styles.chartAmount}>{day.amount > 0 ? new Intl.NumberFormat('es-DO', { notation: 'compact', maximumFractionDigits: 1 }).format(day.amount) : ''}</Text>
              <View style={styles.barTrack}>
                <View style={[styles.bar, { height: Math.max(day.amount > 0 ? 8 : 2, (day.amount / metrics.maxAmount) * 112) }]} />
              </View>
              <Text style={styles.chartDay}>{day.label}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.walletCard}>
        <View style={styles.walletHeader}>
          <View style={styles.walletIcon}><Text style={styles.walletIconText}>₱</Text></View>
          <View style={styles.walletCopy}>
            <Text style={styles.walletTitle}>Tu monedero Klipp</Text>
            <Text style={styles.walletSubtitle}>Retira tus ganancias cuando alcances el mínimo.</Text>
          </View>
          <View style={styles.comingBadge}><Text style={styles.comingText}>PRÓXIMAMENTE</Text></View>
        </View>
        <View style={styles.walletNotice}>
          <Text style={styles.walletNoticeTitle}>Estamos preparando las retiradas</Text>
          <Text style={styles.walletNoticeText}>Tus ganancias confirmadas se muestran aquí. La retirada de dinero se activará cuando conectemos un proveedor de pagos y verifiquemos tu método de cobro. No mostramos un saldo retirable hasta que esté respaldado por el registro financiero.</Text>
        </View>
        <View style={styles.walletFooter}>
          <Text style={styles.walletFooterText}>Retirada bajo demanda · Mínimo configurable</Text>
          <Text style={styles.walletLock}>⌑</Text>
        </View>
      </View>

      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.sectionTitle}>Servicios recientes</Text>
            <Text style={styles.sectionSubtitle}>Tus últimos servicios completados</Text>
          </View>
        </View>
        {metrics.recent.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>Aquí aparecerán tus servicios</Text>
            <Text style={styles.emptyText}>Cuando completes tu primer servicio, podrás consultar aquí tus ganancias y actividad.</Text>
          </View>
        ) : metrics.recent.map((booking) => (
          <View key={booking.id} style={styles.serviceRow}>
            <View style={styles.serviceIcon}><Text style={styles.serviceIconText}>✓</Text></View>
            <View style={styles.serviceCopy}>
              <Text style={styles.serviceName}>{booking.service_types?.name ?? 'Servicio Klipp'}</Text>
              <Text style={styles.serviceDate}>{formatBusinessDate(booking.confirmed_at ?? booking.completed_at ?? booking.scheduled_start)}</Text>
            </View>
            <View style={styles.serviceAmount}>
              <Text style={styles.serviceMoney}>{formatDop(Number(booking.pro_payout_dop || 0))}</Text>
              <Text style={[styles.serviceStatus, booking.status === 'confirmed' ? styles.confirmedStatus : styles.pendingStatus]}>
                {booking.status === 'confirmed' ? 'Confirmado' : 'Pendiente'}
              </Text>
            </View>
          </View>
        ))}
      </View>
      <Text style={styles.disclaimer}>Las cifras reflejan servicios confirmados en los últimos 90 días y no representan fondos disponibles para retirada.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: RoleThemes.pro.canvas },
  content: { paddingBottom: 36, gap: 16 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: RoleThemes.pro.canvas },
  loadingText: { color: KlippColors.muted, fontSize: 13, fontWeight: '600' },
  periodRow: { paddingHorizontal: 20, gap: 12 },
  sectionTitle: { color: KlippColors.navy, fontSize: 18, fontWeight: '900', letterSpacing: -0.3 },
  sectionSubtitle: { color: KlippColors.muted, fontSize: 12, marginTop: 4 },
  periodPicker: { flexDirection: 'row', backgroundColor: '#E8EFEC', borderRadius: 13, padding: 3, gap: 3 },
  periodButton: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 10 },
  periodButtonActive: { backgroundColor: '#FFFFFF', shadowColor: '#173B34', shadowOpacity: 0.08, shadowRadius: 5, elevation: 1 },
  periodText: { color: '#667C75', fontSize: 12, fontWeight: '700' },
  periodTextActive: { color: '#087A63' },
  earningsCard: { marginHorizontal: 20, backgroundColor: '#123F35', borderRadius: 24, padding: 21, shadowColor: '#123F35', shadowOpacity: 0.14, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 4 },
  earningsTopline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  earningsLabel: { color: '#B9DED1', fontSize: 10, fontWeight: '900', letterSpacing: 1.1 },
  earningsIcon: { width: 31, height: 31, borderRadius: 11, backgroundColor: '#245B4E', alignItems: 'center', justifyContent: 'center' },
  earningsIconText: { color: '#C8F5E5', fontSize: 20, fontWeight: '800' },
  earningsAmount: { color: '#FFFFFF', fontSize: 32, fontWeight: '900', letterSpacing: -1, marginTop: 12 },
  earningsCaption: { color: '#C2D9D1', fontSize: 12, marginTop: 5 },
  earningsDivider: { height: 1, backgroundColor: '#356458', marginVertical: 18 },
  earningsFooter: { flexDirection: 'row', justifyContent: 'space-between' },
  earningsFooterLabel: { color: '#B9DED1', fontSize: 11, fontWeight: '600' },
  earningsFooterValue: { color: '#FFFFFF', fontSize: 17, fontWeight: '800', marginTop: 5 },
  statsGrid: { flexDirection: 'row', paddingHorizontal: 20, gap: 12 },
  statCard: { flex: 1, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: KlippColors.border, borderRadius: 18, padding: 15, minHeight: 125 },
  statDot: { width: 7, height: 7, borderRadius: 9, marginBottom: 10 },
  statLabel: { color: KlippColors.muted, fontSize: 11, fontWeight: '700', lineHeight: 16, minHeight: 32 },
  statValue: { color: KlippColors.navy, fontSize: 19, fontWeight: '900', marginTop: 5 },
  statHint: { color: KlippColors.muted, fontSize: 10, marginTop: 4 },
  star: { color: '#D49700', fontSize: 16 },
  sectionCard: { marginHorizontal: 20, padding: 18, backgroundColor: '#FFFFFF', borderRadius: 20, borderWidth: 1, borderColor: KlippColors.border },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  chartLegend: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 7, height: 7, borderRadius: 8, backgroundColor: '#0F987A' },
  legendText: { color: KlippColors.muted, fontSize: 10, fontWeight: '700' },
  chart: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', height: 160, marginTop: 20, gap: 8 },
  chartColumn: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%', gap: 7 },
  chartAmount: { color: KlippColors.muted, fontSize: 9, height: 12 },
  barTrack: { height: 112, width: '100%', justifyContent: 'flex-end', alignItems: 'center', backgroundColor: '#F1F6F4', borderRadius: 8, overflow: 'hidden' },
  bar: { width: '72%', minHeight: 2, backgroundColor: '#0F987A', borderTopLeftRadius: 7, borderTopRightRadius: 7 },
  chartDay: { color: KlippColors.muted, fontSize: 10, fontWeight: '700', textTransform: 'capitalize' },
  walletCard: { marginHorizontal: 20, padding: 18, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DCEBE5', gap: 15 },
  walletHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  walletIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#E8F6F1', alignItems: 'center', justifyContent: 'center' },
  walletIconText: { color: '#087A63', fontSize: 21, fontWeight: '900' },
  walletCopy: { flex: 1, gap: 3 },
  walletTitle: { color: KlippColors.navy, fontSize: 15, fontWeight: '900' },
  walletSubtitle: { color: KlippColors.muted, fontSize: 11, lineHeight: 16 },
  comingBadge: { backgroundColor: '#FFF5D9', paddingHorizontal: 7, paddingVertical: 5, borderRadius: 8 },
  comingText: { color: '#946200', fontSize: 8, fontWeight: '900', letterSpacing: 0.3 },
  walletNotice: { backgroundColor: '#F3F8F6', padding: 13, borderRadius: 13, gap: 5 },
  walletNoticeTitle: { color: '#173B34', fontSize: 12, fontWeight: '900' },
  walletNoticeText: { color: '#5D716A', fontSize: 11, lineHeight: 17 },
  walletFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  walletFooterText: { color: KlippColors.muted, fontSize: 10, fontWeight: '700' },
  walletLock: { color: '#8DA49B', fontSize: 17 },
  serviceRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, borderTopWidth: 1, borderTopColor: '#EEF1F4', gap: 10 },
  serviceIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#E8F6F1', alignItems: 'center', justifyContent: 'center' },
  serviceIconText: { color: '#087A63', fontSize: 15, fontWeight: '900' },
  serviceCopy: { flex: 1, gap: 3 },
  serviceName: { color: KlippColors.navy, fontSize: 12, fontWeight: '800' },
  serviceDate: { color: KlippColors.muted, fontSize: 10 },
  serviceAmount: { alignItems: 'flex-end', gap: 3 },
  serviceMoney: { color: KlippColors.navy, fontSize: 12, fontWeight: '900' },
  serviceStatus: { fontSize: 9, fontWeight: '800' },
  confirmedStatus: { color: '#087A63' },
  pendingStatus: { color: '#A86B00' },
  emptyState: { paddingVertical: 26, alignItems: 'center', gap: 5 },
  emptyTitle: { color: KlippColors.navy, fontSize: 13, fontWeight: '800' },
  emptyText: { color: KlippColors.muted, fontSize: 11, textAlign: 'center', lineHeight: 17, maxWidth: 280 },
  errorCard: { marginHorizontal: 20, padding: 14, backgroundColor: '#FFF1F0', borderRadius: 14, gap: 5 },
  errorTitle: { color: '#9F241B', fontSize: 12, fontWeight: '900' },
  errorText: { color: '#9F241B', fontSize: 11 },
  retry: { color: '#9F241B', fontSize: 12, fontWeight: '900', marginTop: 5 },
  disclaimer: { marginHorizontal: 22, color: KlippColors.muted, fontSize: 10, lineHeight: 15, textAlign: 'center' },
});
