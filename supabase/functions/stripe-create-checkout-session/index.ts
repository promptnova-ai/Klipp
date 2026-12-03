import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function appendCheckoutParams(baseUrl: string, bookingId: string, includeSession: boolean) {
  const parsed = new URL(baseUrl);
  if (parsed.protocol !== "https:") throw new Error("Checkout return URLs must use HTTPS");
  const separator = baseUrl.includes("?") ? "&" : "?";
  const sessionParam = includeSession ? "&session_id={CHECKOUT_SESSION_ID}" : "";
  return `${baseUrl}${separator}booking_id=${encodeURIComponent(bookingId)}${sessionParam}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
    const accessToken = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) return jsonResponse({ error: "Authentication required" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const stripeSecretKey = Deno.env.get("STRIPE_SECRET_KEY");
    const successBaseUrl = Deno.env.get("STRIPE_CHECKOUT_SUCCESS_URL");
    const cancelBaseUrl = Deno.env.get("STRIPE_CHECKOUT_CANCEL_URL");
    if (!supabaseUrl || !anonKey) return jsonResponse({ error: "Server configuration error" }, 500);
    if (!stripeSecretKey || !successBaseUrl || !cancelBaseUrl) {
      return jsonResponse({ error: "Stripe Checkout is not configured", code: "STRIPE_NOT_CONFIGURED" }, 503);
    }

    const requestBody = await req.json();
    const bookingId = requestBody?.bookingId;
    if (typeof bookingId !== "string" || !/^[0-9a-f-]{36}$/i.test(bookingId)) {
      return jsonResponse({ error: "A valid bookingId is required" }, 400);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authResult, error: authError } = await userClient.auth.getUser(accessToken);
    if (authError || !authResult.user) return jsonResponse({ error: "Invalid session" }, 401);

    // Postgres checks ownership, accepted professional, booking state and amount.
    // The client never supplies the amount or currency.
    const { data: attemptRows, error: attemptError } = await userClient.rpc("create_stripe_payment_attempt", {
      p_booking_id: bookingId,
    });
    if (attemptError) {
      console.error("Could not create Stripe payment attempt", attemptError);
      return jsonResponse({ error: "Booking is not ready for payment" }, 409);
    }

    const attempt = Array.isArray(attemptRows) ? attemptRows[0] : attemptRows;
    if (!attempt?.payment_id || attempt.currency_code !== "DOP") {
      return jsonResponse({ error: "Invalid payment attempt returned by the server" }, 500);
    }

    const amountDop = Number(attempt.amount_dop);
    const amountMinor = Math.round(amountDop * 100);
    if (!Number.isFinite(amountDop) || amountMinor < 1 || !Number.isSafeInteger(amountMinor)) {
      return jsonResponse({ error: "Booking amount is outside Stripe's supported limits" }, 422);
    }

    const successUrl = appendCheckoutParams(successBaseUrl, bookingId, true);
    const cancelUrl = appendCheckoutParams(cancelBaseUrl, bookingId, false);
    const expiresAt = Math.floor(new Date(attempt.checkout_expires_at).getTime() / 1000);
    if (!Number.isSafeInteger(expiresAt) || expiresAt - Math.floor(Date.now() / 1000) < 30 * 60) {
      return jsonResponse({ error: "Checkout attempt is too close to expiry; retry payment" }, 409);
    }
    const params = new URLSearchParams();
    params.set("mode", "payment");
    params.set("expires_at", String(expiresAt));
    params.set("payment_method_types[0]", "card");
    params.set("line_items[0][price_data][currency]", "dop");
    params.set("line_items[0][price_data][unit_amount]", String(amountMinor));
    params.set("line_items[0][price_data][product_data][name]", "Servicio Klipp");
    params.set("line_items[0][price_data][product_data][description]", `Reserva ${bookingId}`);
    params.set("line_items[0][quantity]", "1");
    params.set("client_reference_id", bookingId);
    params.set("metadata[payment_id]", attempt.payment_id);
    params.set("metadata[booking_id]", bookingId);
    params.set("payment_intent_data[metadata][payment_id]", attempt.payment_id);
    params.set("payment_intent_data[metadata][booking_id]", bookingId);
    params.set("success_url", successUrl);
    params.set("cancel_url", cancelUrl);
    if (authResult.user.email) params.set("customer_email", authResult.user.email);

    const stripeResponse = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${stripeSecretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": `klipp-checkout-${attempt.payment_id}`,
      },
      body: params.toString(),
    });
    const session = await stripeResponse.json();
    if (!stripeResponse.ok || typeof session?.id !== "string" || typeof session?.url !== "string") {
      console.error("Stripe Checkout Session creation failed", stripeResponse.status, session?.error?.type);
      return jsonResponse({ error: "Could not create secure checkout session" }, 502);
    }

    return jsonResponse({
      checkoutUrl: session.url,
      sessionId: session.id,
      paymentId: attempt.payment_id,
      amountDop,
      currency: "DOP",
      expiresAt: attempt.checkout_expires_at,
    });
  } catch (error) {
    console.error("Stripe Checkout initialization failed", error);
    return jsonResponse({ error: "Could not initialize secure checkout" }, 500);
  }
});
