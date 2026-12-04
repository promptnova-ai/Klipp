import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';

import { KlippColors, RoleThemes } from '@/lib/brand';
import { KlippTextField, PrimaryButton, StatusPill, SurfaceCard } from '@/components/ui-primitives';
import { supabase } from '../../lib/supabase';

type RefundablePayment = {
  payment_id: string;
  booking_id: string;
  booking_status: string;
  client_name: string | null;
  professional_name: string | null;
  provider: string;
  payment_status: string;
  amount_dop: number;
  amount_minor: number;
  currency: string;
  payment_intent_id: string;
  refunded_minor: number;
  reserved_minor: number;
  remaining_minor: number;
  created_at: string;
};

function money(minor: number) {
  return new Intl.NumberFormat('es-DO', { style: 'currency', currency: 'DOP' }).format(minor / 100);
}

function paymentStatusLabel(status: string) {
  if (status === 'held') return 'RETENIDO';
  if (status === 'released') return 'LIBERADO';
  if (status === 'refunded') return 'DEVUELTO';
  return status.toUpperCase();
}

export function AdminFinancePanel({ canReconcile = false }: { canReconcile?: boolean }) {
  const [payments, setPayments] = useState<RefundablePayment[]>([]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: loadError } = await supabase.rpc('admin_list_stripe_refundable_payments', { p_limit: 150 });
      if (loadError) throw loadError;
      setPayments((data ?? []) as RefundablePayment[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos consultar los pagos.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(loadPayments);
  }, [loadPayments]);

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return term ? payments.filter((payment) =>
      `${payment.client_name ?? ''} ${payment.professional_name ?? ''} ${payment.booking_id} ${payment.payment_id}`.toLocaleLowerCase().includes(term),
    ) : payments;
  }, [payments, search]);

  const submitRefund = (payment: RefundablePayment) => {
    const rawAmount = (amounts[payment.payment_id] ?? String(payment.remaining_minor / 100)).trim().replace(',', '.');
    const parts = rawAmount.match(/^(\\d+)(?:\\.(\\d{1,2}))?$/);
    const amountMinor = parts ? Number(parts[1]) * 100 + Number((parts[2] ?? '').padEnd(2, '0')) : 0;
    const reason = (reasons[payment.payment_id] ?? '').trim();
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || amountMinor > payment.remaining_minor) {
      setError('El importe debe ser mayor que cero y no superar el saldo reembolsable.');
      return;
    }
    if (reason.length < 5) {
      setError('Explica el motivo de la devolución (mínimo 5 caracteres).');
      return;
    }

    Alert.alert(
      'Confirmar devolución',
      `Se solicitará a Stripe devolver ${money(amountMinor)} a la tarjeta original. Esta operación no se puede deshacer desde Klipp. ¿Continuar?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Confirmar devolución', style: 'destructive', onPress: () => {
          void (async () => {
            if (busyId) return;
            setBusyId(payment.payment_id);
            setError(null);
            setNotice(null);
            try {
              const { data, error: invokeError } = await supabase.functions.invoke('stripe-create-refund', {
                body: { paymentId: payment.payment_id, amountMinor, reason },
              });
              if (invokeError) throw invokeError;
              if (!data?.refundRequestId) throw new Error(data?.error ?? 'Stripe no devolvió una referencia de devolución.');
              setNotice(`Devolución enviada a Stripe: ${money(amountMinor)} · estado ${data.status ?? 'pendiente'} · referencia ${data.refundId}`);
              setAmounts((current) => ({ ...current, [payment.payment_id]: '' }));
              setReasons((current) => ({ ...current, [payment.payment_id]: '' }));
              await loadPayments();
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : 'No se pudo tramitar la devolución.');
            } finally {
              setBusyId(null);
            }
          })();
        } },
      ],
    );
  };

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <View style={styles.copy}>
          <Text style={styles.title}>Pagos y devoluciones</Text>
          <Text style={styles.body}>Consulta los cobros Stripe y tramita devoluciones totales o parciales. Cada operación requiere motivo y queda auditada.</Text>
        </View>
        <PrimaryButton title="Actualizar" variant="secondary" onPress={() => void loadPayments()} disabled={loading} accentColor={RoleThemes.admin.accentStrong} />
      </View>
      <KlippTextField label="Buscar por cliente, profesional o referencia" onChangeText={setSearch} value={search} placeholder="Nombre o ID de reserva" />
      {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {notice && <Text accessibilityRole="status" style={styles.notice}>{notice}</Text>}
      {loading ? <ActivityIndicator color={RoleThemes.admin.accentStrong} /> : filtered.length === 0 ? (
        <Text style={styles.empty}>No hay pagos Stripe disponibles para mostrar.</Text>
      ) : filtered.map((payment) => (
        <SurfaceCard key={payment.payment_id} style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.paymentTitle}>{payment.client_name || 'Cliente'}</Text>
            <StatusPill label={paymentStatusLabel(payment.payment_status)} tone={payment.payment_status === 'refunded' ? 'success' : 'info'} />
          </View>
          <Text style={styles.body}>Reserva {payment.booking_id.slice(0, 8)} · {payment.booking_status}</Text>
          <Text style={styles.body}>Profesional: {payment.professional_name || 'Sin asignar'}</Text>
          <View style={styles.amountRow}>
            <View><Text style={styles.label}>Cobrado</Text><Text style={styles.amount}>{money(payment.amount_minor)}</Text></View>
            <View><Text style={styles.label}>Devuelto</Text><Text style={styles.amount}>{money(payment.refunded_minor)}</Text></View>
            <View><Text style={styles.label}>En curso</Text><Text style={styles.amount}>{money(payment.reserved_minor)}</Text></View>
            <View><Text style={styles.label}>Disponible</Text><Text style={styles.amount}>{money(payment.remaining_minor)}</Text></View>
          </View>
          <Text style={styles.meta}>Creado: {new Date(payment.created_at).toLocaleString('es-DO')}</Text>
          {canReconcile && payment.remaining_minor > 0 && payment.payment_status !== 'refunded' && (
            <View style={styles.refundForm}>
              <KlippTextField
                label="Importe a devolver · DOP"
                keyboardType="decimal-pad"
                value={amounts[payment.payment_id] ?? String(payment.remaining_minor / 100)}
                onChangeText={(value) => setAmounts((current) => ({ ...current, [payment.payment_id]: value }))}
              />
              <KlippTextField
                label="Motivo obligatorio"
                multiline
                value={reasons[payment.payment_id] ?? ''}
                onChangeText={(value) => setReasons((current) => ({ ...current, [payment.payment_id]: value }))}
                placeholder="Ej. Servicio cancelado / reclamación aceptada"
                inputStyle={{ minHeight: 72, textAlignVertical: 'top' }}
              />
              <PrimaryButton
                title={busyId === payment.payment_id ? 'Enviando devolución…' : 'Devolver a tarjeta original'}
                onPress={() => submitRefund(payment)}
                loading={busyId === payment.payment_id}
                disabled={busyId !== null || !canReconcile}
                accentColor={RoleThemes.admin.accentStrong}
              />
            </View>
          )}
          {!canReconcile && <Text style={styles.meta}>Tu perfil permite consultar pagos, pero no tramitar devoluciones.</Text>}
        </SurfaceCard>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  copy: { flex: 1, gap: 4 },
  title: { color: KlippColors.navy, fontSize: 18, fontWeight: '800' },
  body: { color: KlippColors.muted, fontSize: 13, lineHeight: 19 },
  label: { color: KlippColors.slate, fontSize: 11, fontWeight: '700' },
  amount: { color: KlippColors.navy, fontSize: 15, fontWeight: '800' },
  amountRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingVertical: 8 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  paymentTitle: { color: KlippColors.navy, fontSize: 15, fontWeight: '800', flex: 1 },
  meta: { color: KlippColors.muted, fontSize: 11 },
  refundForm: { borderTopWidth: 1, borderTopColor: KlippColors.border, paddingTop: 12, gap: 10 },
  card: { padding: 14, gap: 10, borderWidth: 1, borderColor: KlippColors.border, borderRadius: 16, backgroundColor: KlippColors.white },
  empty: { color: KlippColors.muted, fontSize: 13, paddingVertical: 12 },
  error: { color: KlippColors.danger, fontSize: 13 },
  notice: { color: KlippColors.success, fontSize: 13 },
});
