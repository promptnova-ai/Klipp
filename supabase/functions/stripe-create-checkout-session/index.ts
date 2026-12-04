import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": Deno.env.get("APP_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authorization = req.headers.get("Authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!token) return json({ error: "Authentication required" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const stripeSecretKey = Deno.env.get("STRIPE_SECRET_KEY");
  const appOrigin = Deno.env.get("APP_ORIGIN");

  if (!supabaseUrl || !anonKey || !serviceRoleKey || !stripeSecretKey || !appOrigin) {
    return json({ error: "Payment service is not configured" }, 503);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Invalid session" }, 401);

  let bookingId: string;
  try {
    const body = await req.json();
    bookingId = String(body?.bookingId ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(bookingId)) {
      return json({ error: "Invalid booking id" }, 400);
    }
  } catch {
    return json({ error: "Invalid request body" }, 400);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: attemptRows, error: attemptError } = await admin.rpc("stripe_create_payment_attempt", {
    p_booking_id: bookingId,
    p_client_id: authData.user.id,
  });
  if (attemptError || !attemptRows?.[0]) {
    return json({ error: attemptError?.message ?? "Could not create payment attempt" }, 409);
  }

  const attempt = attemptRows[0] as { payment_id: string; amount_minor: number; currency: string };
  const form = new URLSearchParams();
  form.set("mode", "payment");
  form.set("success_url", `${appOrigin.replace(/\/$/, "")}/bookings?checkout=success&session_id={CHECKOUT_SESSION_ID}`);
  form.set("cancel_url", `${appOrigin.replace(/\/$/, "")}/bookings?checkout=cancelled&booking_id=${encodeURIComponent(bookingId)}`);
  form.set("client_reference_id", bookingId);
  form.set("metadata[booking_id]", bookingId);
  form.set("metadata[payment_id]", attempt.payment_id);
  form.set("metadata[client_id]", authData.user.id);
  form.set("line_items[0][quantity]", "1");
  form.set("line_items[0][price_data][currency]", String(attempt.currency).toLowerCase());
  form.set("line_items[0][price_data][unit_amount]", String(attempt.amount_minor));
  form.set("line_items[0][price_data][product_data][name]", "Servicio Klipp");
  form.set("line_items[0][price_data][product_data][description]", `Reserva ${bookingId.slice(0, 8)}`);

  const stripeResponse = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${stripeSecretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": `klipp-checkout-${attempt.payment_id}`,
    },
    body: form,
  });

  const stripePayload = await stripeResponse.json().catch(() => ({}));
  if (!stripeResponse.ok || !stripePayload.id || !stripePayload.url) {
    await admin.rpc("stripe_mark_payment_failed", { p_payment_id: attempt.payment_id });
    return json({
      error: "Stripe could not create the checkout session",
      code: stripePayload?.error?.code ?? "stripe_checkout_error",
    }, 502);
  }

  const { error: attachError } = await admin.rpc("stripe_attach_checkout_session", {
    p_payment_id: attempt.payment_id,
    p_session_id: stripePayload.id,
  });
  if (attachError) {
    // The session exists at Stripe, but the local ledger could not be linked.
    // Do not return its URL; support can reconcile the orphaned session by metadata.
    return json({ error: "Checkout was created but could not be linked. Contact support." }, 500);
  }

  return json({ checkoutUrl: stripePayload.url, paymentId: attempt.payment_id });
});
