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

  const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!token) return json({ error: "Authentication required" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const stripeSecretKey = Deno.env.get("STRIPE_SECRET_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !stripeSecretKey) {
    return json({ error: "Refund service is not configured" }, 503);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Invalid session" }, 401);

  const { data: allowed, error: permissionError } = await authClient.rpc("has_admin_permission", {
    p_permission_code: "finance.reconcile",
  });
  if (permissionError || allowed !== true) return json({ error: "Permission denied: finance.reconcile" }, 403);

  let body: { paymentId?: unknown; amountMinor?: unknown; reason?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request body" }, 400);
  }
  const paymentId = typeof body.paymentId === "string" ? body.paymentId : "";
  const amountMinor = Number(body.amountMinor);
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(paymentId)) {
    return json({ error: "Invalid payment id" }, 400);
  }
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) return json({ error: "Invalid refund amount" }, 400);
  if (reason.length < 5 || reason.length > 1000) return json({ error: "A reason of 5 to 1000 characters is required" }, 400);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: requests, error: requestError } = await admin.rpc("stripe_request_refund", {
    p_payment_id: paymentId,
    p_amount_minor: amountMinor,
    p_reason: reason,
    p_actor_id: authData.user.id,
  });
  if (requestError || !requests?.[0]) {
    return json({ error: requestError?.message ?? "Could not reserve refund" }, 409);
  }

  const request = requests[0] as {
    refund_request_id: string;
    payment_intent_id: string;
    amount_minor: number;
    currency: string;
    request_status: string;
    stripe_refund_id: string | null;
  };

  if (request.request_status === "succeeded" || request.request_status === "submitted") {
    return json({
      refundRequestId: request.refund_request_id,
      refundId: request.stripe_refund_id,
      status: request.request_status,
      amountMinor: request.amount_minor,
      currency: request.currency,
      reused: true,
    });
  }

  const form = new URLSearchParams();
  form.set("payment_intent", request.payment_intent_id);
  form.set("amount", String(request.amount_minor));
  form.set("reason", "requested_by_customer");
  form.set("metadata[klipp_refund_request_id]", request.refund_request_id);
  form.set("metadata[klipp_actor_id]", authData.user.id);

  const stripeResponse = await fetch("https://api.stripe.com/v1/refunds", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${stripeSecretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": `klipp-refund-${request.refund_request_id}`,
    },
    body: form,
  });
  const stripePayload = await stripeResponse.json().catch(() => ({}));
  if (!stripeResponse.ok || !stripePayload.id) {
    const stripeMessage = stripePayload?.error?.message ?? "Stripe could not confirm the refund request";
    // A 5xx or rate limit can be ambiguous: keep the request reserved so a retry
    // reuses the same Stripe idempotency key instead of creating a second refund.
    if (stripeResponse.status >= 500 || stripeResponse.status === 429) {
      return json({ error: stripeMessage, retryable: true, refundRequestId: request.refund_request_id }, 502);
    }
    await admin.rpc("stripe_fail_refund", {
      p_refund_request_id: request.refund_request_id,
      p_failure_message: stripeMessage,
    });
    return json({ error: stripeMessage }, 502);
  }

  const { error: attachError } = await admin.rpc("stripe_attach_refund", {
    p_refund_request_id: request.refund_request_id,
    p_stripe_refund_id: stripePayload.id,
  });
  if (attachError) {
    // Stripe accepted the request. The signed webhook can still reconcile it
    // using metadata. Return the reference so support can trace the operation.
    return json({ error: "Refund submitted to Stripe but local linking failed", refundId: stripePayload.id }, 502);
  }

  return json({
    refundRequestId: request.refund_request_id,
    refundId: stripePayload.id,
    status: stripePayload.status ?? "pending",
    amountMinor: request.amount_minor,
    currency: request.currency,
  });
});
