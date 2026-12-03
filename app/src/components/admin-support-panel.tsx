import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useAuth } from '@/components/auth-provider';
import { KlippColors, RoleThemes } from '@/lib/brand';
import { KlippConfirmDialog, PrimaryButton, StatusPill, SurfaceCard } from '@/components/ui-primitives';
import { supabase } from '../../lib/supabase';

type ConversationRow = {
  conversation_id: string;
  requester_id: string;
  requester_name: string | null;
  requester_email: string | null;
  requester_role: 'client' | 'pro';
  booking_id: string | null;
  subject: string;
  category: string;
  status: string;
  priority: string;
  assigned_to: string | null;
  assigned_name: string | null;
  needs_human: boolean;
  created_at: string;
  last_message_at: string;
  latest_message: string | null;
};
type MessageRow = {
  id: string;
  sender_id: string | null;
  sender_type: 'user' | 'staff' | 'assistant' | 'system';
  body: string;
  is_internal: boolean;
  created_at: string;
};
type PaymentRow = {
  payment_id: string;
  provider: string;
  amount_dop: number;
  refunded_amount_dop: number;
  status: string;
  currency: string;
  refund_supported: boolean;
};

const filters = [
  { label: 'Todas', value: 'all' },
  { label: 'Por atender', value: 'waiting_staff' },
  { label: 'Asignadas', value: 'assigned' },
  { label: 'Asistente', value: 'bot_active' },
  { label: 'En espera', value: 'waiting_user' },
];

function statusText(status: string) {
  switch (status) {
    case 'waiting_staff': return 'Por atender';
    case 'assigned': return 'Asignada';
    case 'waiting_user': return 'Espera al usuario';
    case 'resolved': return 'Resuelta';
    case 'closed': return 'Cerrada';
    default: return 'Asistente IA';
  }
}

function timeText(value: string) {
  return new Date(value).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' });
}

export function AdminSupportPanel({ canManage, canRefund }: { canManage: boolean; canRefund: boolean }) {
  const { profile } = useAuth();
  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [selected, setSelected] = useState<ConversationRow | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [internalNote, setInternalNote] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundTarget, setRefundTarget] = useState<PaymentRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadConversations = useCallback(async () => {
    if (!canManage) return;
    const { data, error: listError } = await supabase.rpc('admin_list_support_conversations', {
      p_status: filter === 'all' ? null : filter,
      p_search: search.trim() || null,
    });
    if (listError) throw listError;
    setConversations((data ?? []) as ConversationRow[]);
    if (selected) {
      const current = (data ?? []).find((row: ConversationRow) => row.conversation_id === selected.conversation_id);
      if (current) setSelected(current);
      else if (filter !== 'all') setSelected(null);
    }
  }, [canManage, filter, search, selected?.conversation_id]);

  const loadDetail = useCallback(async (conversation: ConversationRow) => {
    setDetailLoading(true);
    setError(null);
    try {
      const [{ data: messageRows, error: messageError }, { data: paymentRows, error: paymentError }] = await Promise.all([
        supabase.from('support_messages')
          .select('id, sender_id, sender_type, body, is_internal, created_at')
          .eq('conversation_id', conversation.conversation_id)
          .order('created_at', { ascending: true })
          .limit(200),
        supabase.rpc('admin_list_support_payments', { p_conversation_id: conversation.conversation_id }),
      ]);
      if (messageError) throw messageError;
      if (paymentError) throw paymentError;
      setMessages((messageRows ?? []) as MessageRow[]);
      setPayments((paymentRows ?? []) as PaymentRow[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos cargar el detalle de la conversación.');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError(null);
    void loadConversations()
      .catch((cause) => { if (mounted) setError(cause instanceof Error ? cause.message : 'No pudimos cargar la bandeja.'); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [loadConversations]);

  useEffect(() => {
    if (!selected) {
      setMessages([]);
      setPayments([]);
      return;
    }
    void loadDetail(selected);
    const channel = supabase
      .channel(`support-admin-${selected.conversation_id}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'support_messages',
        filter: `conversation_id=eq.${selected.conversation_id}`,
      }, () => { void loadDetail(selected); })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'support_conversations',
        filter: `id=eq.${selected.conversation_id}`,
      }, () => {
        void loadConversations();
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [selected?.conversation_id, loadDetail, loadConversations]);

  const waitingCount = useMemo(
    () => conversations.filter((item) => item.status === 'waiting_staff' || item.needs_human).length,
    [conversations],
  );

  async function run(key: string, operation: () => Promise<void>, success: string) {
    if (busy) return;
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await operation();
      setNotice(success);
      await loadConversations();
      if (selected) await loadDetail(selected);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo completar la acción.');
    } finally {
      setBusy(null);
    }
  }

  async function sendReply() {
    if (!selected || !draft.trim() || busy) return;
    const body = draft.trim();
    await run('reply', async () => {
      const { error: sendError } = await supabase.rpc('support_send_message', {
        p_conversation_id: selected.conversation_id,
        p_body: body,
        p_is_internal: internalNote,
      });
      if (sendError) throw sendError;
      setDraft('');
    }, internalNote ? 'Nota interna guardada.' : 'Respuesta enviada al usuario.');
  }

  async function assignToMe() {
    if (!selected || !profile?.id) return;
    await run('assign', async () => {
      const { error: assignError } = await supabase.rpc('admin_assign_support_conversation', {
        p_conversation_id: selected.conversation_id,
        p_assigned_to: profile.id,
      });
      if (assignError) throw assignError;
      await loadConversations();
    }, 'Consulta asignada a tu usuario.');
  }

  async function updateStatus(status: string) {
    if (!selected) return;
    await run(`status:${status}`, async () => {
      const { error: updateError } = await supabase.rpc('admin_update_support_conversation', {
        p_conversation_id: selected.conversation_id,
        p_status: status,
        p_priority: null,
      });
      if (updateError) throw updateError;
      await loadConversations();
    }, `Estado actualizado: ${statusText(status)}.`);
  }

  async function confirmRefund() {
    if (!refundTarget || !selected || !canRefund || !profile?.id) return;
    const amount = Number(refundAmount.trim().replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0 || !refundReason.trim()) {
      setError('Indica un importe válido en DOP y el motivo de la devolución.');
      return;
    }
    const target = refundTarget;
    let refundStatus: string | null = null;
    await run(`refund:${target.payment_id}`, async () => {
      const idempotencyKey = `klipp-support-${target.payment_id}-${profile.id}-${Date.now()}`;
      const { data: operationId, error: prepareError } = await supabase.rpc('admin_prepare_support_refund', {
        p_payment_id: target.payment_id,
        p_conversation_id: selected.conversation_id,
        p_amount_dop: amount,
        p_reason: refundReason.trim(),
        p_idempotency_key: idempotencyKey,
      });
      if (prepareError) throw prepareError;
      if (typeof operationId !== 'string') throw new Error('No pudimos preparar la devolución.');
      const { data, error: invokeError } = await supabase.functions.invoke('support-refund', {
        body: { operationId },
      });
      if (invokeError) throw invokeError;
      refundStatus = typeof data?.status === 'string' ? data.status : null;
      if (refundStatus === 'processing') {
        setNotice('La devolución está en proceso en Stripe. Vuelve a comprobar el estado antes de abrir otra operación.');
      } else if (data?.success !== true) {
        throw new Error(data?.error ?? 'Stripe no ha confirmado la devolución.');
      }
      setRefundTarget(null);
      setRefundReason('');
      setRefundAmount('');
      await loadDetail(selected);
    }, 'Operación de devolución comprobada.');
    if (refundStatus === 'processing') {
      setNotice('La devolución está en proceso en Stripe. Vuelve a comprobar el estado antes de abrir otra operación.');
    }
  }

  if (!canManage) return null;

  return (
    <View style={styles.root}>
      <View style={styles.intro}>
        <View style={styles.introCopy}>
          <Text style={styles.eyebrow}>CENTRO DE OPERACIONES</Text>
          <Text style={styles.title}>Soporte y automatización</Text>
          <Text style={styles.subtitle}>La IA resuelve consultas frecuentes y deriva pagos, seguridad y casos especiales al equipo.</Text>
        </View>
        <View style={styles.counter}><Text style={styles.counterValue}>{waitingCount}</Text><Text style={styles.counterLabel}>Por atender</Text></View>
      </View>

      <View style={styles.filterRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterContent}>
          {filters.map((item) => (
            <Pressable key={item.value} onPress={() => setFilter(item.value)} style={[styles.filterChip, filter === item.value && styles.filterChipActive]}>
              <Text style={[styles.filterText, filter === item.value && styles.filterTextActive]}>{item.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
      <TextInput value={search} onChangeText={setSearch} placeholder="Buscar por usuario, correo o asunto" placeholderTextColor={KlippColors.muted} style={styles.searchInput} />

      {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {notice && <Text accessibilityRole="status" style={styles.notice}>{notice}</Text>}
      {loading ? (
        <View style={styles.loading}><ActivityIndicator color={RoleThemes.admin.accentStrong} /><Text style={styles.muted}>Cargando conversaciones…</Text></View>
      ) : (
        <View style={styles.columns}>
          <View style={styles.listColumn}>
            <Text style={styles.sectionTitle}>Bandeja de entrada</Text>
            <ScrollView style={styles.conversationList} nestedScrollEnabled>
              {conversations.length === 0 ? <Text style={styles.empty}>No hay consultas con este filtro.</Text> : conversations.map((item) => (
                <Pressable key={item.conversation_id} onPress={() => setSelected(item)} style={[styles.conversationCard, selected?.conversation_id === item.conversation_id && styles.conversationCardActive]}>
                  <View style={styles.ticketTop}>
                    <Text style={styles.ticketName} numberOfLines={1}>{item.requester_name || item.requester_email || 'Usuario de Klipp'}</Text>
                    <Text style={styles.ticketRole}>{item.requester_role === 'pro' ? 'PRO' : 'CLIENTE'}</Text>
                  </View>
                  <Text style={styles.ticketSubject} numberOfLines={1}>{item.subject}</Text>
                  <Text style={styles.ticketPreview} numberOfLines={2}>{item.latest_message || 'Sin mensajes todavía'}</Text>
                  <View style={styles.ticketBottom}>
                    <StatusPill label={statusText(item.status)} tone={item.needs_human ? 'warning' : item.status === 'resolved' ? 'success' : item.status === 'assigned' ? 'info' : 'neutral'} />
                    <Text style={styles.ticketTime}>{timeText(item.last_message_at)}</Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </View>

          <View style={styles.detailColumn}>
            {!selected ? (
              <View style={styles.emptyDetail}>
                <Text style={styles.emptyIcon}>✉</Text>
                <Text style={styles.sectionTitle}>Selecciona una consulta</Text>
                <Text style={styles.muted}>Abre cualquier ticket para leer el historial y responder al usuario.</Text>
              </View>
            ) : (
              <>
                <View style={styles.detailHeader}>
                  <View style={styles.detailHeaderCopy}>
                    <Text style={styles.sectionTitle}>{selected.subject}</Text>
                    <Text style={styles.muted}>{selected.requester_name || 'Usuario'} · {selected.requester_role === 'pro' ? 'Profesional' : 'Cliente'} · {selected.requester_email || 'Sin correo'}</Text>
                    {selected.booking_id && <Text style={styles.muted}>Reserva {selected.booking_id.slice(0, 8)}</Text>}
                    <Text style={styles.muted}>Creada {timeText(selected.created_at)} · {selected.assigned_name ? `Asignada a ${selected.assigned_name}` : 'Sin asignar'}</Text>
                  </View>
                  <StatusPill label={statusText(selected.status)} tone={selected.needs_human ? 'warning' : 'info'} />
                </View>
                <View style={styles.actionRow}>
                  <PrimaryButton title={busy === 'assign' ? 'Asignando…' : 'Asignarme'} variant="secondary" disabled={Boolean(busy)} onPress={() => void assignToMe()} style={styles.actionButton} />
                  <PrimaryButton title="En espera" variant="quiet" disabled={Boolean(busy)} onPress={() => void updateStatus('waiting_user')} style={styles.actionButton} />
                  <PrimaryButton title="Resolver" variant="primary" disabled={Boolean(busy)} onPress={() => void updateStatus('resolved')} style={styles.actionButton} />
                </View>
                <ScrollView style={styles.messageList} nestedScrollEnabled>
                  {detailLoading ? <ActivityIndicator color={RoleThemes.admin.accentStrong} /> : messages.map((message) => (
                    <View key={message.id} style={[
                      styles.messageCard,
                      message.sender_type === 'staff' && styles.messageStaff,
                      message.sender_type === 'assistant' && styles.messageAssistant,
                      message.is_internal && styles.messageInternal,
                    ]}>
                      <View style={styles.messageHeading}>
                        <Text style={styles.messageAuthor}>
                          {message.is_internal ? 'Nota interna' : message.sender_type === 'user' ? 'Usuario' : message.sender_type === 'staff' ? 'Equipo de Klipp' : message.sender_type === 'system' ? 'Sistema' : 'Asistente IA'}
                        </Text>
                        <Text style={styles.messageTime}>{timeText(message.created_at)}</Text>
                      </View>
                      <Text style={styles.messageBody}>{message.body}</Text>
                    </View>
                  ))}
                </ScrollView>
                <View style={styles.composer}>
                  <View style={styles.noteToggle}>
                    <Pressable onPress={() => setInternalNote(false)} style={[styles.toggle, !internalNote && styles.toggleActive]}><Text style={[styles.toggleText, !internalNote && styles.toggleTextActive]}>Respuesta</Text></Pressable>
                    <Pressable onPress={() => setInternalNote(true)} style={[styles.toggle, internalNote && styles.toggleInternal]}><Text style={[styles.toggleText, internalNote && styles.toggleTextActive]}>Nota interna</Text></Pressable>
                  </View>
                  <TextInput
                    value={draft}
                    onChangeText={setDraft}
                    placeholder={internalNote ? 'Solo visible para el equipo…' : 'Escribe una respuesta para el usuario…'}
                    placeholderTextColor={KlippColors.muted}
                    style={styles.replyInput}
                    multiline
                    maxLength={4000}
                  />
                  <PrimaryButton title={busy === 'reply' ? 'Enviando…' : internalNote ? 'Guardar nota' : 'Enviar respuesta'} disabled={!draft.trim() || Boolean(busy)} onPress={() => void sendReply()} />
                </View>

                <View style={styles.paymentSection}>
                  <Text style={styles.sectionTitle}>Pagos de esta reserva</Text>
                  {payments.length === 0 ? <Text style={styles.muted}>No hay ningún pago asociado a esta conversación.</Text> : payments.map((payment) => {
                    const remaining = Math.max(0, Number(payment.amount_dop) - Number(payment.refunded_amount_dop ?? 0));
                    return (
                      <View key={payment.payment_id} style={styles.paymentCard}>
                        <View style={styles.ticketTop}>
                          <Text style={styles.ticketName}>{payment.provider.toUpperCase()}</Text>
                          <StatusPill label={payment.status.toUpperCase()} tone={payment.status === 'refunded' ? 'success' : 'neutral'} />
                        </View>
                        <Text style={styles.paymentAmount}>{Number(payment.amount_dop).toLocaleString('es-DO')} DOP</Text>
                        <Text style={styles.muted}>Devuelto: {Number(payment.refunded_amount_dop ?? 0).toLocaleString('es-DO')} · Disponible: {remaining.toLocaleString('es-DO')} DOP</Text>
                        {payment.provider !== 'stripe' && <Text style={styles.paymentWarning}>Proveedor {payment.provider.toUpperCase()}: la devolución automática aún no está conectada.</Text>}
                        {payment.provider === 'stripe' && !payment.refund_supported && <Text style={styles.paymentWarning}>Este tipo de pago o estado no admite devolución automática desde soporte.</Text>}
                        {canRefund && payment.refund_supported && remaining > 0 && (
                          <PrimaryButton title="Preparar devolución" variant="secondary" onPress={() => {
                            setRefundTarget(payment);
                            setRefundAmount(remaining.toFixed(2));
                            setRefundReason('Solicitud del cliente revisada por soporte');
                          }} />
                        )}
                      </View>
                    );
                  })}
                  {!canRefund && <Text style={styles.muted}>Tu perfil permite atender consultas, pero no ejecutar devoluciones.</Text>}
                </View>
              </>
            )}
          </View>
        </View>
      )}

      {refundTarget && (
        <SurfaceCard style={styles.refundForm}>
          <Text style={styles.sectionTitle}>Importe y motivo</Text>
          <Text style={styles.muted}>Puedes hacer una devolución parcial, siempre que no supere el saldo disponible.</Text>
          <Text style={styles.fieldLabel}>Importe a devolver (DOP)</Text>
          <TextInput value={refundAmount} onChangeText={setRefundAmount} keyboardType="decimal-pad" style={styles.refundInput} placeholder="0.00" placeholderTextColor={KlippColors.muted} />
          <Text style={styles.fieldLabel}>Motivo de la devolución</Text>
          <TextInput value={refundReason} onChangeText={setRefundReason} style={[styles.refundInput, styles.refundReason]} multiline maxLength={500} placeholder="Describe por qué se aprueba la devolución" placeholderTextColor={KlippColors.muted} />
        </SurfaceCard>
      )}
      <KlippConfirmDialog
        visible={Boolean(refundTarget)}
        title="Confirmar devolución"
        description={refundTarget ? `Se enviará a Stripe una devolución de ${Number(refundAmount || 0).toLocaleString('es-DO')} DOP. La operación quedará registrada y no se podrá duplicar.` : ''}
        cancelLabel="Cancelar"
        confirmLabel={busy?.startsWith('refund:') ? 'Procesando…' : 'Confirmar devolución'}
        busy={Boolean(busy?.startsWith('refund:'))}
        onCancel={() => { if (!busy) setRefundTarget(null); }}
        onConfirm={() => void confirmRefund()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 14 },
  intro: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 18, borderRadius: 22, backgroundColor: '#171A29' },
  introCopy: { flex: 1, gap: 4 },
  eyebrow: { color: '#A5A9C3', fontSize: 9, fontWeight: '900', letterSpacing: 1.1 },
  title: { color: '#FFFFFF', fontSize: 19, lineHeight: 24, fontWeight: '900' },
  subtitle: { color: '#C4C7D7', fontSize: 11, lineHeight: 16 },
  counter: { minWidth: 68, alignItems: 'center', padding: 10, borderRadius: 16, backgroundColor: '#34314D' },
  counterValue: { color: '#FFFFFF', fontSize: 22, fontWeight: '900' },
  counterLabel: { color: '#D5D2E7', fontSize: 8, fontWeight: '800' },
  filterRow: { marginHorizontal: -2 },
  filterContent: { flexDirection: 'row', gap: 7, paddingVertical: 2 },
  filterChip: { paddingVertical: 8, paddingHorizontal: 13, borderRadius: 20, backgroundColor: '#F1F2F7', borderWidth: 1, borderColor: KlippColors.border },
  filterChipActive: { backgroundColor: '#332D50', borderColor: '#332D50' },
  filterText: { color: KlippColors.muted, fontSize: 10, fontWeight: '800' },
  filterTextActive: { color: '#FFFFFF' },
  searchInput: { minHeight: 42, borderRadius: 13, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: KlippColors.border, paddingHorizontal: 13, color: KlippColors.navy, fontSize: 12 },
  columns: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  listColumn: { width: '34%', minWidth: 175, gap: 8 },
  detailColumn: { flex: 1, minWidth: 0, gap: 10, backgroundColor: '#FFFFFF', padding: 12, borderRadius: 18, borderWidth: 1, borderColor: KlippColors.border },
  sectionTitle: { color: KlippColors.navy, fontSize: 14, fontWeight: '900' },
  conversationList: { maxHeight: 780 },
  conversationCard: { padding: 11, gap: 5, marginBottom: 8, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: KlippColors.border },
  conversationCardActive: { borderColor: '#7563B5', backgroundColor: '#F8F6FF' },
  ticketTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  ticketName: { flex: 1, color: KlippColors.navy, fontSize: 11, fontWeight: '900' },
  ticketRole: { color: KlippColors.muted, fontSize: 8, fontWeight: '900' },
  ticketSubject: { color: KlippColors.navy, fontSize: 11, fontWeight: '800' },
  ticketPreview: { color: KlippColors.muted, fontSize: 10, lineHeight: 14 },
  ticketBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 3 },
  ticketTime: { color: KlippColors.muted, fontSize: 8 },
  detailHeader: { gap: 5 },
  detailHeaderCopy: { gap: 3 },
  muted: { color: KlippColors.muted, fontSize: 10, lineHeight: 15 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  actionButton: { flexGrow: 1, minWidth: 70 },
  messageList: { maxHeight: 340, minHeight: 150, paddingVertical: 4 },
  messageCard: { padding: 10, borderRadius: 12, backgroundColor: '#F5F6F8', marginBottom: 7, gap: 5 },
  messageStaff: { backgroundColor: '#EFF8F3' },
  messageAssistant: { backgroundColor: '#F1F0FA' },
  messageInternal: { backgroundColor: '#FFF7E8', borderWidth: 1, borderColor: '#F4D9A6' },
  messageHeading: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  messageAuthor: { color: KlippColors.navy, fontSize: 10, fontWeight: '900' },
  messageTime: { color: KlippColors.muted, fontSize: 8 },
  messageBody: { color: KlippColors.navy, fontSize: 11, lineHeight: 16 },
  composer: { gap: 8, padding: 10, borderRadius: 14, backgroundColor: '#F6F7FA' },
  noteToggle: { flexDirection: 'row', gap: 5 },
  toggle: { borderRadius: 10, paddingVertical: 6, paddingHorizontal: 11, backgroundColor: '#E8EAF0' },
  toggleActive: { backgroundColor: '#383052' },
  toggleInternal: { backgroundColor: '#F4E4C6' },
  toggleText: { color: KlippColors.muted, fontSize: 9, fontWeight: '800' },
  toggleTextActive: { color: '#FFFFFF' },
  replyInput: { minHeight: 60, maxHeight: 130, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: KlippColors.border, color: KlippColors.navy, backgroundColor: '#FFFFFF', fontSize: 11, textAlignVertical: 'top' },
  paymentSection: { borderTopWidth: 1, borderTopColor: KlippColors.border, paddingTop: 10, gap: 8 },
  paymentCard: { padding: 10, borderRadius: 13, borderWidth: 1, borderColor: KlippColors.border, gap: 6 },
  paymentAmount: { color: KlippColors.navy, fontSize: 17, fontWeight: '900' },
  paymentWarning: { color: '#9B610E', fontSize: 10, lineHeight: 14, fontWeight: '700' },
  emptyDetail: { alignItems: 'center', justifyContent: 'center', minHeight: 220, gap: 10 },
  refundForm: { gap: 8, padding: 14 },
  fieldLabel: { color: KlippColors.navy, fontSize: 10, fontWeight: '900' },
  refundInput: { minHeight: 42, borderRadius: 11, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: KlippColors.border, paddingHorizontal: 11, paddingVertical: 9, color: KlippColors.navy, fontSize: 12 },
  refundReason: { minHeight: 72, textAlignVertical: 'top' },
  emptyIcon: { color: '#8275B3', fontSize: 30 },
  empty: { color: KlippColors.muted, textAlign: 'center', paddingVertical: 16, fontSize: 11 },
  loading: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  error: { color: KlippColors.danger, fontSize: 11, fontWeight: '800' },
  notice: { color: KlippColors.success, fontSize: 11, fontWeight: '800' },
});
