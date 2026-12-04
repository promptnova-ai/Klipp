import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const encoder = new TextEncoder();

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function hex(bytes: ArrayBuffer) {
  return [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

async function verifyStripeSignature(rawBody: string, signatureHeader: string, secret: string) {
  const parts = signatureHeader.split(",").map((part) => part.trim());
  const timestamp = parts.find((part) => part.startsWith("t="))?.slice(2);
  const signatures = parts.filter((part) => part.startsWith("v1=")).map((part) => part.slice(3));
  if (!timestamp || signatures.length === 0 || !/^\d+$/.test(timestamp)) return false;

  const timestampNumber = Number(timestamp);
  if (!Number.isFinite(timestampNumber) || Math.abs(Date.now() / 1000 - timestampNumber) > 300) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${timestamp}.${rawBody}`),
  );
  const expected = hex(signed);
  return signatures.some((candidate) => constantTimeEqual(candidate, expected));
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const signature = req.headers.get("Stripe-Signature");
  const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!signature || !webhookSecret || !supabaseUrl || !serviceRoleKey) {
    return json({ error: "Webhook is not configured" }, 503);
  }

  const rawBody = await req.text();
  const valid = await verifyStripeSignature(rawBody, signature, webhookSecret).catch(() => false);
  if (!valid) return json({ error: "Invalid Stripe signature" }, 400);

  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return json({ error: "Invalid event body" }, 400);
  }

  if (!event?.id || !event?.type || !event?.data?.object) {
    return json({ error: "Malformed Stripe event" }, 400);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const session = event.data.object;

  try {
    if (
      (event.type === "checkout.session.completed" ||
       event.type === "checkout.session.async_payment_succeeded") &&
      session.payment_status === "paid"
    ) {
      const bookingId = session.metadata?.booking_id;
      if (!bookingId || !session.id || !session.amount_total || !session.currency) {
        return json({ error: "Checkout session is missing required metadata" }, 400);
      }
      const { error } = await admin.rpc("stripe_apply_checkout_paid", {
        p_event_id: event.id,
        p_event_type: event.type,
        p_session_id: session.id,
        p_payment_intent_id: typeof session.payment_intent === "string" ? session.payment_intent : null,
        p_booking_id: bookingId,
        p_amount_minor: session.amount_total,
        p_currency: String(session.currency).toUpperCase(),
      });
      if (error) throw error;
    } else if (
      event.type === "checkout.session.expired" ||
      event.type === "checkout.session.async_payment_failed"
    ) {
      if (!session.id) return json({ error: "Checkout session id missing" }, 400);
      const { error } = await admin.rpc("stripe_apply_checkout_failed", {
        p_event_id: event.id,
        p_event_type: event.type,
        p_session_id: session.id,
      });
      if (error) throw error;
    } else if (
      event.type === "refund.created" ||
      event.type === "refund.updated" ||
      event.type === "refund.failed"
    ) {
      const refund = event.data.object;
      const refundRequestId = refund.metadata?.klipp_refund_request_id;
      // Ignore refunds not initiated by Klipp.
      if (refundRequestId) {
        if (!refund.id || !Number.isSafeInteger(refund.amount) || !refund.currency) {
          return json({ error: "Stripe refund is missing required fields" }, 400);
        }
        const { error } = await admin.rpc("stripe_apply_refund_event", {
          p_event_id: event.id,
          p_event_type: event.type,
          p_refund_request_id: refundRequestId,
          p_stripe_refund_id: refund.id,
          p_status: event.type === "refund.failed" ? "failed" : String(refund.status ?? "pending"),
          p_amount_minor: refund.amount,
          p_currency: String(refund.currency).toUpperCase(),
        });
        if (error) throw error;
      }
    }

    return json({ received: true });
  } catch (error) {
    // Return 5xx so Stripe retries transient failures. The SQL RPC is atomic
    // and event-idempotent, so retries cannot create a second payout.
    return json({
      error: error instanceof Error ? error.message : "Webhook processing failed",
    }, 500);
  }
});
