import { createClient } from "npm:@supabase/supabase-js@2";
import { verifyStripeSignature } from "../_shared/stripe-signature.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, stripe-signature",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  const expectedMode = Deno.env.get("STRIPE_MODE");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!webhookSecret || !supabaseUrl || !serviceRoleKey || !["test", "live"].includes(expectedMode ?? "")) {
    return jsonResponse({ error: "Stripe webhook is not configured" }, 503);
  }

  try {
    const rawBody = await req.text();
    const signature = req.headers.get("stripe-signature");
    if (!signature || !(await verifyStripeSignature(rawBody, signature, webhookSecret))) {
      return jsonResponse({ error: "Invalid Stripe signature" }, 400);
    }

    const event = JSON.parse(rawBody);
    if (typeof event?.id !== "string" || typeof event?.type !== "string") {
      return jsonResponse({ error: "Invalid Stripe event" }, 400);
    }
    const expectedLiveMode = expectedMode === "live";
    if (Boolean(event.livemode) !== expectedLiveMode) {
      return jsonResponse({ error: "Stripe event mode does not match this environment" }, 400);
    }

    const object = event?.data?.object ?? {};
    const isCheckoutSuccess = event.type === "checkout.session.completed"
      || event.type === "checkout.session.async_payment_succeeded";
    const isCheckoutFailure = event.type === "checkout.session.async_payment_failed";
    const isIntentSuccess = event.type === "payment_intent.succeeded";
    const isIntentFailure = event.type === "payment_intent.payment_failed";

    if (isCheckoutSuccess && object.payment_status !== "paid") {
      return jsonResponse({ received: true, status: "checkout_not_paid" });
    }
    if (!isCheckoutSuccess && !isCheckoutFailure && !isIntentSuccess && !isIntentFailure) {
      return jsonResponse({ received: true, status: "ignored" });
    }

    const paymentIntentId = isCheckoutSuccess || isCheckoutFailure
      ? (typeof object.payment_intent === "string" ? object.payment_intent : object.payment_intent?.id)
      : object.id;
    const paymentId = typeof object.metadata?.payment_id === "string" ? object.metadata.payment_id : null;
    if (typeof paymentId !== "string" || !/^[0-9a-f-]{36}$/i.test(paymentId)
      || typeof paymentIntentId !== "string" || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId)) {
      return jsonResponse({ error: "Stripe event is missing its Klipp payment reference" }, 400);
    }

    let amountReceivedMinor: number | null = null;
    let currency: string | null = null;
    let failureMessage: string | null = null;
    let processingType: string;

    if (isCheckoutSuccess) {
      amountReceivedMinor = Number(object.amount_total);
      currency = typeof object.currency === "string" ? object.currency : null;
      processingType = "payment_intent.succeeded";
    } else if (isIntentSuccess) {
      amountReceivedMinor = Number(object.amount_received);
      currency = typeof object.currency === "string" ? object.currency : null;
      processingType = "payment_intent.succeeded";
    } else {
      failureMessage = typeof object.last_payment_error?.message === "string"
        ? object.last_payment_error.message.slice(0, 500)
        : "Stripe payment attempt failed";
      processingType = "payment_intent.payment_failed";
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { error: attachError } = await admin.rpc("attach_stripe_payment_intent", {
      p_payment_id: paymentId,
      p_payment_intent_id: paymentIntentId,
    });
    if (attachError) {
      console.error("Stripe webhook could not link PaymentIntent", event.id, attachError);
      return jsonResponse({ error: "Payment reference could not be linked" }, 409);
    }

    const { data, error } = await admin.rpc("process_stripe_webhook_event", {
      p_event_id: event.id,
      p_event_type: processingType,
      p_payment_intent_id: paymentIntentId,
      p_amount_received_minor: Number.isSafeInteger(amountReceivedMinor) ? amountReceivedMinor : null,
      p_currency: currency,
      p_failure_message: failureMessage,
    });
    if (error) {
      console.error("Stripe webhook database processing failed", event.id, error);
      return jsonResponse({ error: "Webhook processing failed" }, 500);
    }

    return jsonResponse({ received: true, result: data });
  } catch (error) {
    console.error("Stripe webhook handler failed", error);
    return jsonResponse({ error: "Webhook handler failed" }, 500);
  }
});
