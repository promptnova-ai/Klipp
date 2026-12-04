import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useAuth } from '@/components/auth-provider';
import { KlippColors, RoleThemes } from '@/lib/brand';
import { KlippSearchField, KlippTextField, MotionPressable, PrimaryButton, StatusPill, SurfaceCard } from '@/components/ui-primitives';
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
  status: 'open' | 'in_review' | 'resolved';
  priority: 'low' | 'normal' | 'high' | 'urgent';
  assigned_to: string | null;
  assigned_name: string | null;
  needs_human: boolean;
  created_at: string;
  last_message_at: string;
  latest_message: string | null;
};
type MessageRow = {
  id: string | number;
  sender_id: string | null;
  sender_name?: string | null;
  sender_type: 'client' | 'pro' | 'admin' | 'assistant' | 'system';
  content: string;
  is_internal: boolean;
  created_at: string;
};
type RefundRow = {
  refund_request_id: string;
  payment_id: string;
  amount_dop: number;
  currency_code: string;
  reason: string;
  customer_note: string | null;
  status: string;
  stripe_refund_id: string | null;
  transfer_reversal_pending: boolean;
  failure_message: string | null;
  created_at: string;
  updated_at: string;
};
type KnowledgeArticle = {
  id: string;
  slug: string;
  title: string;
  content: string;
  category: string;
  keywords: string[];
  published: boolean;
  updated_at: string;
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

const INITIAL_METRICS_NOW = Date.now();

const filters = [
  { label: 'Todas', value: 'all' },
  { label: 'Por atender', value: 'in_review' },
  { label: 'Abiertas', value: 'open' },
  { label: 'Resueltas', value: 'resolved' },
];

const quickReplies = [
  {
    label: 'Acuse de recibo',
    text: 'Hemos recibido tu consulta y la estamos revisando. Te responderemos por este mismo chat cuando tengamos una actualización.',
  },
  {
    label: 'Pedir más información',
    text: 'Para revisar el caso, indícanos el código de reserva y la hora aproximada del problema. Si adjuntas una captura, oculta antes los datos personales y cualquier dato de tarjeta.',
  },
  {
    label: 'Revisión de pago',
    text: 'Vamos a comprobar el estado de la operación con el proveedor de pago. Te confirmaremos el resultado cuando exista una respuesta verificada; no consideres una devolución realizada hasta que figure como completada.',
  },
];

function statusText(status: string) {
  switch (status) {
    case 'in_review': return 'Atención humana';
    case 'resolved': return 'Resuelta';
    default: return 'Asistente / abierta';
  }
}

function timeText(value: string) {
  return new Date(value).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' });
}

function stableIntentHash(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}


export function AdminSupportPanel({ canManage, canRefund }: { canManage: boolean; canRefund: boolean }) {
  const { profile } = useAuth();
  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [metricsNow] = useState(INITIAL_METRICS_NOW);
  const [selected, setSelected] = useState<ConversationRow | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [aiDraft, setAiDraft] = useState<string | null>(null);
  const [aiDraftSources, setAiDraftSources] = useState<{ title: string; category: string }[]>([]);
  const [drafting, setDrafting] = useState(false);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [refunds, setRefunds] = useState<RefundRow[]>([]);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [resolutionNote, setResolutionNote] = useState('');
  const [internalNote, setInternalNote] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundNote, setRefundNote] = useState('');
  const [refundReasonCode, setRefundReasonCode] = useState('requested_by_customer');
  const [refundTarget, setRefundTarget] = useState<PaymentRow | null>(null);
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const [knowledgeArticles, setKnowledgeArticles] = useState<KnowledgeArticle[]>([]);
  const [editingArticleId, setEditingArticleId] = useState<string | null>(null);
  const [articleTitle, setArticleTitle] = useState('');
  const [articleContent, setArticleContent] = useState('');
  const [articleCategory, setArticleCategory] = useState('reservas');
  const [articleKeywords, setArticleKeywords] = useState('');
  const [articlePublished, setArticlePublished] = useState(true);
  const [articleBusy, setArticleBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const detailRequestRef = useRef(0);
  const selectedConversationId = selected?.conversation_id;

  const loadConversations = useCallback(async () => {
    if (!canManage) return [] as ConversationRow[];
    const { data, error: listError } = await supabase.rpc('admin_list_support_conversations', {
      p_status: filter === 'all' ? null : filter,
      p_search: search.trim() || null,
    });
    if (listError) throw listError;
    return (data ?? []) as ConversationRow[];
  }, [canManage, filter, search]);

  const loadDetail = useCallback(async (conversation: ConversationRow) => {
    const requestId = detailRequestRef.current + 1;
    detailRequestRef.current = requestId;
    setDetailLoading(true);
    setError(null);
    try {
      const [
        { data: messageRows, error: messageError },
        { data: paymentRows, error: paymentError },
        { data: refundRows, error: refundError },
      ] = await Promise.all([
        supabase.from('support_messages')
          .select('id, sender_id, sender_type, content, is_internal, created_at')
          .eq('conversation_id', conversation.conversation_id)
          .order('created_at', { ascending: true })
          .limit(200),
        supabase.rpc('admin_list_support_payments', { p_conversation_id: conversation.conversation_id }),
        supabase.rpc('admin_list_support_refunds', { p_conversation_id: conversation.conversation_id }),
      ]);
      if (messageError) throw messageError;
      if (paymentError) throw paymentError;
      if (refundError) throw refundError;
      if (detailRequestRef.current !== requestId) return;
      const loadedMessages = (messageRows ?? []) as MessageRow[];
      const staffIds = [...new Set(loadedMessages
        .filter((message) => message.sender_type === 'admin' && message.sender_id)
        .map((message) => message.sender_id as string))];
      let staffNames: Record<string, string> = {};
      if (staffIds.length > 0) {
        const { data: staffProfiles } = await supabase.from('profiles')
          .select('id, full_name')
          .in('id', staffIds);
        staffNames = Object.fromEntries((staffProfiles ?? []).map((staff) => [staff.id, staff.full_name]));
      }
      if (detailRequestRef.current !== requestId) return;
      setMessages(loadedMessages.map((message) => ({
        ...message,
        sender_name: message.sender_id ? staffNames[message.sender_id] ?? null : null,
      })));
      setPayments((paymentRows ?? []) as PaymentRow[]);
      setRefunds((refundRows ?? []) as RefundRow[]);
    } catch (cause) {
      if (detailRequestRef.current === requestId) {
        setError(cause instanceof Error ? cause.message : 'No pudimos cargar el detalle de la conversación.');
      }
    } finally {
      if (detailRequestRef.current === requestId) setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    loadConversations()
      .then((rows) => {
        if (!mounted) return;
        setConversations(rows);
        if (selectedConversationId) {
          const current = rows.find((row) => row.conversation_id === selectedConversationId);
          if (current) setSelected(current);
          else if (filter !== 'all') setSelected(null);
        }
      })
      .catch((cause) => {
        if (mounted) setError(cause instanceof Error ? cause.message : 'No pudimos cargar la bandeja.');
      })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [loadConversations, selectedConversationId, filter]);

  useEffect(() => {
    if (!selected) return;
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
        void loadConversations().then((rows) => {
          setConversations(rows);
          const current = rows.find((row) => row.conversation_id === selected.conversation_id);
          if (current) setSelected(current);
        }).catch((cause) => setError(cause instanceof Error ? cause.message : 'No pudimos actualizar la bandeja.'));
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [selected, loadDetail, loadConversations]);

  const loadKnowledgeArticles = useCallback(async () => {
    const { data, error: articleError } = await supabase.from('support_knowledge_articles')
      .select('id, slug, title, content, category, keywords, published, updated_at')
      .order('updated_at', { ascending: false });
    if (articleError) throw articleError;
    setKnowledgeArticles((data ?? []) as KnowledgeArticle[]);
  }, []);

  async function toggleKnowledge() {
    const opening = !knowledgeOpen;
    setKnowledgeOpen(opening);
    if (!opening) return;
    setError(null);
    try {
      await loadKnowledgeArticles();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos cargar los artículos de ayuda.');
    }
  }

  function beginArticle(article?: KnowledgeArticle) {
    setEditingArticleId(article?.id ?? null);
    setArticleTitle(article?.title ?? '');
    setArticleContent(article?.content ?? '');
    setArticleCategory(article?.category ?? 'reservas');
    setArticleKeywords((article?.keywords ?? []).join(', '));
    setArticlePublished(article?.published ?? true);
  }

  async function saveKnowledgeArticle() {
    if (articleBusy) return;
    if (articleTitle.trim().length < 5 || articleContent.trim().length < 20) {
      setError('El artículo necesita un título claro y al menos 20 caracteres de contenido.');
      return;
    }
    const slug = articleTitle.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100);
    const keywords = articleKeywords.split(',').map((word) => word.trim()).filter(Boolean).slice(0, 30);
    setArticleBusy(true);
    setError(null);
    setNotice(null);
    try {
      const values = {
        slug,
        title: articleTitle.trim(),
        content: articleContent.trim(),
        category: articleCategory,
        keywords,
        published: articlePublished,
        updated_by: profile?.id ?? null,
        updated_at: new Date().toISOString(),
      };
      const result = editingArticleId
        ? await supabase.from('support_knowledge_articles').update(values).eq('id', editingArticleId)
        : await supabase.from('support_knowledge_articles').insert(values);
      if (result.error) throw result.error;
      await loadKnowledgeArticles();
      beginArticle();
      setNotice('Artículo de ayuda guardado.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos guardar el artículo.');
    } finally {
      setArticleBusy(false);
    }
  }

  const waitingCount = useMemo(
    () => conversations.filter((item) => item.status === 'in_review' || item.needs_human).length,
    [conversations],
  );

  const supportMetrics = useMemo(() => {
    const unresolved = conversations.filter((item) => item.status !== 'resolved');
    const urgent = unresolved.filter((item) => item.priority === 'urgent' || item.priority === 'high');
    const paymentCases = unresolved.filter((item) => /payment|pago|refund|devoluci/i.test(item.category));
    const safetyCases = unresolved.filter((item) => /safety|seguridad/i.test(item.category));
    const oldestOpenHours = unresolved.reduce((oldest, item) => {
      const age = Math.max(0, (metricsNow - new Date(item.created_at).getTime()) / 3_600_000);
      return Math.max(oldest, Number.isFinite(age) ? age : 0);
    }, 0);
    const priorities = [...unresolved]
      .sort((left, right) => {
        const score = (item: ConversationRow) =>
          (item.priority === 'urgent' ? 100 : item.priority === 'high' ? 50 : 0)
          + (item.needs_human || item.status === 'in_review' ? 30 : 0)
          + (/payment|pago|refund|devoluci|safety|seguridad/i.test(item.category) ? 20 : 0)
          + Math.min(24, Math.max(0, (metricsNow - new Date(item.created_at).getTime()) / 3_600_000));
        return score(right) - score(left);
      })
      .slice(0, 3);
    return {
      total: conversations.length,
      unresolved: unresolved.length,
      resolved: conversations.filter((item) => item.status === 'resolved').length,
      urgent: urgent.length,
      paymentCases: paymentCases.length,
      safetyCases: safetyCases.length,
      oldestOpenHours,
      priorities,
    };
  }, [conversations, metricsNow]);

  const possibleDuplicates = useMemo(() => {
    const unresolved = conversations.filter((item) => item.status !== 'resolved');
    const pairs: { primary: ConversationRow; candidate: ConversationRow }[] = [];
    for (let index = 0; index < unresolved.length; index += 1) {
      const primary = unresolved[index];
      for (let nextIndex = index + 1; nextIndex < unresolved.length; nextIndex += 1) {
        const candidate = unresolved[nextIndex];
        const sameRequester = primary.requester_id === candidate.requester_id;
        const sameCategory = primary.category === candidate.category;
        const sameBooking = Boolean(primary.booking_id && primary.booking_id === candidate.booking_id);
        const normalize = (value: string) => value.toLocaleLowerCase().normalize('NFD')
          .replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ')
          .replace(/\\s+/g, ' ').trim();
        const sameSubject = normalize(primary.subject) === normalize(candidate.subject);
        if (sameRequester && sameCategory && (sameBooking || sameSubject)) {
          pairs.push({ primary, candidate });
        }
        if (pairs.length >= 3) return pairs;
      }
    }
    return pairs;
  }, [conversations]);

  async function run(key: string, operation: () => Promise<void>, success: string) {
    if (busy) return;
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await operation();
      setNotice(success);
      const rows = await loadConversations();
      setConversations(rows);
      if (selected) {
        const current = rows.find((row) => row.conversation_id === selected.conversation_id);
        if (current) setSelected(current);
        await loadDetail(selected);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo completar la acción.');
    } finally {
      setBusy(null);
    }
  }

  async function generateAiDraft() {
    if (!selected || drafting || busy || selected.status === 'resolved' || internalNote) return;
    setDrafting(true);
    setError(null);
    setNotice(null);
    setAiDraft(null);
    setAiDraftSources([]);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('support-admin-draft', {
        body: { conversationId: selected.conversation_id },
      });
      if (invokeError) throw invokeError;
      if (typeof data?.draft !== 'string' || data.draft.trim().length < 8) {
        throw new Error(data?.error ?? 'No se pudo preparar un borrador con la información disponible.');
      }
      setAiDraft(data.draft.trim());
      setAiDraftSources(Array.isArray(data.sources) ? data.sources : []);
      setNotice('Borrador IA preparado. Revísalo y edítalo antes de insertarlo y enviarlo.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos generar el borrador.');
    } finally {
      setDrafting(false);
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
    }, 'Consulta asignada a tu usuario.');
  }

  async function updateStatus(status: 'open' | 'in_review' | 'resolved') {
    if (!selected) return;
    if (status === 'resolved' && !resolutionNote.trim()) {
      setError('Escribe una nota de resolución antes de cerrar la consulta.');
      return;
    }
    await run(`status:${status}`, async () => {
      const { error: updateError } = await supabase.rpc('admin_update_support_conversation', {
        p_conversation_id: selected.conversation_id,
        p_status: status,
        p_resolution_note: status === 'resolved' ? resolutionNote.trim() : null,
        p_priority: null,
      });
      if (updateError) throw updateError;
      if (status === 'resolved') setResolutionNote('');
    }, `Estado actualizado: ${statusText(status)}.`);
  }

  async function updatePriority(priority: ConversationRow['priority']) {
    if (!selected || selected.status === 'resolved') return;
    await run(`priority:${priority}`, async () => {
      const { error: priorityError } = await supabase.rpc('admin_update_support_conversation', {
        p_conversation_id: selected.conversation_id,
        p_status: selected.status,
        p_resolution_note: null,
        p_priority: priority,
      });
      if (priorityError) throw priorityError;
    }, 'Prioridad actualizada.');
  }

  async function confirmRefund() {
    if (!refundTarget || !selected || !canRefund || !profile?.id) return;
    const amount = Number(refundAmount.trim().replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0 || !refundNote.trim()) {
      setError('Indica un importe válido en DOP y explica el motivo de la devolución.');
      return;
    }
    const target = refundTarget;
    let operationStatus: string | null = null;
    await run(`refund:${target.payment_id}`, async () => {
      const intent = [
        target.payment_id,
        selected.conversation_id,
        profile.id,
        String(Math.round(amount * 100)),
        refundReasonCode,
        refundNote.trim().replace(/\\s+/g, ' ').toLowerCase(),
      ].join(':');
      const idempotencyKey = `klipp-support:${target.payment_id.slice(0, 8)}:${selected.conversation_id.slice(0, 8)}:${profile.id.slice(0, 8)}:${Math.round(amount * 100)}:${stableIntentHash(intent)}`;
      const { data: refundRequestId, error: prepareError } = await supabase.rpc('admin_create_support_refund', {
        p_conversation_id: selected.conversation_id,
        p_payment_id: target.payment_id,
        p_amount_minor: Math.round(amount * 100),
        p_reason: refundReasonCode,
        p_note: refundNote.trim(),
        p_idempotency_key: idempotencyKey,
      });
      if (prepareError) throw prepareError;
      if (typeof refundRequestId !== 'string') throw new Error('No pudimos preparar la devolución.');
      const { data, error: invokeError } = await supabase.functions.invoke('support-refund', {
        body: { refundRequestId },
      });
      if (invokeError) throw invokeError;
      operationStatus = typeof data?.status === 'string' ? data.status : null;
      if (operationStatus !== 'succeeded' && operationStatus !== 'processing') {
        throw new Error(data?.error ?? 'Stripe no ha confirmado la devolución.');
      }
      setRefundTarget(null);
      setRefundNote('');
      setRefundAmount('');
      await loadDetail(selected);
    }, 'Solicitud de devolución enviada a Stripe.');
    if (operationStatus === 'processing') {
      setNotice('El reembolso o la reversión del pago al profesional sigue en proceso. El estado se actualizará al recibir confirmación de Stripe.');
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

      <SurfaceCard style={styles.metricsPanel}>
        <View style={styles.metricsHeading}>
          <View>
            <Text style={styles.sectionTitle}>Pulso de soporte</Text>
            <Text style={styles.muted}>Indicadores de los {supportMetrics.total} tickets cargados con el filtro actual</Text>
          </View>
          <StatusPill label="En vivo · bandeja" tone="neutral" />
        </View>
        <View style={styles.metricsGrid}>
          <View style={styles.metricTile}><Text style={styles.metricValue}>{supportMetrics.unresolved}</Text><Text style={styles.metricLabel}>Pendientes</Text></View>
          <View style={styles.metricTile}><Text style={styles.metricValue}>{supportMetrics.resolved}</Text><Text style={styles.metricLabel}>Resueltos</Text></View>
          <View style={styles.metricTile}><Text style={styles.metricValue}>{supportMetrics.urgent}</Text><Text style={styles.metricLabel}>Alta / urgente</Text></View>
          <View style={styles.metricTile}><Text style={styles.metricValue}>{supportMetrics.paymentCases}</Text><Text style={styles.metricLabel}>Pagos</Text></View>
        </View>
        <View style={styles.metricsFoot}>
          <Text style={styles.muted}>Seguridad: {supportMetrics.safetyCases} · Mayor antigüedad pendiente: {supportMetrics.oldestOpenHours.toFixed(1)} h</Text>
          <Text style={styles.metricsDisclaimer}>No representa tiempos medios de respuesta ni resolución; el cálculo se limita a los tickets devueltos por la bandeja.</Text>
        </View>
        {supportMetrics.priorities.length > 0 && (
          <View style={styles.prioritySuggestions}>
            <Text style={styles.fieldLabel}>Prioridades sugeridas por reglas</Text>
            {supportMetrics.priorities.map((item) => (
              <MotionPressable key={item.conversation_id} onPress={() => {
                setSelected(item);
                void loadDetail(item);
              }} style={styles.prioritySuggestion}>
                <View style={styles.prioritySuggestionCopy}>
                  <Text numberOfLines={1} style={styles.prioritySuggestionTitle}>{item.subject}</Text>
                  <Text style={styles.muted}>{item.priority.toUpperCase()} · {item.category.replaceAll('_', ' ')} · {item.needs_human ? 'Requiere persona' : statusText(item.status)}</Text>
                </View>
                <Text style={styles.prioritySuggestionAction}>Abrir ›</Text>
              </MotionPressable>
            ))}
          </View>
        )}
        {possibleDuplicates.length > 0 && (
          <View style={styles.prioritySuggestions}>
            <Text style={styles.fieldLabel}>Posibles tickets duplicados · revisión manual</Text>
            <Text style={styles.metricsDisclaimer}>Coincidencia por mismo usuario, categoría y reserva o asunto. No se fusiona ni se cierra ningún ticket automáticamente.</Text>
            {possibleDuplicates.map(({ primary, candidate }) => (
              <MotionPressable key={candidate.conversation_id} onPress={() => {
                setSelected(candidate);
                void loadDetail(candidate);
              }} style={styles.prioritySuggestion}>
                <View style={styles.prioritySuggestionCopy}>
                  <Text numberOfLines={1} style={styles.prioritySuggestionTitle}>{candidate.subject}</Text>
                  <Text style={styles.muted}>Coincide con: {primary.subject}</Text>
                </View>
                <Text style={styles.prioritySuggestionAction}>Revisar ›</Text>
              </MotionPressable>
            ))}
          </View>
        )}
      </SurfaceCard>

      <MotionPressable onPress={() => void toggleKnowledge()} style={styles.knowledgeToggle}>
        <View style={styles.knowledgeToggleCopy}>
          <Text style={styles.sectionTitle}>Base de conocimiento del asistente</Text>
          <Text style={styles.muted}>Edita guías y respuestas que la IA puede utilizar dentro de Klipp.</Text>
        </View>
        <Text style={styles.knowledgeToggleAction}>{knowledgeOpen ? 'Ocultar' : 'Gestionar'}</Text>
      </MotionPressable>
      {knowledgeOpen && (
        <SurfaceCard style={styles.knowledgeEditor}>
          <View style={styles.knowledgeHeader}>
            <Text style={styles.sectionTitle}>Artículos publicados ({knowledgeArticles.length})</Text>
            <PrimaryButton title="Nuevo artículo" variant="secondary" onPress={() => beginArticle()} />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.articlePills}>
            {knowledgeArticles.map((article) => (
              <MotionPressable key={article.id} onPress={() => beginArticle(article)} style={[styles.articlePill, editingArticleId === article.id && styles.articlePillActive]}>
                <Text numberOfLines={1} style={[styles.articlePillTitle, editingArticleId === article.id && styles.articlePillTitleActive]}>{article.title}</Text>
                <Text style={styles.articlePillStatus}>{article.published ? 'Publicado' : 'Borrador'}</Text>
              </MotionPressable>
            ))}
          </ScrollView>
          <Text style={styles.fieldLabel}>Título del artículo</Text>
          <KlippTextField label="Título del artículo" value={articleTitle} onChangeText={setArticleTitle} containerStyle={styles.field} inputStyle={styles.refundInput} placeholder="Ej. Cómo cancelar una reserva" maxLength={150} />
          <Text style={styles.fieldLabel}>Categoría</Text>
          <View style={styles.refundReasons}>
            {[
              { label: 'Reservas', value: 'reservas' },
              { label: 'Pagos', value: 'pagos' },
              { label: 'Profesionales', value: 'profesionales' },
              { label: 'Cuenta', value: 'cuenta' },
              { label: 'Soporte', value: 'soporte' },
              { label: 'Seguridad', value: 'privacidad' },
            ].map((item) => (
              <MotionPressable key={item.value} onPress={() => setArticleCategory(item.value)} style={[styles.reasonChip, articleCategory === item.value && styles.reasonChipActive]}>
                <Text style={[styles.reasonText, articleCategory === item.value && styles.reasonTextActive]}>{item.label}</Text>
              </MotionPressable>
            ))}
          </View>
          <Text style={styles.fieldLabel}>Palabras clave (separadas por comas)</Text>
          <KlippTextField label="Palabras clave" value={articleKeywords} onChangeText={setArticleKeywords} containerStyle={styles.field} inputStyle={styles.refundInput} placeholder="reserva, cancelar, cambio de fecha" />
          <Text style={styles.fieldLabel}>Respuesta y pasos dentro de la app</Text>
          <KlippTextField label="Contenido del artículo" value={articleContent} onChangeText={setArticleContent} containerStyle={styles.field} inputStyle={[styles.refundInput, styles.articleContent]} placeholder="Describe los pasos exactos y las condiciones verificadas…" multiline maxLength={8000} />
          <MotionPressable onPress={() => setArticlePublished((value) => !value)} style={styles.publishToggle}>
            <View style={[styles.publishIndicator, articlePublished && styles.publishIndicatorOn]} />
            <Text style={styles.publishLabel}>{articlePublished ? 'Publicado: disponible para el asistente' : 'Borrador: no visible para el asistente'}</Text>
          </MotionPressable>
          <View style={styles.actionRow}>
            <PrimaryButton title="Limpiar" variant="quiet" disabled={articleBusy} onPress={() => beginArticle()} style={styles.actionButton} />
            <PrimaryButton title={articleBusy ? 'Guardando…' : 'Guardar artículo'} disabled={articleBusy || !articleTitle.trim() || !articleContent.trim()} onPress={() => void saveKnowledgeArticle()} style={styles.actionButton} />
          </View>
        </SurfaceCard>
      )}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterContent}>
        {filters.map((item) => (
          <MotionPressable key={item.value} onPress={() => setFilter(item.value)} style={[styles.filterChip, filter === item.value && styles.filterChipActive]}>
            <Text style={[styles.filterText, filter === item.value && styles.filterTextActive]}>{item.label}</Text>
          </MotionPressable>
        ))}
      </ScrollView>
      <KlippSearchField accessibilityLabel="Buscar tickets" value={search} onChangeText={setSearch} placeholder="Buscar por usuario, correo o asunto" containerStyle={styles.searchInput} />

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
                <MotionPressable
                  key={item.conversation_id}
                  onPress={() => {
                    setSelected(item);
                    void loadDetail(item);
                  }}
                  style={[styles.conversationCard, selected?.conversation_id === item.conversation_id && styles.conversationCardActive]}
                >
                  <View style={styles.ticketTop}>
                    <Text style={styles.ticketName} numberOfLines={1}>{item.requester_name || item.requester_email || 'Usuario de Klipp'}</Text>
                    <Text style={styles.ticketRole}>{item.requester_role === 'pro' ? 'PRO' : 'CLIENTE'}</Text>
                  </View>
                  <Text style={styles.ticketSubject} numberOfLines={1}>{item.subject}</Text>
                  <Text style={styles.ticketPreview} numberOfLines={2}>{item.latest_message || 'Sin mensajes todavía'}</Text>
                  <View style={styles.ticketBottom}>
                    <StatusPill label={statusText(item.status)} tone={item.needs_human ? 'warning' : item.status === 'resolved' ? 'success' : item.status === 'in_review' ? 'info' : 'neutral'} />
                    <Text style={styles.ticketTime}>{timeText(item.last_message_at)}</Text>
                  </View>
                </MotionPressable>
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
                <View style={styles.priorityRow}>
                  <Text style={styles.fieldLabel}>Prioridad</Text>
                  {(['low', 'normal', 'high', 'urgent'] as const).map((priority) => (
                    <MotionPressable
                      key={priority}
                      accessibilityRole="button"
                      accessibilityState={{ selected: selected.priority === priority }}
                      disabled={Boolean(busy) || selected.status === 'resolved'}
                      onPress={() => void updatePriority(priority)}
                      style={[
                        styles.priorityChip,
                        selected.priority === priority && styles.priorityChipActive,
                        (Boolean(busy) || selected.status === 'resolved') && styles.priorityChipDisabled,
                      ]}
                    >
                      <Text style={[styles.priorityText, selected.priority === priority && styles.priorityTextActive]}>
                        {priority === 'low' ? 'Baja' : priority === 'normal' ? 'Normal' : priority === 'high' ? 'Alta' : 'Urgente'}
                      </Text>
                    </MotionPressable>
                  ))}
                </View>
                <View style={styles.actionRow}>
                  <PrimaryButton title={busy === 'assign' ? 'Asignando…' : 'Asignarme'} variant="secondary" disabled={Boolean(busy)} onPress={() => void assignToMe()} style={styles.actionButton} />
                  {selected.status !== 'in_review' && <PrimaryButton title="Atención humana" variant="quiet" disabled={Boolean(busy)} onPress={() => void updateStatus('in_review')} style={styles.actionButton} />}
                  {selected.status === 'resolved' ? (
                    <PrimaryButton title="Reabrir" variant="secondary" disabled={Boolean(busy)} onPress={() => void updateStatus('open')} style={styles.actionButton} />
                  ) : (
                    <PrimaryButton title="Resolver" variant="primary" disabled={Boolean(busy) || !resolutionNote.trim()} onPress={() => void updateStatus('resolved')} style={styles.actionButton} />
                  )}
                </View>
                <ScrollView style={styles.messageList} nestedScrollEnabled>
                  {detailLoading ? <ActivityIndicator color={RoleThemes.admin.accentStrong} /> : messages.map((message) => (
                    <View key={String(message.id)} style={[
                      styles.messageCard,
                      message.sender_type === 'admin' && !message.is_internal && styles.messageStaff,
                      message.sender_type === 'assistant' && styles.messageAssistant,
                      message.is_internal && styles.messageInternal,
                    ]}>
                      <View style={styles.messageHeading}>
                        <Text style={styles.messageAuthor}>
                          {message.is_internal ? 'Nota interna' : message.sender_type === 'client' || message.sender_type === 'pro' ? 'Usuario' : message.sender_type === 'admin' ? (message.sender_name || 'Equipo de Klipp') : message.sender_type === 'system' ? 'Sistema' : 'Asistente IA'}
                        </Text>
                        <Text style={styles.messageTime}>{timeText(message.created_at)}</Text>
                      </View>
                      <Text style={styles.messageBody}>{message.content}</Text>
                    </View>
                  ))}
                </ScrollView>
                {selected.status !== 'resolved' && (
                  <View style={styles.composer}>
                    <View style={styles.noteToggle}>
                      <MotionPressable onPress={() => setInternalNote(false)} style={[styles.toggle, !internalNote && styles.toggleActive]}><Text style={[styles.toggleText, !internalNote && styles.toggleTextActive]}>Respuesta</Text></MotionPressable>
                      <MotionPressable onPress={() => setInternalNote(true)} style={[styles.toggle, internalNote && styles.toggleInternal]}><Text style={[styles.toggleText, internalNote && styles.toggleTextActive]}>Nota interna</Text></MotionPressable>
                    </View>
                    {!internalNote && (
                      <PrimaryButton
                        title={drafting ? 'Preparando borrador…' : 'Sugerir respuesta con IA'}
                        variant="secondary"
                        disabled={drafting || Boolean(busy)}
                        onPress={() => void generateAiDraft()}
                      />
                    )}
                    {!internalNote && aiDraft && (
                      <View style={styles.aiDraftPanel}>
                        <View style={styles.ticketTop}>
                          <Text style={styles.fieldLabel}>Borrador sugerido por IA · no enviado</Text>
                          <MotionPressable onPress={() => { setAiDraft(null); setAiDraftSources([]); }}>
                            <Text style={styles.knowledgeToggleAction}>Descartar</Text>
                          </MotionPressable>
                        </View>
                        <Text style={styles.aiDraftText}>{aiDraft}</Text>
                        {aiDraftSources.length > 0 && (
                          <Text style={styles.aiDraftSources}>Basado en: {aiDraftSources.map((source) => source.title).join(' · ')}</Text>
                        )}
                        <PrimaryButton
                          title="Insertar para revisar y editar"
                          variant="secondary"
                          onPress={() => {
                            setInternalNote(false);
                            setDraft(aiDraft);
                            setAiDraft(null);
                            setAiDraftSources([]);
                          }}
                        />
                      </View>
                    )}
                    {!internalNote && (
                      <View style={styles.quickReplyRow}>
                        {quickReplies.map((reply) => (
                          <MotionPressable
                            key={reply.label}
                            accessibilityRole="button"
                            onPress={() => setDraft(reply.text)}
                            style={styles.quickReplyChip}
                          >
                            <Text style={styles.quickReplyText}>{reply.label}</Text>
                          </MotionPressable>
                        ))}
                      </View>
                    )}
                    <KlippTextField
                      label={internalNote ? 'Nota interna' : 'Respuesta al usuario'}
                      value={draft}
                      onChangeText={setDraft}
                      placeholder={internalNote ? 'Solo visible para el equipo…' : 'Escribe una respuesta para el usuario…'}
                      containerStyle={styles.field}
                      inputStyle={styles.replyInput}
                      multiline
                      maxLength={5000}
                    />
                    <PrimaryButton title={busy === 'reply' ? 'Enviando…' : internalNote ? 'Guardar nota' : 'Enviar respuesta'} disabled={!draft.trim() || Boolean(busy)} onPress={() => void sendReply()} />
                  </View>
                )}
                {selected.status !== 'resolved' && (
                  <View style={styles.resolution}>
                    <Text style={styles.fieldLabel}>Nota de resolución (obligatoria para cerrar)</Text>
                    <KlippTextField
                      label="Resumen de la solución"
                      value={resolutionNote}
                      onChangeText={setResolutionNote}
                      inputStyle={[styles.replyInput, styles.resolutionInput]}
                      containerStyle={styles.field}
                      placeholder="Resume la solución aplicada y qué se comunicó al usuario…"
                      multiline
                      maxLength={1000}
                    />
                  </View>
                )}


                <View style={styles.paymentSection}>
                  <Text style={styles.sectionTitle}>Historial de devoluciones</Text>
                  {refunds.length === 0 ? <Text style={styles.muted}>Todavía no hay devoluciones para esta reserva.</Text> : refunds.map((refund) => (
                    <View key={refund.refund_request_id} style={styles.paymentCard}>
                      <View style={styles.ticketTop}>
                        <Text style={styles.ticketName}>{Number(refund.amount_dop).toLocaleString('es-DO')} {refund.currency_code}</Text>
                        <StatusPill
                          label={refund.transfer_reversal_pending ? 'REVISAR TRASPASO PRO' : refund.status.toUpperCase()}
                          tone={refund.transfer_reversal_pending ? 'warning' : refund.status === 'succeeded' ? 'success' : refund.status === 'failed' ? 'danger' : 'neutral'}
                        />
                      </View>
                      <Text style={styles.muted}>Motivo: {refund.reason.replaceAll('_', ' ')} · {timeText(refund.created_at)}</Text>
                      {refund.customer_note && <Text style={styles.muted}>{refund.customer_note}</Text>}
                      {refund.failure_message && <Text style={styles.paymentWarning}>{refund.failure_message}</Text>}
                      {refund.transfer_reversal_pending && (
                        <Text style={styles.paymentWarning}>El reembolso al cliente se completó, pero la reversión del importe transferido al profesional todavía necesita conciliación.</Text>
                      )}
                      {(refund.status === 'processing' || refund.transfer_reversal_pending) && (
                        <PrimaryButton
                          title={busy === `refund-check:${refund.refund_request_id}`
                            ? 'Comprobando…'
                            : refund.transfer_reversal_pending
                              ? 'Reintentar reversión al profesional'
                              : 'Comprobar / reintentar devolución'}
                          variant="secondary"
                          disabled={Boolean(busy)}
                          onPress={() => void run(`refund-check:${refund.refund_request_id}`, async () => {
                            const { data, error: invokeError } = await supabase.functions.invoke('support-refund', {
                              body: { refundRequestId: refund.refund_request_id },
                            });
                            if (invokeError) throw invokeError;
                            if (!['succeeded', 'processing'].includes(data?.status)) {
                              throw new Error(data?.error ?? 'Stripe todavía no confirma el estado.');
                            }
                            await loadDetail(selected!);
                          }, 'Estado de devolución actualizado.')}
                        />
                      )}
                      {refund.stripe_refund_id && <Text style={styles.refundReference}>Stripe: {refund.stripe_refund_id}</Text>}
                    </View>
                  ))}
                </View>

                <View style={styles.paymentSection}>
                  <Text style={styles.sectionTitle}>Pagos de esta reserva</Text>
                  {!selected.booking_id ? <Text style={styles.muted}>Esta consulta no está vinculada a ninguna reserva.</Text> :
                    payments.length === 0 ? <Text style={styles.muted}>No hay ningún pago asociado a esta reserva.</Text> : payments.map((payment) => {
                      const remaining = Math.max(0, Number(payment.amount_dop) - Number(payment.refunded_amount_dop ?? 0));
                      return (
                        <View key={payment.payment_id} style={styles.paymentCard}>
                          <View style={styles.ticketTop}>
                            <Text style={styles.ticketName}>{payment.provider.toUpperCase()}</Text>
                            <StatusPill label={payment.status.toUpperCase()} tone={payment.status === 'refunded' ? 'success' : 'neutral'} />
                          </View>
                          <Text style={styles.paymentAmount}>{Number(payment.amount_dop).toLocaleString('es-DO')} DOP</Text>
                          <Text style={styles.muted}>Devuelto: {Number(payment.refunded_amount_dop ?? 0).toLocaleString('es-DO')} · Disponible: {remaining.toLocaleString('es-DO')} DOP</Text>
                          {payment.provider === 'azul' ? (
                            <Text style={styles.paymentWarning}>AZUL: la devolución todavía no está conectada en este entorno. No marques el pago como devuelto manualmente; hace falta completar la integración de AZUL y validar la operación con el proveedor.</Text>
                          ) : payment.provider !== 'stripe' ? (
                            <Text style={styles.paymentWarning}>Proveedor {payment.provider.toUpperCase()}: no existe un flujo de devolución habilitado desde soporte.</Text>
                          ) : null}
                          {payment.provider === 'stripe' && !payment.refund_supported && <Text style={styles.paymentWarning}>Este tipo o estado de pago no admite devolución automática desde soporte.</Text>}
                          {canRefund && payment.refund_supported && remaining > 0 && selected.status !== 'resolved' && (
                            <PrimaryButton title="Preparar devolución" variant="secondary" onPress={() => {
                              setRefundTarget(payment);
                              setRefundAmount(remaining.toFixed(2));
                              setRefundNote('Solicitud del cliente revisada por soporte');
                              setRefundReasonCode('requested_by_customer');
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
          <Text style={styles.fieldLabel}>Motivo</Text>
          <View style={styles.refundReasons}>
            {[
              { label: 'Cliente', value: 'requested_by_customer' },
              { label: 'Duplicado', value: 'duplicate' },
              { label: 'Servicio no prestado', value: 'service_not_provided' },
              { label: 'Problema con el servicio', value: 'service_issue' },
              { label: 'Fraude', value: 'fraudulent' },
              { label: 'Otro', value: 'other' },
            ].map((reason) => (
              <MotionPressable key={reason.value} onPress={() => setRefundReasonCode(reason.value)} style={[styles.reasonChip, refundReasonCode === reason.value && styles.reasonChipActive]}>
                <Text style={[styles.reasonText, refundReasonCode === reason.value && styles.reasonTextActive]}>{reason.label}</Text>
              </MotionPressable>
            ))}
          </View>
          <Text style={styles.fieldLabel}>Importe a devolver (DOP)</Text>
          <KlippTextField label="Importe a devolver (DOP)" value={refundAmount} onChangeText={setRefundAmount} keyboardType="decimal-pad" inputStyle={styles.refundInput} containerStyle={styles.field} placeholder="0.00" />
          <Text style={styles.fieldLabel}>Nota para auditoría</Text>
          <KlippTextField label="Motivo de la devolución" value={refundNote} onChangeText={setRefundNote} inputStyle={[styles.refundInput, styles.refundReason]} containerStyle={styles.field} multiline maxLength={1000} placeholder="Describe por qué se aprueba la devolución" />
          <View style={styles.actionRow}>
            <PrimaryButton title="Cancelar" variant="quiet" disabled={Boolean(busy)} onPress={() => setRefundTarget(null)} style={styles.actionButton} />
            <PrimaryButton title={busy?.startsWith('refund:') ? 'Procesando…' : 'Confirmar devolución'} disabled={Boolean(busy) || !refundAmount.trim() || !refundNote.trim()} onPress={() => void confirmRefund()} style={styles.actionButton} />
          </View>
        </SurfaceCard>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 14 },
  intro: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 18, borderRadius: 22, backgroundColor: KlippColors.ink },
  introCopy: { flex: 1, gap: 4 },
  eyebrow: { color: KlippColors.darkMuted, fontSize: 9, fontWeight: '900', letterSpacing: 1.1 },
  title: { color: KlippColors.white, fontSize: 19, lineHeight: 24, fontWeight: '900' },
  subtitle: { color: KlippColors.darkMuted, fontSize: 11, lineHeight: 16 },
  counter: { minWidth: 68, alignItems: 'center', padding: 10, borderRadius: 16, backgroundColor: KlippColors.cobaltDark },
  counterValue: { color: KlippColors.white, fontSize: 22, fontWeight: '900' },
  counterLabel: { color: KlippColors.darkMuted, fontSize: 8, fontWeight: '800' },
  metricsPanel: { padding: 14, gap: 11 },
  metricsHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metricTile: { flexGrow: 1, flexBasis: '22%', minWidth: 75, padding: 10, borderRadius: 16, backgroundColor: KlippColors.surfaceMuted, gap: 3 },
  metricValue: { color: KlippColors.navy, fontSize: 20, fontWeight: '900' },
  metricLabel: { color: KlippColors.muted, fontSize: 9, fontWeight: '800' },
  metricsFoot: { gap: 3 },
  metricsDisclaimer: { color: KlippColors.muted, fontSize: 8, lineHeight: 12 },
  prioritySuggestions: { gap: 7, borderTopWidth: 1, borderTopColor: KlippColors.border, paddingTop: 10 },
  prioritySuggestion: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 9, borderRadius: 16, backgroundColor: KlippColors.surfaceBlue },
  prioritySuggestionCopy: { flex: 1, gap: 3 },
  prioritySuggestionTitle: { color: KlippColors.navy, fontSize: 10, fontWeight: '900' },
  prioritySuggestionAction: { color: RoleThemes.admin.accentStrong, fontSize: 10, fontWeight: '900' },
  filterContent: { flexDirection: 'row', gap: 7, paddingVertical: 2 },
  filterChip: { paddingVertical: 8, paddingHorizontal: 13, borderRadius: 20, backgroundColor: KlippColors.surfaceMuted, borderWidth: 1, borderColor: KlippColors.border },
  filterChipActive: { backgroundColor: KlippColors.cobalt, borderColor: KlippColors.cobalt },
  filterText: { color: KlippColors.muted, fontSize: 10, fontWeight: '800' },
  filterTextActive: { color: KlippColors.white },
  searchInput: { minHeight: 42, borderRadius: 16, backgroundColor: KlippColors.white, borderWidth: 1, borderColor: KlippColors.border, paddingHorizontal: 13, color: KlippColors.navy, fontSize: 12 },
  columns: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  listColumn: { width: '34%', minWidth: 175, gap: 8 },
  detailColumn: { flex: 1, minWidth: 0, gap: 10, backgroundColor: KlippColors.white, padding: 12, borderRadius: 18, borderWidth: 1, borderColor: KlippColors.border },
  sectionTitle: { color: KlippColors.navy, fontSize: 14, fontWeight: '900' },
  conversationList: { maxHeight: 780 },
  conversationCard: { padding: 11, gap: 5, marginBottom: 8, borderRadius: 14, backgroundColor: KlippColors.white, borderWidth: 1, borderColor: KlippColors.border },
  conversationCardActive: { borderColor: KlippColors.cobaltDark, backgroundColor: KlippColors.surfaceBlue },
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
  priorityRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  priorityChip: { paddingHorizontal: 10, paddingVertical: 7, borderWidth: 1, borderColor: KlippColors.border, borderRadius: 20, backgroundColor: KlippColors.white },
  priorityChipActive: { backgroundColor: KlippColors.surfaceBlue, borderColor: RoleThemes.admin.accentStrong },
  priorityChipDisabled: { opacity: 0.45 },
  priorityText: { color: KlippColors.muted, fontSize: 10, fontWeight: '800' },
  priorityTextActive: { color: RoleThemes.admin.accentStrong },
  aiDraftPanel: { gap: 8, padding: 11, borderRadius: 16, borderWidth: 1, borderColor: KlippColors.warning, backgroundColor: KlippColors.surfaceWarning },
  aiDraftText: { color: KlippColors.navy, fontSize: 11, lineHeight: 17 },
  aiDraftSources: { color: KlippColors.muted, fontSize: 9, lineHeight: 13 },
  quickReplyRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  quickReplyChip: { paddingHorizontal: 9, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: KlippColors.border, backgroundColor: KlippColors.white },
  quickReplyText: { color: RoleThemes.admin.accentStrong, fontSize: 10, fontWeight: '800' },
  actionButton: { flexGrow: 1, minWidth: 70 },
  messageList: { maxHeight: 340, minHeight: 150, paddingVertical: 4 },
  messageCard: { padding: 10, borderRadius: 16, backgroundColor: KlippColors.surfaceMuted, marginBottom: 7, gap: 5 },
  messageStaff: { backgroundColor: KlippColors.surfaceSuccess },
  messageAssistant: { backgroundColor: KlippColors.surfaceBlue },
  messageInternal: { backgroundColor: KlippColors.surfaceWarning, borderWidth: 1, borderColor: KlippColors.warning },
  messageHeading: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  messageAuthor: { color: KlippColors.navy, fontSize: 10, fontWeight: '900' },
  messageTime: { color: KlippColors.muted, fontSize: 8 },
  messageBody: { color: KlippColors.navy, fontSize: 11, lineHeight: 16 },
  composer: { gap: 8, padding: 10, borderRadius: 14, backgroundColor: KlippColors.surfaceMuted },
  noteToggle: { flexDirection: 'row', gap: 5 },
  toggle: { borderRadius: 16, paddingVertical: 6, paddingHorizontal: 11, backgroundColor: KlippColors.surfaceMuted },
  toggleActive: { backgroundColor: KlippColors.cobaltDark },
  toggleInternal: { backgroundColor: KlippColors.surfaceWarning },
  toggleText: { color: KlippColors.muted, fontSize: 9, fontWeight: '800' },
  toggleTextActive: { color: KlippColors.white },
  replyInput: { minHeight: 60, maxHeight: 130, padding: 10, borderRadius: 16, borderWidth: 1, borderColor: KlippColors.border, color: KlippColors.navy, backgroundColor: KlippColors.white, fontSize: 11, textAlignVertical: 'top' },
  resolution: { padding: 10, borderRadius: 14, backgroundColor: KlippColors.surfaceMuted, gap: 7 },
  resolutionInput: { minHeight: 56 },
  paymentSection: { borderTopWidth: 1, borderTopColor: KlippColors.border, paddingTop: 10, gap: 8 },
  paymentCard: { padding: 10, borderRadius: 16, borderWidth: 1, borderColor: KlippColors.border, gap: 6 },
  paymentAmount: { color: KlippColors.navy, fontSize: 17, fontWeight: '900' },
  paymentWarning: { color: KlippColors.warning, fontSize: 10, lineHeight: 14, fontWeight: '700' },
  refundReference: { color: KlippColors.muted, fontSize: 8, fontWeight: '700' },
  emptyDetail: { alignItems: 'center', justifyContent: 'center', minHeight: 220, gap: 10 },
  emptyIcon: { color: KlippColors.cobaltDark, fontSize: 30 },
  empty: { color: KlippColors.muted, textAlign: 'center', paddingVertical: 16, fontSize: 11 },
  loading: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  error: { color: KlippColors.danger, fontSize: 11, fontWeight: '800' },
  notice: { color: KlippColors.success, fontSize: 11, fontWeight: '800' },
  refundForm: { gap: 8, padding: 14 },
  knowledgeToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 14, borderRadius: 16, backgroundColor: KlippColors.white, borderWidth: 1, borderColor: KlippColors.border },
  knowledgeToggleCopy: { flex: 1, gap: 3 },
  knowledgeToggleAction: { color: RoleThemes.admin.accentStrong, fontSize: 10, fontWeight: '900' },
  knowledgeEditor: { gap: 10, padding: 14 },
  knowledgeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  articlePills: { gap: 7, paddingVertical: 2 },
  articlePill: { width: 150, padding: 9, borderRadius: 16, backgroundColor: KlippColors.surfaceMuted, borderWidth: 1, borderColor: KlippColors.border, gap: 4 },
  articlePillActive: { backgroundColor: KlippColors.surfaceBlue, borderColor: KlippColors.cobaltDark },
  articlePillTitle: { color: KlippColors.navy, fontSize: 9, fontWeight: '900' },
  articlePillTitleActive: { color: RoleThemes.admin.accentStrong },
  articlePillStatus: { color: KlippColors.muted, fontSize: 8 },
  articleContent: { minHeight: 140, textAlignVertical: 'top' },
  publishToggle: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 },
  publishIndicator: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: KlippColors.muted },
  publishIndicatorOn: { backgroundColor: KlippColors.success, borderColor: KlippColors.success },
  publishLabel: { color: KlippColors.navy, fontSize: 10, fontWeight: '800' },
  fieldLabel: { color: KlippColors.navy, fontSize: 10, fontWeight: '900' },
  refundReasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  reasonChip: { borderRadius: 16, borderWidth: 1, borderColor: KlippColors.border, paddingVertical: 7, paddingHorizontal: 10, backgroundColor: KlippColors.white },
  reasonChipActive: { backgroundColor: KlippColors.cobaltDark, borderColor: KlippColors.cobaltDark },
  reasonText: { color: KlippColors.muted, fontSize: 9, fontWeight: '800' },
  reasonTextActive: { color: KlippColors.white },
  refundInput: { minHeight: 42, borderRadius: 16, backgroundColor: KlippColors.white, borderWidth: 1, borderColor: KlippColors.border, paddingHorizontal: 11, paddingVertical: 9, color: KlippColors.navy, fontSize: 12 },
  refundReason: { minHeight: 72, textAlignVertical: 'top' },
});
