import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

async function stripeGet(path: string, key: string) {
  return await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${key}` },
  });
}

async function stripePost(path: string, key: string, form: URLSearchParams, idempotencyKey: string) {
  return await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": idempotencyKey,
    },
    body: form.toString(),
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405);
  try {
    const accessToken = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) return response({ error: "Authentication required" }, 401);

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!url || !anonKey || !serviceKey) return response({ error: "Server configuration error" }, 500);
    if (!stripeKey) return response({ error: "Stripe refunds are not configured in this environment." }, 503);

    const payload = await req.json().catch(() => null);
    const refundRequestId = payload?.refundRequestId;
    if (typeof refundRequestId !== "string" || !/^[0-9a-f-]{36}$/i.test(refundRequestId)) {
      return response({ error: "A valid refundRequestId is required" }, 400);
    }

    const userClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser(accessToken);
    if (authError || !authData.user) return response({ error: "Invalid session" }, 401);

    const [{ data: owner, error: ownerError }, { data: refundPermission, error: permissionError }] = await Promise.all([
      userClient.rpc("is_super_admin"),
      userClient.rpc("has_admin_permission", { p_permission_code: "payments.refund" }),
    ]);
    if (ownerError || permissionError) return response({ error: "Could not verify refund permissions" }, 403);
    if (owner !== true && refundPermission !== true) return response({ error: "Refund permission required" }, 403);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const finalize = async (args: {
      stripeRefundId: string | null;
      transferReversalId: string | null;
      failureCode: string | null;
      failureMessage: string | null;
      reversalPending: boolean;
      status: string;
    }) => {
      const { error } = await admin.rpc("complete_stripe_refund", {
        p_refund_id: refundRequestId,
        p_stripe_refund_id: args.stripeRefundId,
        p_transfer_reversal_id: args.transferReversalId,
        p_failure_code: args.failureCode,
        p_failure_message: args.failureMessage,
        p_reversal_pending: args.reversalPending,
        p_refund_status: args.status,
      });
      if (error) throw error;
    };

    const { data: existingRefund, error: existingRefundError } = await admin
      .from("stripe_refund_requests")
      .select("id, booking_id, payment_id, amount_minor, status, stripe_refund_id, transfer_reversal_pending, transfer_reversal_amount_minor, created_at, updated_at")
      .eq("id", refundRequestId)
      .maybeSingle();
    if (existingRefundError) throw existingRefundError;
    if (!existingRefund) return response({ error: "Refund request not found" }, 404);

    // Reconcile a succeeded customer refund whose professional transfer reversal is still pending.
    if (existingRefund.status === "succeeded") {
      if (!existingRefund.transfer_reversal_pending) {
        return response({ success: true, status: "succeeded", idempotent: true, stripeRefundId: existingRefund.stripe_refund_id });
      }
      const { data: transfer, error: transferError } = await admin
        .from("stripe_transfers")
        .select("stripe_transfer_id")
        .eq("booking_id", existingRefund.booking_id)
        .maybeSingle();
      if (transferError) throw transferError;
      if (!transfer?.stripe_transfer_id || Number(existingRefund.transfer_reversal_amount_minor) <= 0) {
        return response({ status: "processing", message: "The professional transfer reversal cannot be reconciled automatically yet." }, 202);
      }
      const reversalForm = new URLSearchParams();
      reversalForm.set("amount", String(existingRefund.transfer_reversal_amount_minor));
      reversalForm.set("metadata[klipp_refund_request_id]", refundRequestId);
      try {
        const reversalResponse = await stripePost(
          `transfers/${encodeURIComponent(transfer.stripe_transfer_id)}/reversals`,
          stripeKey,
          reversalForm,
          `klipp-support-transfer-reversal-${refundRequestId}`,
        );
        const reversalPayload = await reversalResponse.json();
        if (reversalResponse.ok && typeof reversalPayload?.id === "string") {
          await finalize({
            stripeRefundId: existingRefund.stripe_refund_id,
            transferReversalId: reversalPayload.id,
            failureCode: null,
            failureMessage: null,
            reversalPending: false,
            status: "succeeded",
          });
          return response({ success: true, status: "succeeded", stripeRefundId: existingRefund.stripe_refund_id, transferReversalId: reversalPayload.id });
        }
        const stripeError = reversalPayload?.error ?? {};
        await finalize({
          stripeRefundId: existingRefund.stripe_refund_id,
          transferReversalId: null,
          failureCode: typeof stripeError.code === "string" ? stripeError.code : "transfer_reversal_pending",
          failureMessage: typeof stripeError.message === "string" ? stripeError.message : "The professional transfer reversal still needs reconciliation.",
          reversalPending: true,
          status: "succeeded",
        });
        return response({ status: "processing", transferReversalPending: true }, 202);
      } catch {
        await finalize({
          stripeRefundId: existingRefund.stripe_refund_id,
          transferReversalId: null,
          failureCode: "transfer_reversal_network_error",
          failureMessage: "The professional transfer reversal response is unknown; retry this same refund request to reconcile it.",
          reversalPending: true,
          status: "succeeded",
        });
        return response({ status: "processing", transferReversalPending: true }, 202);
      }
    }

    if (["failed", "rejected"].includes(existingRefund.status)) {
      return response({ error: "This refund request is closed. Review the Stripe response before creating a new request.", status: existingRefund.status }, 409);
    }

    if (existingRefund.status === "processing" && existingRefund.stripe_refund_id) {
      // Once Stripe has returned an ID, reconcile that exact refund; never POST a new one.
      const existingStripeResponse = await stripeGet(
        `refunds/${encodeURIComponent(existingRefund.stripe_refund_id)}`,
        stripeKey,
      );
      const stripePayload = await existingStripeResponse.json();
      if (!existingStripeResponse.ok) {
        console.error("Could not retrieve existing Stripe refund", existingStripeResponse.status);
        return response({ status: "processing", message: "The existing Stripe refund could not be checked. No new refund was created." }, 202);
      }
      const stripeStatus = typeof stripePayload?.status === "string" ? stripePayload.status : "pending";
      if (stripeStatus === "pending" || stripeStatus === "requires_action") {
        return response({ status: "processing", stripeRefundId: existingRefund.stripe_refund_id }, 202);
      }
      if (stripeStatus === "succeeded") {
        const needsTransferReversal = Number(existingRefund.transfer_reversal_amount_minor) > 0;
        await finalize({
          stripeRefundId: existingRefund.stripe_refund_id,
          transferReversalId: null,
          failureCode: null,
          failureMessage: needsTransferReversal ? "Customer refund succeeded; professional transfer reversal is pending reconciliation." : null,
          reversalPending: needsTransferReversal,
          status: "succeeded",
        });
        return response({
          success: !needsTransferReversal,
          status: needsTransferReversal ? "processing" : "succeeded",
          stripeRefundId: existingRefund.stripe_refund_id,
          transferReversalPending: needsTransferReversal,
        }, needsTransferReversal ? 202 : 200);
      }
      await finalize({
        stripeRefundId: existingRefund.stripe_refund_id,
        transferReversalId: null,
        failureCode: typeof stripePayload?.failure_reason === "string" ? stripePayload.failure_reason : stripeStatus,
        failureMessage: `Stripe refund status: ${stripeStatus}`,
        reversalPending: false,
        status: "failed",
      });
      return response({ error: `Stripe refund status: ${stripeStatus}`, status: "failed" }, 409);
    }

    if (existingRefund.status === "processing" && !existingRefund.stripe_refund_id) {
      const updatedAt = Date.parse(existingRefund.updated_at ?? existingRefund.created_at);
      if (Number.isFinite(updatedAt) && Date.now() - updatedAt >= 22 * 60 * 60 * 1000) {
        return response({
          status: "processing",
          message: "Stripe's idempotency retention window may have expired. Manual reconciliation is required; no new refund was submitted.",
        }, 409);
      }
    }

    // Locks the request/payment and computes any proportional transfer reversal.
    const { data: rows, error: prepareError } = await userClient.rpc("prepare_stripe_refund", {
      p_refund_request_id: refundRequestId,
    });
    if (prepareError) {
      console.error("Could not prepare refund", prepareError.message);
      return response({ error: "The refund is not ready. Check permissions, payment status and previous refunds." }, 409);
    }
    const prepared = Array.isArray(rows) ? rows[0] : rows;
    if (!prepared?.refund_id || !prepared.payment_intent_id || String(prepared.currency_code).toLowerCase() !== "dop") {
      return response({ error: "Refund preparation returned incomplete or unsupported payment details." }, 409);
    }
    const amountMinor = Number(prepared.amount_minor);
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) return response({ error: "Invalid refund amount." }, 409);

    const form = new URLSearchParams();
    form.set("payment_intent", prepared.payment_intent_id);
    form.set("amount", String(amountMinor));
    form.set("reason", "requested_by_customer");
    form.set("metadata[klipp_refund_request_id]", prepared.refund_id);
    form.set("metadata[klipp_booking_id]", prepared.booking_id);

    let refund: Record<string, unknown>;
    try {
      const result = await stripePost("refunds", stripeKey, form, `klipp-support-refund-${prepared.refund_id}`);
      const json = await result.json();
      if (!result.ok) {
        const err = json?.error ?? {};
        const message = typeof err.message === "string" ? err.message : "Stripe rejected the refund.";
        await finalize({
          stripeRefundId: typeof json?.id === "string" ? json.id : null,
          transferReversalId: null,
          failureCode: typeof err.code === "string" ? err.code : "stripe_refund_failed",
          failureMessage: message,
          reversalPending: false,
          status: "failed",
        });
        return response({ error: message, status: "failed" }, 409);
      }
      refund = json as Record<string, unknown>;
    } catch (error) {
      // Retry the same refund request with the same Stripe idempotency key if the network outcome was unknown.
      console.error("Stripe refund result is unknown", error instanceof Error ? error.name : "unknown");
      return response({ status: "processing", message: "Stripe has not confirmed the response yet. Retry this same request to reconcile it safely." }, 202);
    }

    const refundId = typeof refund.id === "string" ? refund.id : null;
    const refundStatus = typeof refund.status === "string" ? refund.status : "pending";
    if (!refundId) return response({ status: "processing", message: "Stripe returned no refund identifier; reconciliation is required." }, 202);

    if (refundStatus === "pending" || refundStatus === "requires_action") {
      await finalize({
        stripeRefundId: refundId,
        transferReversalId: null,
        failureCode: null,
        failureMessage: null,
        reversalPending: false,
        status: refundStatus,
      });
      return response({ status: "processing", stripeRefundId: refundId }, 202);
    }
    if (refundStatus !== "succeeded") {
      await finalize({
        stripeRefundId: refundId,
        transferReversalId: null,
        failureCode: typeof refund.failure_reason === "string" ? refund.failure_reason : refundStatus,
        failureMessage: `Stripe refund status: ${refundStatus}`,
        reversalPending: false,
        status: refundStatus,
      });
      return response({ error: `Stripe refund status: ${refundStatus}`, status: "failed" }, 409);
    }

    let reversalId: string | null = null;
    let reversalPending = false;
    let reversalFailure: { code: string; message: string } | null = null;
    const reversalAmount = Number(prepared.transfer_reversal_amount_minor ?? 0);

    if (prepared.transfer_id && reversalAmount > 0) {
      const reversalForm = new URLSearchParams();
      reversalForm.set("amount", String(reversalAmount));
      reversalForm.set("metadata[klipp_refund_request_id]", prepared.refund_id);
      try {
        const result = await stripePost(
          `transfers/${encodeURIComponent(prepared.transfer_id)}/reversals`,
          stripeKey,
          reversalForm,
          `klipp-support-transfer-reversal-${prepared.refund_id}`,
        );
        const json = await result.json();
        if (result.ok && typeof json?.id === "string") {
          reversalId = json.id;
        } else {
          const err = json?.error ?? {};
          reversalFailure = {
            code: typeof err.code === "string" ? err.code : "transfer_reversal_pending",
            message: typeof err.message === "string" ? err.message : "Customer refund succeeded; professional transfer reversal requires reconciliation.",
          };
          reversalPending = true;
        }
      } catch {
        reversalPending = true;
        reversalFailure = {
          code: "transfer_reversal_network_error",
          message: "Customer refund succeeded; transfer reversal response is unknown and requires reconciliation.",
        };
      }
    }

    // Finalizer updates payment, refund request and marketplace ledger atomically.
    await finalize({
      stripeRefundId: refundId,
      transferReversalId: reversalId,
      failureCode: reversalFailure?.code ?? null,
      failureMessage: reversalFailure?.message ?? null,
      reversalPending,
      status: "succeeded",
    });

    return response({
      success: true,
      status: reversalPending ? "processing" : "succeeded",
      stripeRefundId: refundId,
      transferReversalPending: reversalPending,
      message: reversalPending
        ? "Customer refund succeeded. The professional transfer reversal remains pending reconciliation."
        : "Customer refund and professional transfer reversal completed.",
    });
  } catch (error) {
    console.error("Support refund failed", error instanceof Error ? error.message : "unknown");
    return response({ error: "Could not process the Stripe refund. Check its status before trying again." }, 500);
  }
});
