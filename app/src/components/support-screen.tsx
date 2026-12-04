import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/components/auth-provider';
import { KlippColors, RoleThemes, type KlippRole } from '@/lib/brand';
import { KlippTextField, MotionPressable } from '@/components/ui-primitives';
import { supabase } from '../../lib/supabase';

type Conversation = {
  id: string;
  subject: string;
  category: string;
  status: string;
  booking_id: string | null;
  handoff_requested: boolean;
  assigned_admin_id: string | null;
  last_message_at: string;
};
type BookingReference = { id: string; status: string; scheduled_start: string; price_dop: number; created_at: string };
type SupportMessage = {
  id: string | number;
  sender_id: string | null;
  sender_type: 'client' | 'pro' | 'admin' | 'assistant' | 'system';
  content: string;
  is_internal: boolean;
  created_at: string;
};
type Topic = { title: string; category: string; question: string; icon: string };

const topics: Topic[] = [
  { title: 'Mis reservas', category: 'reservas', question: '¿Cómo puedo consultar el estado de mi reserva?', icon: '▦' },
  { title: 'Pagos y cargos', category: 'pagos', question: 'Necesito ayuda con un pago o un cargo.', icon: '$' },
  { title: 'Mi cuenta', category: 'cuenta', question: '¿Cómo puedo gestionar los datos de mi cuenta?', icon: '◎' },
  { title: 'Problemas con la app', category: 'tecnica', question: 'Tengo un problema técnico con la aplicación.', icon: '⌘' },
];

function statusLabel(status: string) {
  switch (status) {
    case 'in_review': return 'Atención del equipo';
    case 'resolved': return 'Consulta resuelta';
    default: return 'Asistente de Klipp';
  }
}

function timeLabel(value: string) {
  return new Date(value).toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit' });
}

export function SupportScreen() {
  const router = useRouter();
  const { profile, session } = useAuth();
  const userId = session?.user.id;
  const role: KlippRole = profile?.role === 'pro' ? 'pro' : 'client';
  const theme = RoleThemes[role];
  const quickLinks = role === 'pro'
    ? [
      { title: 'Solicitudes', caption: 'Revisa nuevas oportunidades', route: '/(pro)' as const },
      { title: 'Agenda', caption: 'Consulta tus servicios', route: '/(pro)/agenda' as const },
      { title: 'Mi perfil', caption: 'Edita tus datos y tarifas', route: '/(pro)/profile' as const },
    ]
    : [
      { title: 'Mis reservas', caption: 'Consulta estados y seguimiento', route: '/(client)/bookings' as const },
      { title: 'Direcciones', caption: 'Gestiona tus ubicaciones', route: '/(client)/addresses' as const },
      { title: 'Mi cuenta', caption: 'Actualiza tus datos', route: '/(client)/account' as const },
    ];
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [history, setHistory] = useState<Conversation[]>([]);
  const [viewingHistory, setViewingHistory] = useState(false);
  const [bookings, setBookings] = useState<BookingReference[]>([]);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const listRef = useRef<FlatList<SupportMessage>>(null);

  const loadConversation = useCallback(async () => {
    if (!userId) return {
      conversation: null as Conversation | null,
      bookings: [] as BookingReference[],
      messages: [] as SupportMessage[],
      history: [] as Conversation[],
    };
    const [{ data, error: loadError }, { data: bookingRows, error: bookingsError }, { data: historyRows, error: historyError }] = await Promise.all([
      supabase
        .from('support_conversations')
        .select('id, subject, category, status, booking_id, handoff_requested, assigned_admin_id, last_message_at')
        .eq('requester_id', userId)
        .neq('status', 'resolved')
        .order('last_message_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from('bookings')
        .select('id, status, scheduled_start, price_dop, created_at')
        .or(`client_id.eq.${userId},pro_id.eq.${userId}`)
        .order('created_at', { ascending: false })
        .limit(5),
      supabase.from('support_conversations')
        .select('id, subject, category, status, booking_id, handoff_requested, assigned_admin_id, last_message_at')
        .eq('requester_id', userId)
        .eq('status', 'resolved')
        .order('last_message_at', { ascending: false })
        .limit(20),
    ]);
    if (loadError) throw loadError;
    if (bookingsError) throw bookingsError;
    if (historyError) throw historyError;
    let messageRows: SupportMessage[] = [];
    if (data) {
      const { data: rows, error: messageError } = await supabase
        .from('support_messages')
        .select('id, sender_id, sender_type, content, is_internal, created_at')
        .eq('conversation_id', data.id)
        .eq('is_internal', false)
        .order('created_at', { ascending: true })
        .limit(100);
      if (messageError) throw messageError;
      messageRows = (rows ?? []) as SupportMessage[];
    }
    return {
      conversation: (data ?? null) as Conversation | null,
      bookings: (bookingRows ?? []) as BookingReference[],
      messages: messageRows,
      history: (historyRows ?? []) as Conversation[],
    };
  }, [userId]);

  const applyConversationSnapshot = useCallback((snapshot: Awaited<ReturnType<typeof loadConversation>>) => {
    setConversation(snapshot.conversation);
    setHistory(snapshot.history);
    setViewingHistory(false);
    setBookings(snapshot.bookings);
    setMessages(snapshot.messages);
    setSelectedBookingId(snapshot.conversation?.booking_id ?? null);
  }, []);

  useEffect(() => {
    let mounted = true;
    loadConversation()
      .then((snapshot) => {
        if (mounted) applyConversationSnapshot(snapshot);
      })
      .catch((cause) => {
        if (mounted) setError(cause instanceof Error ? cause.message : 'No pudimos cargar el Centro de ayuda.');
      })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [loadConversation, applyConversationSnapshot]);

  useEffect(() => {
    if (!conversation?.id) return;
    const channel = supabase
      .channel(`support-user-${conversation.id}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'support_messages',
        filter: `conversation_id=eq.${conversation.id}`,
      }, (payload) => {
        const incoming = payload.new as SupportMessage;
        if (incoming.is_internal) return;
        setMessages((current) => current.some((message) => message.id === incoming.id)
          ? current
          : [...current, incoming]);
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'support_conversations',
        filter: `id=eq.${conversation.id}`,
      }, (payload) => {
        setConversation((current) => current ? { ...current, ...(payload.new as Partial<Conversation>) } : current);
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [conversation?.id]);

  useEffect(() => {
    if (messages.length) listRef.current?.scrollToEnd({ animated: true });
  }, [messages.length]);

  const conversationState = useMemo(
    () => conversation ? statusLabel(conversation.status) : 'Atención disponible',
    [conversation],
  );

  const sendMessage = useCallback(async (value: string) => {
    const body = value.trim();
    if (!body || sending || !userId || viewingHistory || conversation?.status === 'resolved') return;
    setSending(true);
    setError(null);
    setNotice(null);
    setDraft('');
    try {
      let activeConversation = conversation;
      if (!activeConversation) {
        const category = /pago|cargo|tarjeta|reembolso|devoluci[oó]n|cobro/i.test(body)
          ? 'payment'
          : /profesional|pro\b|perfil pro|disponibilidad/i.test(body)
            ? 'professional'
            : /seguridad|acoso|amenaza|agresi[oó]n|accidente/i.test(body)
              ? 'safety'
              : /reserva|servicio|fecha|hora|seguimiento/i.test(body)
                ? 'booking'
                : 'other';
        const { data: createdId, error: createError } = await supabase.rpc('support_create_conversation', {
          p_subject: `Consulta: ${body.slice(0, 150)}`,
          p_category: category,
          p_booking_id: selectedBookingId,
        });
        if (createError) throw createError;
        if (typeof createdId !== 'string') throw new Error('No pudimos abrir la consulta.');
        activeConversation = {
          id: createdId,
          subject: body.slice(0, 120),
          category,
          status: 'open',
          booking_id: selectedBookingId,
          handoff_requested: false,
          assigned_admin_id: null,
          last_message_at: new Date().toISOString(),
        };
        setConversation(activeConversation);
      }

      const { data: answer, error: assistantError } = await supabase.functions.invoke('support-chat', {
        body: { conversationId: activeConversation.id, message: body },
      });
      if (assistantError) {
        setNotice('El mensaje no ha podido procesarse ahora. Puedes volver a intentarlo o solicitar atención humana.');
        throw assistantError;
      }
      if (answer?.handoffRequested) {
        setNotice('Hemos pasado tu consulta al equipo de Klipp.');
      } else if (answer?.answer) {
        setNotice('Asistente de Klipp');
      }
      applyConversationSnapshot(await loadConversation());
    } catch (cause) {
      setDraft(body);
      setError(cause instanceof Error ? cause.message : 'No pudimos enviar tu mensaje. Inténtalo de nuevo.');
    } finally {
      setSending(false);
    }
  }, [applyConversationSnapshot, conversation, loadConversation, selectedBookingId, sending, userId, viewingHistory]);

  const openHistoryConversation = useCallback(async (item: Conversation) => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const { data: rows, error: messagesError } = await supabase
        .from('support_messages')
        .select('id, sender_id, sender_type, content, is_internal, created_at')
        .eq('conversation_id', item.id)
        .eq('is_internal', false)
        .order('created_at', { ascending: true })
        .limit(100);
      if (messagesError) throw messagesError;
      setConversation(item);
      setMessages((rows ?? []) as SupportMessage[]);
      setSelectedBookingId(item.booking_id);
      setViewingHistory(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos abrir esta consulta.');
    } finally {
      setLoading(false);
    }
  }, []);

  async function returnToHelpCenter() {
    setError(null);
    try {
      applyConversationSnapshot(await loadConversation());
      setDraft('');
      setNotice(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos volver al Centro de ayuda.');
    }
  }

  async function requestHuman() {
    if (!conversation || escalating) return;
    setEscalating(true);
    setError(null);
    setNotice(null);
    try {
      const { error: escalationError } = await supabase.rpc('support_escalate_conversation', {
        p_conversation_id: conversation.id,
        p_reason: 'user_requested_human',
      });
      if (escalationError) throw escalationError;
      setNotice('Solicitud enviada. El equipo de Klipp continuará la conversación aquí.');
      applyConversationSnapshot(await loadConversation());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos solicitar atención humana.');
    } finally {
      setEscalating(false);
    }
  }

  async function confirmResolved() {
    if (!conversation || resolving || sending || conversation.status !== 'open' || conversation.handoff_requested) return;
    setResolving(true);
    setError(null);
    setNotice(null);
    try {
      const { data, error: resolveError } = await supabase.functions.invoke('support-chat', {
        body: { conversationId: conversation.id, action: 'resolve' },
      });
      if (resolveError) throw resolveError;
      if (data?.status !== 'resolved') throw new Error(data?.error ?? 'No se pudo cerrar la consulta.');
      applyConversationSnapshot(await loadConversation());
      setNotice('¡Perfecto! Hemos cerrado esta consulta. Puedes volver a escribirnos cuando lo necesites.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos cerrar la consulta.');
    } finally {
      setResolving(false);
    }
  }

  const latestMessage = messages[messages.length - 1];
  const canConfirmResolved = Boolean(
    conversation
    && conversation.status === 'open'
    && !conversation.handoff_requested
    && !sending
    && latestMessage?.sender_type === 'assistant',
  );

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: theme.canvas }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
    >
      <View style={styles.header}>
        <MotionPressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Volver" style={styles.backButton}>
          <Text style={styles.backText}>‹</Text>
        </MotionPressable>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>CENTRO DE AYUDA · KLIPP</Text>
          <Text style={styles.title}>¿En qué te ayudamos?</Text>
          <Text style={styles.subtitle}>Resuelve dudas desde la app o habla con nuestro equipo.</Text>
        </View>
        <View style={[styles.botBadge, { backgroundColor: theme.accentSoft }]}>
          <Text style={[styles.botBadgeText, { color: theme.accentStrong }]}>K</Text>
        </View>
      </View>

      <View style={styles.statusRow}>
        <View style={[styles.liveDot, { backgroundColor: conversation?.handoff_requested ? KlippColors.warning : KlippColors.success }]} />
        <Text style={styles.statusText}>{conversationState}</Text>
        {conversation && <Text style={styles.subjectText} numberOfLines={1}>{conversation.subject}</Text>}
      </View>

      {history.length > 0 && !loading && (
        <View style={styles.historyPanel}>
          <View style={styles.historyHeader}>
            <Text style={styles.historyTitle}>Consultas anteriores</Text>
            <Text style={styles.historyCount}>{history.length}</Text>
          </View>
          <FlatList
            horizontal
            showsHorizontalScrollIndicator={false}
            data={history}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.historyList}
            renderItem={({ item }) => (
              <MotionPressable
                accessibilityRole="button"
                accessibilityLabel={`Consultar historial: ${item.subject}`}
                onPress={() => void openHistoryConversation(item)}
                style={[styles.historyItem, viewingHistory && conversation?.id === item.id && styles.historyItemActive]}
              >
                <Text numberOfLines={1} style={styles.historyItemTitle}>{item.subject}</Text>
                <Text style={styles.historyItemMeta}>Resuelta · {new Date(item.last_message_at).toLocaleDateString('es-DO')}</Text>
              </MotionPressable>
            )}
          />
        </View>
      )}

      {loading ? (
        <View style={styles.centered}><ActivityIndicator color={theme.accentStrong} /><Text style={styles.muted}>Cargando tus consultas…</Text></View>
      ) : (
        <FlatList
          ref={listRef}
          style={styles.chat}
          contentContainerStyle={styles.chatContent}
          data={messages}
          keyExtractor={(item) => String(item.id)}
          ListHeaderComponent={!conversation ? (
            <View style={styles.welcomeCard}>
              <Text style={styles.welcomeTitle}>Hola, soy el asistente de Klipp</Text>
              <Text style={styles.welcomeBody}>Puedo guiarte por la aplicación y resolver preguntas habituales. Las incidencias de pagos y los casos especiales los revisa una persona del equipo.</Text>
              {bookings.length > 0 && (
                <View style={styles.bookingPicker}>
                  <Text style={styles.topicHeading}>¿Tu consulta está relacionada con una reserva?</Text>
                  <MotionPressable
                    accessibilityRole="button"
                    onPress={() => setSelectedBookingId(null)}
                    style={[styles.bookingChoice, !selectedBookingId && styles.bookingChoiceActive]}
                  >
                    <Text style={[styles.bookingChoiceTitle, !selectedBookingId && styles.bookingChoiceTitleActive]}>Sin reserva asociada</Text>
                  </MotionPressable>
                  {bookings.map((booking) => (
                    <MotionPressable
                      key={booking.id}
                      accessibilityRole="button"
                      onPress={() => setSelectedBookingId(booking.id)}
                      style={[styles.bookingChoice, selectedBookingId === booking.id && styles.bookingChoiceActive]}
                    >
                      <Text style={[styles.bookingChoiceTitle, selectedBookingId === booking.id && styles.bookingChoiceTitleActive]}>Reserva {booking.id.slice(0, 8)} · {booking.status.replaceAll('_', ' ')}</Text>
                      <Text style={[styles.bookingChoiceMeta, selectedBookingId === booking.id && styles.bookingChoiceMetaActive]}>
                        {new Date(booking.scheduled_start).toLocaleString('es-DO', { dateStyle: 'medium', timeStyle: 'short' })} · {Number(booking.price_dop).toLocaleString('es-DO')} DOP
                      </Text>
                    </MotionPressable>
                  ))}
                </View>
              )}
              <Text style={styles.topicHeading}>Accede directamente a la aplicación</Text>
              <View style={styles.quickLinkGrid}>
                {quickLinks.map((link) => (
                  <MotionPressable
                    key={link.route}
                    accessibilityRole="button"
                    style={styles.quickLinkCard}
                    onPress={() => router.push(link.route)}
                  >
                    <Text style={[styles.quickLinkTitle, { color: theme.accentStrong }]}>{link.title}</Text>
                    <Text style={styles.quickLinkCaption}>{link.caption}</Text>
                  </MotionPressable>
                ))}
              </View>
              <Text style={styles.topicHeading}>Accesos rápidos al asistente</Text>
              <View style={styles.topicGrid}>
                {topics.map((topic) => (
                  <MotionPressable
                    key={topic.category}
                    accessibilityRole="button"
                    style={styles.topicCard}
                    onPress={() => void sendMessage(topic.question)}
                    disabled={sending}
                  >
                    <Text style={[styles.topicIcon, { color: theme.accentStrong }]}>{topic.icon}</Text>
                    <Text style={styles.topicTitle}>{topic.title}</Text>
                    <Text style={styles.topicArrow}>›</Text>
                  </MotionPressable>
                ))}
              </View>
            </View>
          ) : undefined}
          renderItem={({ item }) => {
            const mine = item.sender_id === userId && (item.sender_type === 'client' || item.sender_type === 'pro');
            const staff = item.sender_type === 'admin';
            return (
              <View style={[styles.messageRow, mine ? styles.messageRowMine : styles.messageRowOther]}>
                <View style={[
                  styles.messageBubble,
                  mine ? [styles.userBubble, { backgroundColor: theme.accentStrong }] : styles.otherBubble,
                  item.sender_type === 'system' && styles.systemBubble,
                ]}>
                  {!mine && item.sender_type !== 'system' && (
                    <Text style={styles.messageSender}>{staff ? 'Equipo de Klipp' : 'Asistente de Klipp'}</Text>
                  )}
                  <Text style={[styles.messageBody, mine && styles.userMessageBody]}>{item.content}</Text>
                  <Text style={[styles.messageTime, mine && styles.userMessageTime]}>{timeLabel(item.created_at)}</Text>
                </View>
              </View>
            );
          }}
          ListEmptyComponent={conversation ? <Text style={styles.empty}>Escribe tu consulta para empezar.</Text> : undefined}
          keyboardShouldPersistTaps="handled"
        />
      )}

      {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {notice && <Text accessibilityRole="status" style={styles.notice}>{notice}</Text>}

      {viewingHistory && (
        <View style={styles.readOnlyNotice}>
          <Text style={styles.readOnlyText}>Esta consulta está cerrada y se muestra solo como historial.</Text>
          <MotionPressable accessibilityRole="button" onPress={() => void returnToHelpCenter()} style={styles.newConversationButton}>
            <Text style={[styles.newConversationText, { color: theme.accentStrong }]}>Volver al Centro de ayuda</Text>
          </MotionPressable>
        </View>
      )}
      {conversation && !viewingHistory && !conversation.handoff_requested && conversation.status !== 'resolved' && (
        <MotionPressable style={styles.humanLink} onPress={() => void requestHuman()} disabled={escalating || resolving || sending}>
          <Text style={[styles.humanLinkText, { color: theme.accentStrong }]}>{escalating ? 'Solicitando…' : 'Prefiero hablar con una persona'}</Text>
        </MotionPressable>
      )}
      {!viewingHistory && canConfirmResolved && (
        <View style={styles.resolutionActions}>
          <Text style={styles.resolutionPrompt}>¿La respuesta ha solucionado tu consulta?</Text>
          <MotionPressable
            accessibilityRole="button"
            style={[styles.resolveButton, { backgroundColor: theme.accentStrong }, resolving && styles.sendDisabled]}
            onPress={() => void confirmResolved()}
            disabled={resolving || escalating || sending}
          >
            <Text style={styles.resolveButtonText}>{resolving ? 'Cerrando consulta…' : 'Sí, marcar como resuelto'}</Text>
          </MotionPressable>
        </View>
      )}

      {!viewingHistory && <View style={styles.composer}>
        <KlippTextField
          label="Mensaje"
          containerStyle={styles.messageField}
          inputStyle={styles.input}
          value={draft}
          onChangeText={setDraft}
          placeholder="Escribe tu consulta…"
          multiline
          maxLength={1800}
          editable={!sending && !loading}
          returnKeyType="send"
          onSubmitEditing={() => void sendMessage(draft)}
        />
        <MotionPressable
          accessibilityRole="button"
          accessibilityLabel="Enviar mensaje"
          style={[styles.sendButton, { backgroundColor: theme.accentStrong }, (!draft.trim() || sending || loading) && styles.sendDisabled]}
          onPress={() => void sendMessage(draft)}
          disabled={!draft.trim() || sending || loading}
        >
          {sending ? <ActivityIndicator color={KlippColors.white} size="small" /> : <Text style={styles.sendText}>↑</Text>}
        </MotionPressable>
      </View>}
      <Text style={styles.privacy}>Nunca compartas contraseñas, códigos de verificación, CVV ni números completos de tarjeta.</Text>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingTop: Platform.OS === 'ios' ? 54 : 26 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 16, gap: 12 },
  backButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: KlippColors.white },
  backText: { color: KlippColors.navy, fontSize: 30, lineHeight: 34, marginTop: -4 },
  headerCopy: { flex: 1, gap: 4 },
  eyebrow: { color: KlippColors.muted, fontSize: 9, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: KlippColors.navy, fontSize: 23, lineHeight: 29, fontWeight: '900' },
  subtitle: { color: KlippColors.muted, fontSize: 11, lineHeight: 16 },
  botBadge: { width: 42, height: 42, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  botBadgeText: { fontSize: 19, fontWeight: '900' },
  statusRow: { minHeight: 48, paddingHorizontal: 22, flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderBottomWidth: 1, borderColor: KlippColors.border, backgroundColor: KlippColors.white },
  liveDot: { width: 7, height: 7, borderRadius: 5 },
  statusText: { color: KlippColors.navy, fontSize: 11, fontWeight: '800' },
  subjectText: { color: KlippColors.muted, fontSize: 10, flex: 1, textAlign: 'right' },
  historyPanel: { paddingTop: 9, paddingBottom: 8, backgroundColor: KlippColors.white, borderBottomWidth: 1, borderColor: KlippColors.border },
  historyHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingBottom: 7 },
  historyTitle: { color: KlippColors.navy, fontSize: 11, fontWeight: '900' },
  historyCount: { color: KlippColors.muted, fontSize: 10, fontWeight: '800' },
  historyList: { paddingHorizontal: 16, gap: 8 },
  historyItem: { width: 190, padding: 10, borderRadius: 18, borderWidth: 1, borderColor: KlippColors.border, backgroundColor: KlippColors.surfaceMuted, gap: 5 },
  historyItemActive: { borderColor: KlippColors.blue, backgroundColor: KlippColors.surfaceBlue },
  historyItemTitle: { color: KlippColors.navy, fontSize: 10, fontWeight: '800' },
  historyItemMeta: { color: KlippColors.muted, fontSize: 9 },
  readOnlyNotice: { backgroundColor: KlippColors.white, paddingHorizontal: 18, paddingVertical: 10, borderTopWidth: 1, borderColor: KlippColors.border, alignItems: 'center', gap: 7 },
  readOnlyText: { color: KlippColors.muted, fontSize: 10, textAlign: 'center' },
  newConversationButton: { paddingVertical: 5, paddingHorizontal: 12 },
  newConversationText: { fontSize: 11, fontWeight: '900' },
  chat: { flex: 1 },
  chatContent: { padding: 18, gap: 12, flexGrow: 1 },
  welcomeCard: { backgroundColor: KlippColors.white, borderRadius: 22, padding: 18, gap: 10, borderWidth: 1, borderColor: KlippColors.border },
  welcomeTitle: { color: KlippColors.navy, fontSize: 19, fontWeight: '900' },
  welcomeBody: { color: KlippColors.muted, fontSize: 12, lineHeight: 19 },
  topicHeading: { color: KlippColors.navy, fontSize: 12, fontWeight: '900', paddingTop: 6 },
  bookingPicker: { gap: 7, paddingTop: 6 },
  bookingChoice: { borderWidth: 1, borderColor: KlippColors.border, borderRadius: 16, padding: 10, backgroundColor: KlippColors.surfaceMuted, gap: 3 },
  bookingChoiceActive: { backgroundColor: KlippColors.surfaceBlue, borderColor: KlippColors.blue },
  bookingChoiceTitle: { color: KlippColors.navy, fontSize: 10, fontWeight: '800' },
  bookingChoiceTitleActive: { color: KlippColors.blueDark },
  bookingChoiceMeta: { color: KlippColors.muted, fontSize: 9 },
  bookingChoiceMetaActive: { color: KlippColors.blueDark },
  quickLinkGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quickLinkCard: { width: '31.5%', minHeight: 76, padding: 10, borderWidth: 1, borderColor: KlippColors.border, borderRadius: 16, backgroundColor: KlippColors.white, justifyContent: 'center', gap: 4 },
  quickLinkTitle: { fontSize: 11, fontWeight: '900' },
  quickLinkCaption: { color: KlippColors.muted, fontSize: 9, lineHeight: 13 },
  resolutionActions: { alignItems: 'center', paddingHorizontal: 18, paddingVertical: 9, gap: 8, backgroundColor: KlippColors.white },
  resolutionPrompt: { color: KlippColors.navy, fontSize: 11, fontWeight: '700' },
  resolveButton: { width: '100%', minHeight: 42, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  resolveButtonText: { color: KlippColors.white, fontSize: 12, fontWeight: '900' },
  topicGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  topicCard: { width: '48%', minHeight: 70, padding: 12, borderWidth: 1, borderColor: KlippColors.border, borderRadius: 16, backgroundColor: KlippColors.surfaceMuted, gap: 4 },
  topicIcon: { fontSize: 15, fontWeight: '900' },
  topicTitle: { color: KlippColors.navy, fontSize: 11, fontWeight: '800' },
  topicArrow: { position: 'absolute', right: 12, top: 10, color: KlippColors.muted, fontSize: 19 },
  messageRow: { width: '100%', flexDirection: 'row' },
  messageRowMine: { justifyContent: 'flex-end' },
  messageRowOther: { justifyContent: 'flex-start' },
  messageBubble: { maxWidth: '88%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 11, gap: 5 },
  userBubble: { borderBottomRightRadius: 5 },
  otherBubble: { backgroundColor: KlippColors.white, borderWidth: 1, borderColor: KlippColors.border, borderBottomLeftRadius: 5 },
  systemBubble: { backgroundColor: KlippColors.surfaceMuted, borderColor: KlippColors.border },
  messageSender: { color: KlippColors.blue, fontSize: 10, fontWeight: '900' },
  messageBody: { color: KlippColors.navy, fontSize: 13, lineHeight: 19 },
  userMessageBody: { color: KlippColors.white },
  messageTime: { color: KlippColors.muted, fontSize: 9, alignSelf: 'flex-end' },
  userMessageTime: { color: 'rgba(255,255,255,0.72)' },
  empty: { color: KlippColors.muted, fontSize: 12, textAlign: 'center', paddingTop: 30 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  muted: { color: KlippColors.muted, fontSize: 12 },
  error: { color: KlippColors.danger, paddingHorizontal: 20, paddingTop: 8, fontSize: 11, fontWeight: '700' },
  notice: { color: KlippColors.success, paddingHorizontal: 20, paddingTop: 8, fontSize: 11, fontWeight: '700' },
  humanLink: { alignSelf: 'center', paddingVertical: 9, paddingHorizontal: 18 },
  humanLinkText: { fontSize: 11, fontWeight: '900' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 9, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, borderTopWidth: 1, borderTopColor: KlippColors.border, backgroundColor: KlippColors.white },
  messageField: { flex: 1, minWidth: 0 },
  input: { flex: 1, maxHeight: 110, minHeight: 44, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 16, backgroundColor: KlippColors.canvas, color: KlippColors.navy, fontSize: 13, borderWidth: 1, borderColor: KlippColors.border },
  sendButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  sendDisabled: { opacity: 0.45 },
  sendText: { color: KlippColors.white, fontSize: 22, lineHeight: 26, fontWeight: '900' },
  privacy: { backgroundColor: KlippColors.white, color: KlippColors.muted, textAlign: 'center', fontSize: 9, lineHeight: 14, paddingHorizontal: 18, paddingBottom: 7 },
});
