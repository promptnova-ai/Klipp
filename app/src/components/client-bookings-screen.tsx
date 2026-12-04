import { useCallback, useEffect, useRef, useState } from 'react';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, Platform, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { useAuth } from '@/components/auth-provider';
import { BrandScreenHeader } from '@/components/brand-screen-header';
import { KlippColors } from '@/lib/brand';
import { EmptyState, KlippBottomSheet, KlippChip, KlippTextField, PrimaryButton, StatusPill, SurfaceCard } from '@/components/ui-primitives';
import { supabase } from '../../lib/supabase';
import { formatBusinessDate, formatDop } from '@/lib/format';
import type { Booking, BookingStatus, ProCard, Review } from '@/lib/types';

type ClientBooking = Booking & {
  service_types: { name: string } | null;
  pricing_tiers: { label: string } | null;
  addresses: { label: string | null; street: string | null; references_text: string | null } | null;
};
type LocationPoint = { latitude: number; longitude: number };
type QueueInfo = { previous_stops: number; previous_service_in_progress: boolean; departure_window: string };
type BookingMessage = { id: number; booking_id: string; sender_id: string; body: string; created_at: string };
type PaymentSummary = { id: string; booking_id: string; provider: string; amount_dop: number; status: 'pending' | 'held' | 'released' | 'voided' | 'refunded' | 'failed'; created_at: string; held_at: string | null; released_at: string | null; captured_at: string | null; void_required_at: string | null; voided_at: string | null; azul_order_id: string | null; refund_required_at: string | null; reconciliation_required_at: string | null; response_message: string | null; checkout_session_consumed_at: string | null };

const statusLabels: Record<BookingStatus, string> = {
  requested: 'Solicitud enviada',
  payment_pending: 'Pago pendiente',
  awaiting_payment: 'Pago pendiente (reserva anterior)',
  scheduled: 'Programada',
  en_route: 'En camino',
  arrived: 'Profesional en el lugar',
  in_progress: 'Servicio en curso',
  completed: 'Servicio terminado',
  confirmed: 'Servicio confirmado',
  cancelled: 'Cancelada',
  disputed: 'En revisión',
  expired: 'Expirada',
};

export function ClientBookingsScreen() {
  const router = useRouter();
  const { bookingId: requestedBookingId } = useLocalSearchParams<{ bookingId?: string }>();
  const deepLinkChatHandled = useRef<string | null>(null);
  const { session } = useAuth();
  const userId = session?.user.id;
  const [bookings, setBookings] = useState<ClientBooking[]>([]);
  const [pros, setPros] = useState<Record<string, ProCard>>({});
  const [payments, setPayments] = useState<Record<string, PaymentSummary>>({});
  const [reviews, setReviews] = useState<Record<string, Review>>({});
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [tracking, setTracking] = useState<Record<string, LocationPoint>>({});
  const [queueInfo, setQueueInfo] = useState<Record<string, QueueInfo>>({});
  const [messages, setMessages] = useState<Record<string, BookingMessage[]>>({});
  const [messageDrafts, setMessageDrafts] = useState<Record<string, string>>({});
  const [openChatId, setOpenChatId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);
  const [sendingMessageId, setSendingMessageId] = useState<string | null>(null);
  const sendingMessageLock = useRef(new Set<string>());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadBookings = useCallback(async () => {
    if (!userId) { setBookings([]); setLoading(false); return; }
    setError(null);
    try {
    const { data, error: queryError } = await supabase
      .from('bookings')
      .select('id, client_id, pro_id, service_type_id, pricing_tier_id, pro_service_id, address_id, client_lat, client_lng, address_text, landmark_notes, assignment_mode, status, scheduled_start, est_minutes, price_dop, commission_pct, commission_dop, pro_payout_dop, notes, created_at, accepted_at, en_route_at, arrived_at, started_at, completed_at, confirmed_at, cancelled_at, cancelled_by, cancel_reason, service_types(name), pricing_tiers(label), addresses(label, street, references_text)')
      .eq('client_id', userId)
      .order('scheduled_start', { ascending: false });
    if (queryError) {
      setError(queryError.message);
      setLoading(false);
      return;
    }
    const bookingRows = (data ?? []) as unknown as ClientBooking[];
    setBookings(bookingRows);
    if (bookingRows.length) {
      const bookingIds = bookingRows.map((booking) => booking.id);
      const [reviewResult, proResult, paymentResult] = await Promise.all([
        supabase.from('reviews').select('id, booking_id, client_id, pro_id, rating, comment, created_at').in('booking_id', bookingIds),
        supabase.rpc('get_client_booking_pro_cards', { p_booking_ids: bookingIds }),
        supabase.from('payments').select('id, booking_id, provider, amount_dop, status, created_at, held_at, released_at, captured_at, void_required_at, voided_at, azul_order_id, refund_required_at, reconciliation_required_at, response_message, checkout_session_consumed_at').in('booking_id', bookingIds).order('created_at', { ascending: false }),
      ]);
      if (reviewResult.error || proResult.error || paymentResult.error) setError(reviewResult.error?.message ?? proResult.error?.message ?? paymentResult.error?.message ?? 'No pudimos cargar los detalles.');
      if (!reviewResult.error) setReviews(Object.fromEntries(((reviewResult.data ?? []) as Review[]).map((review) => [review.booking_id, review])));
      if (!proResult.error) setPros(Object.fromEntries(((proResult.data ?? []) as ProCard[]).map((pro) => [pro.pro_id, pro])));
      if (!paymentResult.error) {
        const latestPayments = new Map<string, PaymentSummary>();
        for (const payment of (paymentResult.data ?? []) as PaymentSummary[]) {
          if (!latestPayments.has(payment.booking_id)) latestPayments.set(payment.booking_id, payment);
        }
        setPayments(Object.fromEntries(latestPayments));
      }
    } else {
      setReviews({});
      setPros({});
      setPayments({});
    }
    const scheduledBookings = bookingRows.filter((booking) => booking.status === 'scheduled' && booking.pro_id);
    const queueResults = await Promise.all(scheduledBookings.map(async (booking) => {
      const { data, error: queueError } = await supabase.rpc('get_booking_queue_info', { p_booking_id: booking.id });
      if (queueError) return { bookingId: booking.id, error: queueError.message };
      const first = (data ?? [])[0] as QueueInfo | undefined;
      return { bookingId: booking.id, info: first };
    }));
    const queueErrors = queueResults.flatMap((result) => 'error' in result ? [result.error] : []);
    const firstQueueError = queueErrors[0];
    if (firstQueueError) setError(firstQueueError);
    setQueueInfo(Object.fromEntries(queueResults.flatMap((result) =>
      'info' in result && result.info ? [[result.bookingId, result.info]] : [],
    )));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos cargar tus reservas. Comprueba tu conexión e inténtalo de nuevo.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useFocusEffect(useCallback(() => { void loadBookings(); }, [loadBookings]));

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active || !requestedBookingId || deepLinkChatHandled.current === requestedBookingId) return;
      if (!bookings.some((booking) => booking.id === requestedBookingId)) return;

      deepLinkChatHandled.current = requestedBookingId;
      setOpenChatId(requestedBookingId);
      void supabase
        .from('messages')
        .select('id, booking_id, sender_id, body, created_at')
        .eq('booking_id', requestedBookingId)
        .order('created_at', { ascending: true })
        .limit(20)
        .then(({ data, error: messagesError }) => {
          if (!active) return;
          if (messagesError) setError(messagesError.message);
          else setMessages((current) => ({ ...current, [requestedBookingId]: (data ?? []) as BookingMessage[] }));
        }, (cause: unknown) => {
          if (active) setError(cause instanceof Error ? cause.message : 'No pudimos cargar el chat de esta reserva.');
        });
    });
    return () => { active = false; };
  }, [requestedBookingId, bookings]);

  useEffect(() => {
    if (!session?.user.id) return;
    const channel = supabase
      .channel(`client-bookings:${session.user.id}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'bookings',
        filter: `client_id=eq.${session.user.id}`,
      }, () => { void loadBookings(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [session?.user.id, loadBookings]);

  useEffect(() => {
    const activeBookings = bookings.filter((booking) => booking.status === 'en_route');
    if (activeBookings.length === 0) {
      let active = true;
      void Promise.resolve().then(() => { if (active) setTracking({}); });
      return () => { active = false; };
    }
    const channels = activeBookings.map((booking) => {
      const channel = supabase
        .channel(`tracking:${booking.id}`)
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'pro_locations',
          filter: `booking_id=eq.${booking.id}`,
        }, (payload) => {
          if (payload.eventType === 'DELETE') {
            setTracking((current) => {
              const next = { ...current };
              delete next[booking.id];
              return next;
            });
            return;
          }
          const row = payload.new as { latitude?: number; longitude?: number };
          if (typeof row.latitude === 'number' && typeof row.longitude === 'number') {
            setTracking((current) => ({ ...current, [booking.id]: { latitude: row.latitude!, longitude: row.longitude! } }));
          }
        })
        .subscribe();
      void supabase
        .from('pro_locations')
        .select('latitude, longitude')
        .eq('booking_id', booking.id)
        .maybeSingle()
        .then(({ data, error: locationError }) => {
          if (locationError) setError(locationError.message);
          else if (typeof data?.latitude === 'number' && typeof data.longitude === 'number') {
            setTracking((current) => ({ ...current, [booking.id]: { latitude: data.latitude, longitude: data.longitude } }));
          }
        }, (cause: unknown) => {
          setError(cause instanceof Error ? cause.message : 'No pudimos actualizar la ubicación del profesional.');
        });
      return channel;
    });
    return () => { channels.forEach((channel) => { void supabase.removeChannel(channel); }); };
  }, [bookings]);

  useEffect(() => {
    const activeBookings = bookings.filter((booking) => booking.status === 'en_route');
    const channels = activeBookings.map((booking) => supabase
      .channel(`booking-messages:${booking.id}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `booking_id=eq.${booking.id}`,
      }, (payload) => {
        const message = payload.new as BookingMessage;
        setMessages((current) => {
          const currentMessages = current[booking.id] ?? [];
          if (currentMessages.some((item) => item.id === message.id)) return current;
          return { ...current, [booking.id]: [...currentMessages, message].slice(-20) };
        });
      })
      .subscribe());
    return () => { channels.forEach((channel) => { void supabase.removeChannel(channel); }); };
  }, [bookings]);

  useEffect(() => {
    if (!bookings.some((booking) => booking.status === 'in_progress' || (booking.assignment_mode === 'auto' && booking.status === 'requested'))) return;
    const interval = setInterval(() => setCurrentTime(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, [bookings]);

  async function refresh() {
    setRefreshing(true);
    try {
      await loadBookings();
    } finally {
      setRefreshing(false);
    }
  }

  async function startAzulPayment(bookingId: string) {
    if (busyPaymentId) return;
    setBusyPaymentId(bookingId);
    setError(null);
    setNotice(null);
    try {
      const { data, error: paymentError } = await supabase.functions.invoke('azul-create-checkout', {
        body: { bookingId, platform: Platform.OS === 'web' ? 'web' : 'native' },
      });
      if (paymentError) throw paymentError;
      if (typeof data?.checkoutUrl !== 'string' || !data.checkoutUrl.startsWith('https://')) {
        throw new Error('La pasarela AZUL todavía no está disponible. Tu reserva sigue pendiente y no se ha enviado a profesionales.');
      }

      if (Platform.OS === 'web') {
        window.location.assign(data.checkoutUrl);
        return;
      }

      const redirectUrl = Linking.createURL('payments/azul-return');
      const result = await WebBrowser.openAuthSessionAsync(data.checkoutUrl, redirectUrl);
      if (result.type === 'cancel' || result.type === 'dismiss') {
        setNotice('No completaste el pago. No repitas el intento; esperamos la confirmación de AZUL y, si no llega, se abrirá una conciliación.');
      } else {
        setNotice('Hemos recibido la respuesta de AZUL. Actualizando el estado de tu reserva.');
      }
      await loadBookings();
    } catch (cause) {
      setError(cause instanceof Error
        ? cause.message
        : 'No pudimos iniciar el pago. La reserva sigue pendiente; inténtalo de nuevo más tarde.');
    } finally {
      setBusyPaymentId(null);
    }
  }

  async function confirmService(bookingId: string) {
    if (busyId) return;
    setBusyId(bookingId);
    setError(null);
    try {
      const payment = payments[bookingId];
      if (payment?.provider === 'azul' && payment.status === 'held') {
        const { data: captureData, error: captureError } = await supabase.functions.invoke('azul-process-transaction', {
          body: { action: 'post', paymentId: payment.id },
        });
        if (captureError) throw captureError;
        if (captureData?.success !== true || captureData?.status !== 'paid') {
          throw new Error('AZUL no ha confirmado la captura. La reserva sigue sin confirmarse y el pago puede requerir conciliación.');
        }
      } else if (payment?.provider === 'azul' && payment.status !== 'released') {
        throw new Error('El pago AZUL no está en un estado válido para confirmar el servicio. Contacta con soporte.');
      }
      const { error: rpcError } = await supabase.rpc('advance_booking', { p_booking_id: bookingId, p_new_status: 'confirmed' });
      if (rpcError) setError(rpcError.message);
      else {
        setNotice('Servicio confirmado.');
        await loadBookings();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos confirmar el servicio. Actualiza la reserva antes de volver a intentarlo.');
    } finally {
      setBusyId(null);
    }
  }

  async function submitReview(booking: ClientBooking) {
    if (!session?.user.id || !booking.pro_id || busyId) return;
    const rating = ratings[booking.id] ?? 5;
    setBusyId(booking.id);
    setError(null);
    try {
      const { error: reviewError } = await supabase.from('reviews').insert({
        booking_id: booking.id,
        client_id: session.user.id,
        pro_id: booking.pro_id,
        rating,
        comment: comments[booking.id]?.trim() || null,
      });
      if (reviewError) setError(reviewError.message);
      else {
        setNotice('Gracias por compartir tu reseña.');
        await loadBookings();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos enviar tu reseña. Actualiza la reserva antes de volver a intentarlo.');
    } finally {
      setBusyId(null);
    }
  }

  async function toggleChat(bookingId: string) {
    if (openChatId === bookingId) {
      setOpenChatId(null);
      return;
    }
    setOpenChatId(bookingId);
    setError(null);
    try {
      const { data, error: messagesError } = await supabase
        .from('messages')
        .select('id, booking_id, sender_id, body, created_at')
        .eq('booking_id', bookingId)
        .order('created_at', { ascending: true })
        .limit(20);
      if (messagesError) setError(messagesError.message);
      else setMessages((current) => ({ ...current, [bookingId]: (data ?? []) as BookingMessage[] }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos cargar la conversación.');
    }
  }

  async function sendMessage(bookingId: string) {
    if (!session?.user.id || sendingMessageLock.current.has(bookingId)) return;
    const body = messageDrafts[bookingId]?.trim();
    if (!body) return;
    sendingMessageLock.current.add(bookingId);
    setSendingMessageId(bookingId);
    setError(null);
    try {
      const { data, error: sendError } = await supabase
        .from('messages')
        .insert({ booking_id: bookingId, sender_id: session.user.id, body })
        .select('id, booking_id, sender_id, body, created_at')
        .single();
      if (sendError) setError(sendError.message);
      else if (data) {
        setMessageDrafts((current) => ({ ...current, [bookingId]: '' }));
        setMessages((current) => {
          const currentMessages = current[bookingId] ?? [];
          if (currentMessages.some((item) => item.id === data.id)) return current;
          return { ...current, [bookingId]: [...currentMessages, data as BookingMessage].slice(-20) };
        });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos enviar el mensaje. Comprueba la conversación antes de repetirlo.');
    } finally {
      sendingMessageLock.current.delete(bookingId);
      setSendingMessageId((current) => current === bookingId ? null : current);
    }
  }

  if (loading) return <View style={styles.centered}><ActivityIndicator color={KlippColors.blueDark} /><Text style={styles.body}>Cargando reservas...</Text></View>;

  return (
    <ScrollView contentContainerStyle={styles.page} refreshControl={<RefreshControl onRefresh={() => void refresh()} refreshing={refreshing} tintColor={KlippColors.blueDark} />}>
      <BrandScreenHeader eyebrow="SERVICIOS" title="Mis reservas" subtitle="Consulta el estado de tus servicios." />
      {notice && <Text accessibilityRole="status" style={styles.notice}>{notice}</Text>}
      {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {!error && bookings.length === 0 && <EmptyState title="Todavía no tienes reservas" description="Cuando solicites un servicio, podrás seguirlo aquí." />}
      {bookings.map((booking) => {
        const pro = booking.pro_id ? pros[booking.pro_id] : undefined;
        const review = reviews[booking.id];
        const searching = booking.assignment_mode === 'auto' && booking.status === 'requested';
        const immediateSearch = searching && new Date(booking.scheduled_start).getTime() <= currentTime + 60 * 60 * 1000;
        const canReview = ['completed', 'confirmed'].includes(booking.status) && !!booking.pro_id && !review;
        const statusLabel = searching ? (immediateSearch ? 'Buscando profesional' : 'Reserva en espera') : statusLabels[booking.status];
        const livePoint = tracking[booking.id];
        const hasDestination = typeof booking.client_lat === 'number' && typeof booking.client_lng === 'number';
        const queue = queueInfo[booking.id];
        const eta = livePoint && hasDestination
          ? Math.max(1, Math.round(distanceInKm(livePoint, { latitude: booking.client_lat!, longitude: booking.client_lng! }) / 25 * 60))
          : null;
        const startedAt = booking.started_at ? new Date(booking.started_at).getTime() : null;
        const elapsedMinutes = startedAt ? Math.max(0, Math.floor((currentTime - startedAt) / 60_000)) : 0;
        return (
          <SurfaceCard key={booking.id} style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={styles.serviceHeading}>
                <View style={styles.serviceIcon}>
                  <SymbolView name={{ ios: 'sparkles', android: 'auto_awesome', web: 'auto_awesome' }} tintColor={KlippColors.blueDark} size={19} />
                </View>
                <View style={styles.serviceHeadingCopy}>
                  <Text style={styles.cardTitle}>{booking.service_types?.name ?? 'Servicio de limpieza'}</Text>
                  <Text style={styles.tier}>{booking.pricing_tiers?.label ?? `${booking.est_minutes} min`}</Text>
                </View>
              </View>
              <StatusPill
                label={statusLabel}
                tone={['completed', 'confirmed'].includes(booking.status) ? 'success' : ['cancelled', 'disputed', 'expired'].includes(booking.status) ? 'neutral' : searching ? 'warning' : 'info'}
              />
            </View>
            <View style={styles.cardDivider} />
            <View style={styles.detailRow}>
              <SymbolView name={{ ios: 'calendar', android: 'event', web: 'event' }} tintColor={KlippColors.muted} size={17} />
              <Text style={styles.body}>{formatBusinessDate(booking.scheduled_start)}</Text>
            </View>
            {searching && <Text style={styles.body}>{immediateSearch ? 'Estamos buscando un profesional conectado y disponible. Recibirás la actualización aquí en Klipp.' : 'Klipp buscará un profesional conectado y disponible cuando se acerque la hora del servicio.'}</Text>}
            <View style={styles.detailRow}>
              <SymbolView name={{ ios: 'mappin.and.ellipse', android: 'location_on', web: 'place' }} tintColor={KlippColors.muted} size={17} />
              <Text style={styles.body}>{booking.address_text || booking.addresses?.label || booking.addresses?.street || 'Dirección no disponible'}</Text>
            </View>
            {!!(booking.landmark_notes || booking.addresses?.references_text) && <Text style={styles.reference}>{booking.landmark_notes || booking.addresses?.references_text}</Text>}
            {pro && <View style={styles.proChip}><View style={styles.proAvatar}><Text style={styles.proAvatarText}>{pro.full_name?.[0] ?? 'K'}</Text></View><Text style={styles.proText}>Con {pro.full_name ?? 'Profesional Klipp'}</Text></View>}
            {booking.status === 'scheduled' && queue && (
              <View style={styles.queueBanner}>
                <Text style={styles.queueTitle}>
                  {queue.previous_service_in_progress
                    ? 'El profesional está completando un servicio previo'
                    : `El profesional se está preparando (${queue.previous_stops} paradas previas)`}
                </Text>
                <Text style={styles.body}>Salida estimada: {new Date(queue.departure_window).toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Santo_Domingo' })}</Text>
              </View>
            )}
            {booking.status === 'en_route' && (
              <View style={styles.trackingPanel}>
                <Text style={styles.etaBadge}>{eta === null ? 'Buscando ubicación en vivo...' : `Estimación preliminar: ~${eta} min`}</Text>
                {pro && <View style={styles.trackingPro}>
                  <View style={styles.proAvatar}><Text style={styles.proAvatarText}>{pro.full_name?.[0] ?? 'K'}</Text></View>
                  <View style={styles.serviceHeadingCopy}>
                    <Text style={styles.cardTitle}>{pro.full_name ?? 'Profesional Klipp'}</Text>
                    <Text style={styles.tier}>★ {Number(pro.rating_avg).toFixed(1)} · {pro.transport_type || 'En camino'}</Text>
                  </View>
                </View>}
                <PrimaryButton title="Ver seguimiento en vivo" onPress={() => router.push({ pathname: '/(client)/tracking', params: { bookingId: booking.id } })} />
                <View style={styles.contactActions}>
                  <PrimaryButton title={openChatId === booking.id ? 'Cerrar chat' : 'Abrir chat en Klipp'} variant="secondary" onPress={() => void toggleChat(booking.id)} />
                </View>
                <Text style={styles.body}>Toda la comunicación se realiza dentro de Klipp. No necesitas compartir tu número de teléfono.</Text>

              </View>
            )}
            {booking.status === 'in_progress' && (
              <View style={styles.queueBanner}>
                <Text style={styles.queueTitle}>Servicio en curso</Text>
                <Text style={styles.body}>Tiempo transcurrido: {Math.floor(elapsedMinutes / 60)} h {elapsedMinutes % 60} min</Text>
              </View>
            )}
            <View style={styles.priceRow}>
              <Text style={styles.priceLabel}>Total</Text>
              <Text style={styles.price}>{formatDop(booking.price_dop)}</Text>
            </View>
            {(booking.status === 'payment_pending' || booking.status === 'awaiting_payment' || Boolean(payments[booking.id]?.refund_required_at || payments[booking.id]?.reconciliation_required_at || payments[booking.id]?.void_required_at)) && (() => {
              const payment = payments[booking.id];
              const legacyAwaitingPayment = booking.status === 'awaiting_payment';
              const paymentNeedsReview = Boolean(payment?.refund_required_at || payment?.reconciliation_required_at || payment?.void_required_at);
              const paymentConfirmed = payment?.status === 'released' && !paymentNeedsReview;
              const paymentTitle = payment?.void_required_at
                ? 'Anulación en curso'
                : payment?.refund_required_at
                  ? 'Devolución pendiente'
                  : payment?.reconciliation_required_at
                    ? 'Pago en revisión'
                    : paymentConfirmed
                      ? 'Pago capturado'
                      : payment?.status === 'held'
                        ? 'Importe autorizado'
                        : payment?.status === 'failed'
                          ? 'Pago no completado'
                          : 'Pago pendiente';
              const paymentMessage = legacyAwaitingPayment
                ? 'Esta reserva pertenece al flujo anterior de pagos. No realices transferencias ni pagos fuera de Klipp; contacta con soporte para regularizarla.'
                : payment?.void_required_at
                  ? 'Estamos anulando la autorización en AZUL. No vuelvas a pagar; te avisaremos cuando el proveedor confirme la operación.'
                  : payment?.refund_required_at
                    ? 'La operación requiere una devolución. No vuelvas a pagar; el equipo financiero está conciliando el cargo con AZUL.'
                    : payment?.reconciliation_required_at
                      ? 'Estamos conciliando el resultado con AZUL. No vuelvas a pagar; el equipo de Klipp revisará la operación.'
                      : paymentConfirmed
                        ? 'AZUL ha capturado el pago después de que confirmaras el servicio.'
                        : payment?.status === 'held'
                          ? 'AZUL ha autorizado temporalmente el importe, pero todavía no lo ha cobrado. La solicitud se enviará a profesionales.'
                          : payment?.status === 'pending' && payment.checkout_session_consumed_at
                            ? 'El checkout ya se abrió. Si cerraste o cancelaste la página de AZUL, no repitas el pago: esperamos la confirmación del proveedor y, si no llega, se abrirá una conciliación.'
                            : payment?.status === 'failed'
                              ? 'El pago no fue aprobado. Puedes volver a intentarlo de forma segura desde aquí.'
                              : 'Completa el pago seguro con AZUL. La solicitud solo se enviará a profesionales cuando el proveedor confirme la autorización.';
              return (
                <View style={styles.payment}>
                  <Text style={styles.paymentTitle}>{paymentTitle}</Text>
                  <Text style={styles.body}>{paymentMessage}</Text>
                  {!legacyAwaitingPayment && !paymentConfirmed && !paymentNeedsReview && booking.status === 'payment_pending' && (!payment || payment.status === 'failed' || (payment.status === 'pending' && !payment.checkout_session_consumed_at)) && (
                    <PrimaryButton
                      title={busyPaymentId === booking.id ? 'Conectando con AZUL…' : payment?.status === 'failed' ? 'Reintentar pago con AZUL' : 'Pagar de forma segura con AZUL'}
                      loading={busyPaymentId === booking.id}
                      disabled={busyPaymentId !== null}
                      onPress={() => void startAzulPayment(booking.id)}
                    />
                  )}
                  <Text style={styles.body}>{payment?.response_message || 'Klipp no recibe ni almacena los datos de tu tarjeta.'}</Text>
                </View>
              );
            })()}
            {payments[booking.id] && booking.status !== 'payment_pending' && booking.status !== 'awaiting_payment' && (() => {
              const payment = payments[booking.id];
              const title = payment.void_required_at
                ? 'Anulación AZUL pendiente'
                : payment.refund_required_at
                  ? 'Devolución pendiente'
                  : payment.reconciliation_required_at
                    ? 'Pago en revisión'
                    : payment.status === 'held'
                      ? 'Importe autorizado · aún no cobrado'
                      : payment.status === 'released'
                        ? 'Pago capturado'
                        : payment.status === 'voided'
                          ? 'Autorización anulada'
                          : payment.status === 'refunded'
                            ? 'Reembolso confirmado'
                            : payment.status === 'failed'
                              ? 'Pago no completado'
                              : 'Pago pendiente';
              const message = payment.void_required_at
                ? 'AZUL está procesando la anulación de la autorización.'
                : payment.refund_required_at
                  ? 'El equipo financiero está gestionando la devolución.'
                  : payment.reconciliation_required_at
                    ? 'El equipo de Klipp está conciliando la operación con AZUL.'
                    : payment.status === 'held'
                      ? 'El banco puede mostrar una retención temporal. El cargo definitivo solo se realizará cuando confirmes que el servicio se ha completado.'
                      : payment.status === 'released'
                        ? 'El cargo ha sido confirmado por AZUL.'
                        : payment.status === 'voided'
                          ? 'La autorización se ha anulado; no se realizará el cargo.'
                          : payment.status === 'refunded'
                            ? 'AZUL ha confirmado la devolución.'
                            : payment.response_message || 'Estado del pago actualizado.';
              return (
                <View style={styles.payment}>
                  <Text style={styles.paymentTitle}>{title}</Text>
                  <Text style={styles.body}>{message}</Text>
                </View>
              );
            })()}
            {booking.status === 'completed' && <PrimaryButton title={busyId === booking.id ? 'Confirmando…' : 'Confirmar servicio'} loading={busyId === booking.id} disabled={busyId === booking.id} onPress={() => void confirmService(booking.id)} />}
            {canReview && (
              <View style={styles.reviewForm}>
                <Text style={styles.reviewTitle}>¿Cómo fue el servicio?</Text>
                <View style={styles.ratingRow}>
                  {[1, 2, 3, 4, 5].map((rating) => (
                    <KlippChip
                      key={rating}
                      label={`${rating} ★`}
                      selected={(ratings[booking.id] ?? 5) === rating}
                      accentColor={KlippColors.blueDark}
                      accentSoftColor={KlippColors.surfaceBlue}
                      onPress={() => setRatings((current) => ({ ...current, [booking.id]: rating }))}
                    />
                  ))}
                </View>
                <KlippTextField label="Comentario (opcional)" multiline onChangeText={(value) => setComments((current) => ({ ...current, [booking.id]: value }))} placeholder="Cuéntanos cómo fue tu experiencia" value={comments[booking.id] ?? ''} inputStyle={{ minHeight: 82, textAlignVertical: 'top' }} />
                <PrimaryButton title="Enviar reseña" disabled={busyId === booking.id} loading={busyId === booking.id} onPress={() => void submitReview(booking)} />
              </View>
            )}
            {review && <Text style={styles.reviewDone}>Tu reseña: {'★'.repeat(review.rating)} {review.comment ?? ''}</Text>}
          </SurfaceCard>
        );
      })}
      <KlippBottomSheet
        visible={openChatId !== null}
        onClose={() => setOpenChatId(null)}
        maxHeight={640}
        accessibilityLabel="Chat con tu profesional">
        <View style={{ gap: 12 }}>
          <Text style={{ color: KlippColors.navy, fontSize: 20, fontWeight: '900' }}>
            {openChatId ? `Chat con ${pros[openChatId]?.full_name ?? 'tu profesional'}` : 'Chat de Klipp'}
          </Text>
          <Text style={{ color: KlippColors.muted, fontSize: 12, lineHeight: 18 }}>
            La conversación queda vinculada a esta reserva. No necesitas compartir tu teléfono.
          </Text>
          <ScrollView
            style={{ maxHeight: 270 }}
            contentContainerStyle={{ gap: 9, paddingVertical: 4 }}
            keyboardShouldPersistTaps="handled">
            {openChatId && (messages[openChatId] ?? []).length === 0 && (
              <Text style={{ color: KlippColors.muted, fontSize: 13, lineHeight: 19 }}>
                Todavía no hay mensajes. Puedes iniciar la conversación aquí.
              </Text>
            )}
            {openChatId && (messages[openChatId] ?? []).map((message) => (
              <View
                key={message.id}
                style={{
                  alignSelf: message.sender_id === session?.user.id ? 'flex-end' : 'flex-start',
                  maxWidth: '88%',
                  paddingHorizontal: 13,
                  paddingVertical: 10,
                  borderRadius: 16,
                  borderBottomRightRadius: message.sender_id === session?.user.id ? 5 : 16,
                  borderBottomLeftRadius: message.sender_id === session?.user.id ? 16 : 5,
                  backgroundColor: message.sender_id === session?.user.id ? KlippColors.surfaceBlue : KlippColors.surfaceMuted,
                }}>
                <Text style={{ color: KlippColors.navy, fontSize: 13, lineHeight: 19 }}>{message.body}</Text>
                <Text style={{ color: KlippColors.muted, fontSize: 10, marginTop: 4 }}>
                  {new Date(message.created_at).toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit' })}
                </Text>
              </View>
            ))}
          </ScrollView>
          {openChatId && (
            <KlippTextField
              label="Tu mensaje"
              accessibilityLabel="Escribe un mensaje al profesional"
              maxLength={2000}
              multiline
              placeholder="Escribe un mensaje..."
              value={messageDrafts[openChatId] ?? ''}
              onChangeText={(value) => setMessageDrafts((current) => ({ ...current, [openChatId]: value }))}
              inputStyle={{ minHeight: 76, textAlignVertical: 'top' }}
            />
          )}
          {openChatId && (
            <PrimaryButton
              title={sendingMessageId === openChatId ? 'Enviando…' : 'Enviar mensaje'}
              loading={sendingMessageId === openChatId}
              disabled={!messageDrafts[openChatId]?.trim() || sendingMessageId === openChatId}
              onPress={() => void sendMessage(openChatId)}
            />
          )}
        </View>
      </KlippBottomSheet>
    </ScrollView>
  );
}

function distanceInKm(from: LocationPoint, to: LocationPoint) {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const deltaLatitude = radians(to.latitude - from.latitude);
  const deltaLongitude = radians(to.longitude - from.longitude);
  const value = Math.sin(deltaLatitude / 2) ** 2
    + Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * Math.sin(deltaLongitude / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

const styles = StyleSheet.create({
  page: { width: '100%', maxWidth: 1040, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 16, paddingBottom: 48, gap: 22, backgroundColor: KlippColors.canvas, flexGrow: 1 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12, backgroundColor: KlippColors.canvas },
  title: { color: KlippColors.navy, fontSize: 28, fontWeight: '700' },
  empty: { marginTop: 4, marginHorizontal: 20, padding: 20, borderRadius: 18, backgroundColor: KlippColors.surface, borderWidth: 1, borderColor: KlippColors.border, gap: 8 },
  card: { marginHorizontal: 20, padding: 18, width: '100%', maxWidth: 860, alignSelf: 'center', borderRadius: 24, backgroundColor: KlippColors.surface, borderWidth: 1, borderColor: KlippColors.border, gap: 15, shadowColor: KlippColors.navy, shadowOpacity: 0.045, shadowOffset: { width: 0, height: 9 }, shadowRadius: 22, elevation: 3 },
  cardHeader: { gap: 12 },
  serviceHeading: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  serviceIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: KlippColors.surfaceBlue, alignItems: 'center', justifyContent: 'center' },
  serviceHeadingCopy: { flex: 1, gap: 3 },
  cardTitle: { color: KlippColors.navy, fontSize: 16, fontWeight: '700' },
  tier: { color: KlippColors.muted, fontSize: 13 },
  statusPill: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusPillActive: { backgroundColor: KlippColors.surfaceBlue },
  statusPillSuccess: { backgroundColor: KlippColors.surfaceTeal },
  statusPillNeutral: { backgroundColor: KlippColors.surfaceMuted },
  statusTextActive: { color: KlippColors.blueDark },
  statusTextSuccess: { color: KlippColors.tealDark },
  statusTextNeutral: { color: KlippColors.muted },
  statusDotActive: { backgroundColor: KlippColors.blueDark },
  statusDotSuccess: { backgroundColor: KlippColors.tealDark },
  statusDotNeutral: { backgroundColor: KlippColors.muted },
  status: { fontSize: 11, fontWeight: '700' },
  cardDivider: { height: 1, backgroundColor: KlippColors.border },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  body: { color: KlippColors.muted, fontSize: 14, lineHeight: 21 },
  reference: { color: KlippColors.muted, fontSize: 12, lineHeight: 18, marginLeft: 26 },
  queueBanner: { padding: 14, borderRadius: 14, backgroundColor: KlippColors.surfaceBlue, gap: 5 },
  queueTitle: { color: KlippColors.navy, fontSize: 14, fontWeight: '700', lineHeight: 20 },
  trackingPanel: { gap: 12 },
  followButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: KlippColors.blueDark },
  followButtonText: { color: KlippColors.white, fontSize: 14, fontWeight: '800' },
  etaBadge: { alignSelf: 'flex-start', paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, backgroundColor: KlippColors.surfaceTeal, color: KlippColors.tealDark, fontSize: 14, fontWeight: '800' },
  trackingPro: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderWidth: 1, borderColor: KlippColors.border, borderRadius: 14 },
  contactActions: { flexDirection: 'row', gap: 9 },
  contactButton: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: KlippColors.blueDark },
  messageButton: { backgroundColor: KlippColors.navyDeep },
  buttonPressed: { opacity: 0.88, transform: [{ scale: 0.99 }] },
  contactButtonText: { color: KlippColors.white, fontSize: 13, fontWeight: '700' },
  chatPanel: { padding: 12, borderRadius: 14, backgroundColor: KlippColors.surfaceMuted, gap: 8 },
  chatMessage: { alignSelf: 'flex-start', maxWidth: '85%', padding: 9, borderRadius: 12, backgroundColor: KlippColors.surface },
  chatMessageOwn: { alignSelf: 'flex-end', backgroundColor: KlippColors.surfaceBlue },
  chatMessageText: { color: KlippColors.slate, fontSize: 13, lineHeight: 18 },
  messageInput: { minHeight: 42, paddingHorizontal: 11, borderWidth: 1, borderColor: KlippColors.border, borderRadius: 10, backgroundColor: KlippColors.surface, color: KlippColors.navy, fontSize: 13 },
  sendMessageButton: { minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: KlippColors.blueDark },
  sendMessageText: { color: KlippColors.white, fontSize: 13, fontWeight: '700' },
  proChip: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  proAvatar: { width: 26, height: 26, borderRadius: 13, backgroundColor: KlippColors.surfaceBlue, alignItems: 'center', justifyContent: 'center' },
  proAvatarText: { color: KlippColors.blueDark, fontSize: 12, fontWeight: '700' },
  proText: { color: KlippColors.slate, fontSize: 13, fontWeight: '600' },
  priceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12, borderRadius: 13, backgroundColor: KlippColors.surfaceBlue },
  priceLabel: { color: KlippColors.muted, fontSize: 13, fontWeight: '600' },
  price: { color: KlippColors.blueDark, fontSize: 15, fontWeight: '800' },
  payment: { padding: 14, borderRadius: 14, backgroundColor: KlippColors.surfaceBlue, borderWidth: 1, borderColor: KlippColors.border, gap: 8 },
  paymentTitle: { color: KlippColors.warning, fontSize: 14, fontWeight: '700' },
  button: { minHeight: 48, marginTop: 2, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: KlippColors.blueDark },
  buttonText: { color: KlippColors.white, fontWeight: '700', fontSize: 14 },
  disabled: { opacity: 0.55 },
  reviewForm: { marginTop: 3, paddingTop: 15, borderTopWidth: 1, borderTopColor: KlippColors.border, gap: 10 },
  reviewTitle: { color: KlippColors.navy, fontSize: 15, fontWeight: '700' },
  ratingRow: { flexDirection: 'row', gap: 8 },
  star: { paddingVertical: 2, paddingHorizontal: 3 },
  starText: { color: KlippColors.warning, fontSize: 28 },
  commentInput: { minHeight: 74, borderWidth: 1, borderColor: KlippColors.border, borderRadius: 12, padding: 12, color: KlippColors.navy, textAlignVertical: 'top' },
  reviewButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: KlippColors.blueDark },
  reviewDone: { color: KlippColors.muted, fontSize: 13, lineHeight: 20, marginTop: 4 },
  notice: { color: KlippColors.success, fontSize: 14 },
  error: { color: KlippColors.danger, fontSize: 14, lineHeight: 20 },
});