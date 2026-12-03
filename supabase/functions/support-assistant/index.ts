import { createClient } from "npm:@supabase/supabase-js@2";
import { parseBearerToken } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function findArticles(message: string, articles: Array<{ slug: string; title: string; content: string; keywords: string[] }>) {
  const text = normalize(message);
  return articles
    .map((article) => {
      const terms = [article.title, ...article.keywords].map(normalize);
      const score = terms.reduce((total, term) => {
        if (term.length < 3) return total;
        return total + (text.includes(term) ? (term.includes(" ") ? 3 : 1) : 0);
      }, 0);
      return { ...article, score };
    })
    .filter((article) => article.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
}

function requiresHuman(message: string) {
  const text = normalize(message);
  return [
    "reembolso", "devolucion", "devolver", "refund", "cargo no reconocido",
    "cobro duplicado", "me cobraron dos veces", "fraude", "estafa",
    "dinero no recibido", "pago retenido", "no reconozco el pago",
    "cancelar un pago", "contracargo", "chargeback",
  ].some((term) => text.includes(normalize(term)));
}

function extractResponseText(payload: Record<string, unknown>) {
  if (typeof payload.output_text === "string" && payload.output_text.trim()) return payload.output_text.trim();
  const output = Array.isArray(payload.output) ? payload.output : [];
  const parts: string[] = [];
  for (const item of output) {
    if (!item || typeof item !== "object") continue;
    const content = (item as { content?: unknown }).content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (!block || typeof block !== "object") continue;
      const entry = block as { type?: string; text?: string };
      if (entry.type === "output_text" && typeof entry.text === "string") parts.push(entry.text);
    }
  }
  return parts.join("\n").trim();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const token = parseBearerToken(req.headers.get("Authorization"));
    if (!token) return json({ error: "Authentication required" }, 401);

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return json({ error: "Server configuration error" }, 500);

    const payload = await req.json();
    const conversationId = typeof payload?.conversationId === "string" ? payload.conversationId : "";
    if (!conversationId) return json({ error: "conversationId is required" }, 400);

    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Invalid session" }, 401);

    const [{ data: conversation, error: conversationError }, { data: messages, error: messagesError }, { data: articles, error: articlesError }] = await Promise.all([
      userClient.from("support_conversations")
        .select("id, requester_id, booking_id, status, needs_human")
        .eq("id", conversationId)
        .maybeSingle(),
      userClient.from("support_messages")
        .select("id, sender_type, body, created_at")
        .eq("conversation_id", conversationId)
        .eq("is_internal", false)
        .order("created_at", { ascending: false })
        .limit(10),
      userClient.from("support_articles")
        .select("slug, title, content, keywords")
        .eq("active", true)
        .eq("locale", "es-DO"),
    ]);
    if (conversationError) throw conversationError;
    if (messagesError) throw messagesError;
    if (articlesError) throw articlesError;
    if (!conversation || conversation.requester_id !== authData.user.id) return json({ error: "Conversation not found" }, 404);
    if (["assigned", "waiting_staff", "waiting_user", "resolved", "closed"].includes(conversation.status) || conversation.needs_human) {
      return json({ mode: "human", escalated: true, reply: null });
    }

    const latestUserMessage = (messages ?? []).find((message) => message.sender_type === "user");
    if (!latestUserMessage?.body || !latestUserMessage.id) return json({ error: "No user message to answer" }, 400);

    const serviceClient = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: previousReply, error: previousReplyError } = await serviceClient.from("support_messages")
      .select("body, metadata")
      .eq("conversation_id", conversationId)
      .contains("metadata", { reply_to_message_id: latestUserMessage.id })
      .maybeSingle();
    if (previousReplyError) throw previousReplyError;
    if (previousReply) {
      return json({
        mode: previousReply.metadata?.mode ?? "ai",
        escalated: previousReply.metadata?.escalated === true,
        reply: previousReply.body,
        idempotent: true,
      });
    }

    async function addAssistantReply(reply: string, mode: string, escalated: boolean, articleSlugs: string[] = []) {
      const { error: insertError } = await serviceClient.from("support_messages").insert({
        conversation_id: conversationId,
        sender_type: "assistant",
        body: reply.slice(0, 4000),
        metadata: {
          mode,
          escalated,
          article_slugs: articleSlugs,
          reply_to_message_id: latestUserMessage.id,
          model: mode === "ai" ? (Deno.env.get("OPENAI_SUPPORT_MODEL") ?? null) : null,
        },
      });
      if (insertError && insertError.code !== "23505") throw insertError;
      await serviceClient.from("support_conversations")
        .update({ updated_at: new Date().toISOString(), last_message_at: new Date().toISOString() })
        .eq("id", conversationId)
        .eq("requester_id", authData.user.id);
    }

    if (requiresHuman(latestUserMessage.body)) {
      const { error } = await userClient.rpc("support_escalate_conversation", {
        p_conversation_id: conversationId,
        p_reason: "payment_or_sensitive_request",
      });
      if (error) throw error;
      const reply = "Voy a derivar esta consulta al equipo de soporte para que revise tu caso. No compartas datos completos de tarjeta, contraseñas ni códigos de seguridad por este chat.";
      await addAssistantReply(reply, "human", true);
      return json({ mode: "human", escalated: true, reply });
    }

    let bookingContext = "";
    if (conversation.booking_id) {
      const { data: booking, error: bookingError } = await userClient.from("bookings")
        .select("status, scheduled_start, price_dop")
        .eq("id", conversation.booking_id)
        .maybeSingle();
      if (bookingError) throw bookingError;
      if (booking) {
        const statusDescriptions: Record<string, string> = {
          requested: "Solicitud enviada; pendiente de aceptación por un profesional.",
          awaiting_payment: "Un profesional ha aceptado; el cliente debe completar el pago para confirmar.",
          scheduled: "Reserva confirmada y programada.",
          en_route: "El profesional ha indicado que está en camino. El usuario puede abrir Reservas y seguir la ubicación en vivo.",
          arrived: "El profesional ha indicado que llegó al domicilio.",
          in_progress: "El servicio figura en curso.",
          completed: "El profesional ha marcado el servicio como terminado; el cliente puede revisar y confirmar.",
          confirmed: "Servicio confirmado por el cliente.",
          cancelled: "Reserva cancelada.",
          disputed: "Reserva con una incidencia registrada; requiere revisión del equipo.",
          expired: "Solicitud expirada.",
        };
        bookingContext = [
          `Estado actual de la reserva: ${statusDescriptions[booking.status] ?? "Estado no reconocido."}`,
          `Fecha y hora programada: ${new Date(booking.scheduled_start).toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" })}.`,
          `Importe registrado en la reserva: ${Number(booking.price_dop).toLocaleString("es-DO")} DOP. Este dato no confirma que el pago se haya completado.`,
        ].join("\\n");
      }
    }

    let matchingArticles = findArticles(latestUserMessage.body, articles ?? []);
    if (matchingArticles.length === 0 && conversation.booking_id) {
      const reservationArticle = (articles ?? []).find((article) => article.slug === "seguir-reserva");
      if (reservationArticle) matchingArticles = [{ ...reservationArticle, score: 1 }];
    }
    if (matchingArticles.length === 0) {
      const { error } = await userClient.rpc("support_escalate_conversation", {
        p_conversation_id: conversationId,
        p_reason: "no_knowledge_base_match",
      });
      if (error) throw error;
      const reply = "No tengo información suficientemente fiable para resolver esta consulta. La he pasado al equipo de Klipp para que te atienda una persona.";
      await addAssistantReply(reply, "human", true);
      return json({ mode: "human", escalated: true, reply });
    }

    const apiKey = Deno.env.get("OPENAI_API_KEY");
    const model = Deno.env.get("OPENAI_SUPPORT_MODEL");
    let reply: string | null = null;
    let mode = "knowledge_base";

    if (apiKey && model) {
      const history = [...(messages ?? [])].reverse().map((message) => ({
        role: message.sender_type === "assistant" ? "assistant" : "user",
        content: message.body,
      }));
      const knowledge = matchingArticles.map((article) => `ARTÍCULO: ${article.title}\n${article.content}`).join("\n\n");
      const response = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          store: false,
          max_output_tokens: 420,
          input: [
            {
              role: "system",
              content: "Eres la primera línea de ayuda de Klipp, una app de servicios a domicilio en República Dominicana. Responde en español claro y amable. Usa exclusivamente la información de los artículos proporcionados; si la respuesta no está respaldada, di que no puedes confirmarla y deriva a una persona. Explica pasos concretos dentro de la app cuando estén descritos. No inventes políticas, plazos, importes, estados de reservas ni acciones. No solicites contraseñas, códigos OTP, CVV ni números completos de tarjeta. Nunca prometas, autorices o ejecutes pagos, reembolsos, cancelaciones financieras, cambios de cuenta ni operaciones administrativas. Los problemas de pago, reembolso, fraude, cobro desconocido, seguridad o quejas sensibles siempre requieren una persona. Si la consulta no corresponde a los artículos, devuelve exactamente HUMAN_HANDOFF. Responde con un máximo de 110 palabras.\n\nARTÍCULOS DE AYUDA:\n" + knowledge,
            },
            ...history,
          ],
        }),
      });
      if (!response.ok) {
        const errorText = await response.text();
        console.error("OpenAI support response failed", response.status, errorText.slice(0, 500));
        return json({ error: "AI temporarily unavailable", mode: "knowledge_base" }, 503);
      }
      const result = await response.json();
      reply = extractResponseText(result);
      mode = "ai";
    } else {
      reply = matchingArticles[0].content;
    }

    if (!reply || reply.includes("HUMAN_HANDOFF")) {
      const { error } = await userClient.rpc("support_escalate_conversation", {
        p_conversation_id: conversationId,
        p_reason: "assistant_could_not_answer",
      });
      if (error) throw error;
      const reply = "Voy a pasar tu consulta al equipo de Klipp porque necesita una revisión personalizada.";
      await addAssistantReply(reply, "human", true, matchingArticles.map((article) => article.slug));
      return json({ mode: "human", escalated: true, reply });
    }

    await addAssistantReply(reply, mode, false, matchingArticles.map((article) => article.slug));

    return json({ mode, escalated: false, reply });
  } catch (error) {
    console.error("Support assistant failed", error);
    return json({ error: "Could not answer the support message" }, 500);
  }
});
