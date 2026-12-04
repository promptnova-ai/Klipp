import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { RoleGuard } from '@/components/role-guard';
import { PrimaryButton, SurfaceCard } from '@/components/ui-primitives';
import { KlippColors } from '@/lib/brand';
import { formatDop } from '@/lib/format';
import { supabase } from '../../lib/supabase';
import { useAuth } from '@/components/auth-provider';

type PaymentResult = {
  id: string;
  booking_id: string;
  amount_dop: number;
  status: 'pending' | 'held' | 'released' | 'voided' | 'refunded' | 'failed';
  response_message: string | null;
  captured_at: string | null;
  void_required_at: string | null;
  voided_at: string | null;
  refund_required_at: string | null;
  reconciliation_required_at: string | null;
};

export function AzulReturnScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ paymentId?: string; status?: string }>();
  const paymentId = typeof params.paymentId === 'string' ? params.paymentId : '';
  const returnStatus = typeof params.status === 'string' ? params.status : '';
  const { session } = useAuth();
  const [payment, setPayment] = useState<PaymentResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!paymentId || !session?.user.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { data, error: paymentError } = await supabase
        .from('payments')
        .select('id, booking_id, amount_dop, status, response_message, captured_at, void_required_at, voided_at, refund_required_at, reconciliation_required_at')
        .eq('id', paymentId)
        .maybeSingle();
      if (paymentError) throw paymentError;
      setPayment((data ?? null) as PaymentResult | null);
      if (!data) setError('No encontramos este pago en tu cuenta. Consulta el estado desde Mis reservas.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos consultar el estado del pago.');
    } finally {
      setLoading(false);
    }
  }, [paymentId, session?.user.id]);

  useEffect(() => {
    void Promise.resolve().then(() => refresh());
  }, [refresh]);

  const paymentReviewRequired = Boolean(payment?.refund_required_at || payment?.reconciliation_required_at || payment?.void_required_at);
  const title = loading
    ? 'Verificando tu pago'
    : payment?.void_required_at
      ? 'Anulación en curso'
      : payment?.refund_required_at
        ? 'Devolución pendiente'
        : payment?.reconciliation_required_at
          ? 'Pago en revisión'
          : payment?.status === 'voided'
            ? 'Autorización anulada'
            : payment?.status === 'refunded'
              ? 'Reembolso confirmado'
              : payment?.status === 'held'
                ? 'Importe autorizado'
                : payment?.status === 'released'
                  ? 'Pago capturado'
                  : payment?.status === 'failed'
                    ? 'Pago no aprobado'
                    : returnStatus === 'cancelled'
                      ? 'Pago no completado'
                      : 'Pago pendiente de confirmación';
  const message = loading
    ? 'Estamos consultando el estado directamente con Klipp.'
    : payment?.void_required_at
      ? 'Klipp está solicitando a AZUL que anule la autorización. No vuelvas a pagar; actualizaremos el estado cuando AZUL responda.'
      : payment?.refund_required_at
        ? 'La operación requiere una devolución. El equipo financiero está gestionando la operación con AZUL.'
        : payment?.reconciliation_required_at
          ? 'La respuesta de AZUL necesita conciliación. No vuelvas a pagar; el equipo de Klipp revisará el caso.'
          : payment?.status === 'voided'
            ? 'La autorización se ha anulado. No se realizará el cargo.'
            : payment?.status === 'refunded'
              ? 'AZUL ha confirmado la devolución.'
              : payment?.status === 'held'
                ? 'AZUL ha autorizado temporalmente el importe, pero todavía no lo ha cobrado. La solicitud se ha enviado a los profesionales disponibles.'
                : payment?.status === 'released'
                  ? 'AZUL ha capturado el pago después de que confirmaras que el servicio se completó.'
                  : payment?.status === 'failed'
                    ? 'AZUL no aprobó el pago. Puedes volver a intentarlo desde la reserva si esta sigue activa.'
                    : returnStatus === 'cancelled'
                      ? 'Saliste de la página de AZUL antes de completar el pago. No repitas el intento; esperamos la confirmación del proveedor y, si no llega, se abrirá una conciliación.'
                      : returnStatus === 'authorized'
                        ? 'AZUL ha autorizado el importe. Estamos actualizando tu reserva.'
                        : 'Todavía no tenemos una confirmación definitiva. No repitas el pago hasta actualizar el estado.';

  return (
    <RoleGuard role="client">
      <View style={styles.page}>
        <View style={styles.brand}><Text style={styles.wordmark}>Klipp</Text><Text style={styles.eyebrow}>PAGOS SEGUROS</Text></View>
        <SurfaceCard style={styles.card}>
          {loading ? <ActivityIndicator color={KlippColors.blueDark} size="large" /> : null}
          <Text accessibilityRole="header" style={styles.title}>{!paymentId ? 'Referencia no válida' : title}</Text>
          <Text style={styles.body}>{!paymentId ? 'No recibimos una referencia de pago válida.' : message}</Text>
          {payment && <View style={styles.amountRow}><Text style={styles.label}>Importe</Text><Text style={styles.amount}>{formatDop(payment.amount_dop)}</Text></View>}
          {payment?.response_message ? <Text style={styles.detail}>{payment.response_message}</Text> : null}
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <PrimaryButton title="Actualizar estado" variant="secondary" disabled={loading || !paymentId} onPress={() => void refresh()} />
          <PrimaryButton title="Ver mis reservas" onPress={() => router.replace('/(client)/bookings')} />
        </SurfaceCard>
        <Text style={styles.footer}>Klipp nunca almacena el número ni el código de seguridad de tu tarjeta.</Text>
      </View>
    </RoleGuard>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, minHeight: '100%', justifyContent: 'center', alignItems: 'center', padding: 22, gap: 20, backgroundColor: KlippColors.canvas },
  brand: { alignItems: 'center', gap: 4 },
  wordmark: { color: KlippColors.navy, fontSize: 28, fontWeight: '900', letterSpacing: -1 },
  eyebrow: { color: KlippColors.blueDark, fontSize: 10, fontWeight: '800', letterSpacing: 2 },
  card: { width: '100%', maxWidth: 480, padding: 24, gap: 16 },
  title: { color: KlippColors.navy, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  body: { color: KlippColors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  amountRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 13, borderRadius: 12, backgroundColor: KlippColors.surfaceBlue },
  label: { color: KlippColors.muted, fontSize: 13, fontWeight: '700' },
  amount: { color: KlippColors.navy, fontSize: 18, fontWeight: '900' },
  detail: { color: KlippColors.muted, fontSize: 12, lineHeight: 18 },
  error: { color: KlippColors.danger, fontSize: 13, lineHeight: 19 },
  footer: { color: KlippColors.muted, fontSize: 11, lineHeight: 16, textAlign: 'center', maxWidth: 420 },
});
