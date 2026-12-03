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

async function stripeRequest(path: string, key: string, accountId?: string, body?: URLSearchParams, idempotencyKey?: string) {
  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
  if (accountId) headers["Stripe-Account"] = accountId;
  if (body) headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  return await fetch(`https://api.stripe.com/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers,
    body: body?.toString(),
  });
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
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!url || !anonKey || !serviceKey) return json({ error: "Server configuration error" }, 500);
    if (!stripeKey) return json({ error: "Stripe refunds are not configured. The operation has not been executed." }, 503);

    const payload = await req.json();
    const operationId = typeof payload?.operationId === "string" ? payload.operationId : "";
    if (!operationId) return json({ error: "operationId is required" }, 400);

    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Invalid session" }, 401);

    const [{ data: owner, error: ownerError }, { data: permission, error: permissionError }] = await Promise.all([
      userClient.rpc("is_super_admin"),
      userClient.rpc("has_admin_permission", { p_permission_code: "payments.refund" }),
    ]);
    if (ownerError || permissionError) return json({ error: "Could not verify refund permissions" }, 403);
    if (owner !== true && permission !== true) return json({ error: "Refund permission required" }, 403);

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: operation, error: operationError } = await admin.from("support_refund_operations")
      .select("id, payment_id, conversation_id, requested_by, amount_dop, reason, idempotency_key, provider_refund_id, status, updated_at, created_at")
      .eq("id", operationId)
      .maybeSingle();
    if (operationError) throw operationError;
    if (!operation) return json({ error: "Refund operation not found" }, 404);
    if (operation.status === "succeeded") return json({ success: true, status: "succeeded", idempotent: true });
    if (operation.status === "processing" && !operation.provider_refund_id) {
      const updatedAt = Date.parse(operation.updated_at ?? operation.created_at);
      if (Number.isFinite(updatedAt) && Date.now() - updatedAt > 22 * 60 * 60 * 1000) {
        return json({ error: "The original Stripe request may still have completed. Manual reconciliation is required before retrying.", status: "processing" }, 409);
      }
    }
    if (["failed", "rejected"].includes(operation.status)) {
      return json({ error: "This refund operation is closed. Review the provider response and create a new operation if appropriate.", status: operation.status }, 409);
    }

    const { data: payment, error: paymentError } = await admin.from("payments")
      .select("id, provider, stripe_payment_intent_id, stripe_charge_type, stripe_connected_account_id, amount_dop, refunded_amount_dop, status")
      .eq("id", operation.payment_id)
      .maybeSingle();
    if (paymentError) throw paymentError;
    if (!payment || payment.provider !== "stripe" || !payment.stripe_payment_intent_id) {
      return json({ error: "This payment is not a Stripe payment and cannot be refunded automatically." }, 409);
    }
    if (!["platform", "destination", "direct"].includes(payment.stripe_charge_type)) {
      return json({ error: "The Stripe charge model is not supported for automated refunds." }, 409);
    }
    if (payment.stripe_charge_type === "direct" && !payment.stripe_connected_account_id) {
      return json({ error: "The connected account for this direct charge is missing." }, 409);
    }

    const amountMinor = Math.round(Number(operation.amount_dop) * 100);
    const remaining = Number(payment.amount_dop) - Number(payment.refunded_amount_dop ?? 0);
    if (!Number.isFinite(amountMinor) || amountMinor <= 0 || Number(operation.amount_dop) > remaining) {
      return json({ error: "Refund amount is invalid or exceeds the remaining balance." }, 409);
    }

    const accountId = payment.stripe_charge_type === "direct" ? payment.stripe_connected_account_id : undefined;

    let refund: Record<string, unknown> | null = null;
    if (operation.provider_refund_id) {
      const existingRefund = await stripeRequest(`refunds/${encodeURIComponent(operation.provider_refund_id)}`, stripeKey, accountId);
      const existingPayload = await existingRefund.json();
      if (!existingRefund.ok) {
        console.error("Could not retrieve existing Stripe refund", existingRefund.status, existingPayload);
        return json({ error: "Could not verify the current status of the existing Stripe refund." }, 502);
      }
      refund = existingPayload;
    } else {
      const paymentIntentResponse = await stripeRequest(`payment_intents/${encodeURIComponent(payment.stripe_payment_intent_id)}`, stripeKey, accountId);
      const paymentIntentPayload = await paymentIntentResponse.json();
      if (!paymentIntentResponse.ok) {
        console.error("Could not retrieve Stripe PaymentIntent", paymentIntentResponse.status, paymentIntentPayload);
        return json({ error: "Could not verify the Stripe payment before refunding." }, 502);
      }
      if (paymentIntentPayload.currency !== "dop" || paymentIntentPayload.status !== "succeeded") {
        const message = paymentIntentPayload.currency !== "dop"
          ? "The Stripe payment currency does not match the Klipp DOP ledger."
          : "Only captured, successful Stripe payments can be refunded. An authorization must be cancelled instead.";
        await admin.rpc("support_finalize_refund", {
          p_operation_id: operationId,
          p_provider_refund_id: null,
          p_succeeded: false,
          p_error_code: "payment_not_refundable",
          p_error_message: message,
        });
        return json({ error: message }, 409);
      }

      const { error: markProcessingError } = await admin.from("support_refund_operations")
        .update({ status: "processing", updated_at: new Date().toISOString() })
        .eq("id", operationId)
        .in("status", ["pending", "processing"]);
      if (markProcessingError) throw markProcessingError;

      const form = new URLSearchParams();
      form.set("payment_intent", payment.stripe_payment_intent_id);
      form.set("amount", String(amountMinor));
      form.set("metadata[klipp_refund_operation_id]", operationId);
      form.set("metadata[klipp_support_conversation_id]", operation.conversation_id ?? "");
      if (payment.stripe_charge_type === "destination") {
        form.set("reverse_transfer", "true");
        form.set("refund_application_fee", "true");
      }

      let createResponse: Response;
      try {
        createResponse = await stripeRequest("refunds", stripeKey, accountId, form, operation.idempotency_key);
      } catch (networkError) {
        // Keep processing: the idempotency key lets the next attempt safely reconcile an uncertain request.
        console.error("Stripe refund request outcome is unknown", networkError);
        return json({ status: "processing", message: "Stripe did not confirm the response yet. The operation remains pending and can be safely checked again." }, 202);
      }

      const createPayload = await createResponse.json();
      if (!createResponse.ok) {
        const stripeError = createPayload?.error ?? {};
        const message = typeof stripeError.message === "string" ? stripeError.message : "Stripe rejected the refund request.";
        await admin.rpc("support_finalize_refund", {
          p_operation_id: operationId,
          p_provider_refund_id: null,
          p_succeeded: false,
          p_error_code: typeof stripeError.code === "string" ? stripeError.code : "stripe_refund_rejected",
          p_error_message: message,
        });
        return json({ error: message, status: "failed" }, 409);
      }

      refund = createPayload;
      const refundId = typeof refund.id === "string" ? refund.id : null;
      if (refundId) {
        const { error: storeRefundError } = await admin.from("support_refund_operations")
          .update({ provider_refund_id: refundId, status: "processing", updated_at: new Date().toISOString() })
          .eq("id", operationId);
        if (storeRefundError) throw storeRefundError;
      }
    }

    if (!refund || typeof refund.id !== "string") {
      return json({ error: "Stripe returned an invalid refund response." }, 502);
    }
    const refundStatus = typeof refund.status === "string" ? refund.status : "pending";
    if (refundStatus === "succeeded") {
      const { error: finalizeError } = await admin.rpc("support_finalize_refund", {
        p_operation_id: operationId,
        p_provider_refund_id: refund.id,
        p_succeeded: true,
        p_error_code: null,
        p_error_message: null,
      });
      if (finalizeError) throw finalizeError;
      return json({ success: true, status: "succeeded", refundId: refund.id });
    }
    if (refundStatus === "failed" || refundStatus === "canceled") {
      const { error: finalizeError } = await admin.rpc("support_finalize_refund", {
        p_operation_id: operationId,
        p_provider_refund_id: refund.id,
        p_succeeded: false,
        p_error_code: refundStatus,
        p_error_message: typeof refund.failure_reason === "string" ? refund.failure_reason : `Stripe refund ${refundStatus}`,
      });
      if (finalizeError) throw finalizeError;
      return json({ success: false, status: "failed", refundId: refund.id }, 409);
    }

    return json({ success: false, status: "processing", refundId: refund.id }, 202);
  } catch (error) {
    console.error("Support refund operation failed", error);
    return json({ error: "Could not process the support refund operation" }, 500);
  }
});
