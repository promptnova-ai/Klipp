# Klipp Support Hub — QA and release checklist

This checklist covers the in-app support assistant, human support inbox and Stripe refund reconciliation.

## QA Edge Function secrets

Configure secrets only in the QA Sandbox project first. Never commit secret values to Git.

Required for the AI assistant:
- `OPENAI_API_KEY`: a restricted OpenAI API key with access to the Responses API.
- `OPENAI_SUPPORT_MODEL`: model identifier approved for the support workload (for example, `gpt-4.1-mini`).

Required for Stripe refund processing:
- `STRIPE_SECRET_KEY`: use a Stripe test-mode secret key in QA. Do not use a live key for QA.

Set them with the Supabase CLI (run locally in a trusted terminal; replace placeholders, never paste secrets into GitHub):
```bash
supabase secrets set --project-ref laneosajzwskktschhex \
  OPENAI_API_KEY="<QA_OPENAI_API_KEY>" \
  OPENAI_SUPPORT_MODEL="gpt-4.1-mini" \
  STRIPE_SECRET_KEY="<STRIPE_TEST_SECRET_KEY>"
```

The Supabase Edge runtime provides the project URL and Supabase keys. The functions validate the caller's bearer token and permissions before privileged operations.

## Manual support acceptance tests

Use dedicated QA client, professional and admin accounts with no real customer data.

1. Client opens Help and sends a general question.
2. Confirm a response from the assistant is stored in `support_messages` and visible in real time.
3. Ask a follow-up that relies on conversation history.
4. Ask a question with no matching knowledge-base article; the assistant must not invent policy and must hand off to a human.
5. Ask for a refund, report a payment dispute, or select a safety issue; confirm the case is escalated and no financial action is taken by the AI.
6. Request a human agent; confirm the ticket enters `in_review`.
7. Admin opens the inbox, assigns the ticket, sends a public reply and adds an internal note.
8. Confirm the requester sees public replies but never internal notes.
9. Resolve the ticket with a resolution note and confirm it is visible under the resolved filter.

## AI reply-draft acceptance tests (QA only)

1. Sign in with an admin account that has `support.manage`; confirm the **Sugerir respuesta con IA** action is available on an unresolved ticket.
2. Call `support-admin-draft` as a client, professional, unauthenticated caller, and admin without `support.manage`; expect 401/403 and no draft.
3. Generate a draft when the latest public message is from the requester and a published knowledge article matches; confirm the function returns the draft and source article titles without inserting a message.
4. Confirm internal notes are excluded from model context and PII patterns are redacted before the OpenAI request.
5. Confirm payment and safety categories, plus sensitive payment/fraud/safety keywords in any other category, are blocked from AI drafting and remain human-handled.
6. Confirm no matching published article returns a controlled 422 response instead of a speculative answer.
7. Edit the suggested text, then send it manually. Verify the resulting `support_messages` row has the authenticated agent's `sender_id`, `sender_type = 'admin'`, and timestamp. This message record is the attribution trail for who approved and sent the final wording.
8. Confirm generating, discarding or inserting a draft does not change ticket status, assign the ticket, resolve it, or send a message.

The draft function requires the existing `OPENAI_API_KEY` and `OPENAI_SUPPORT_MODEL` secrets. It uses the caller-scoped Supabase client and checks `support.manage`; it does not use a service-role key or write to support tables.
 
## Stripe refund acceptance tests (test mode only)

1. Use a QA booking with a successful Stripe payment and a connected transfer.
2. Create a partial refund from the support panel; confirm the amount does not exceed the remaining refundable balance.
3. Confirm Stripe creates one customer refund and the refund request records its Stripe ID.
4. Confirm the professional transfer reversal is recorded when supported.
5. Simulate or use a test case where the customer refund succeeds but the transfer reversal is pending.
6. Use **Reintentar reversión al profesional**. Confirm the same refund request is reconciled with the same idempotency key and no second customer refund is created.
7. Test a failed Stripe refund and verify it remains visibly failed; do not mark it as successful manually.
8. Verify audit records and refund totals after each scenario.

## Support operations triage checks

1. Load the admin inbox with a known test set and confirm metrics are labelled as scoped to the current filter and loaded results.
2. Confirm priority suggestions only open a ticket; they must not change its status, priority, assignment or send a message.
3. Create two unresolved tickets for the same QA requester and category, linked to the same booking; confirm they appear as a **possible duplicate** pair.
4. Confirm possible-duplicate matching is advisory only: no automatic merge, closure, message deletion or status change is allowed.
5. Create unrelated tickets for different requesters or categories and confirm they are not suggested as duplicates solely because their subjects look similar.
6. Confirm payment and safety cases remain visible for human review and are never auto-resolved by the assistant.

SLA thresholds are not hard-coded in this release. Configure approved first-response and escalation targets only after the business defines the service levels and the source timestamps needed to measure them reliably.

## Production release gates

- Complete the QA acceptance tests above with provider test credentials.
- Confirm the deployed Edge Function versions match the reviewed Git commit.
- Verify OpenAI model access, rate limits, privacy/data retention settings and budget limits.
- Verify Stripe Connect transfer reversals and webhook reconciliation in test mode.
- Review RLS and admin permissions; finance refund permission must remain separate from general support access.
- Obtain approval for production provider credentials and policies.
- Configure production secrets independently; use a live Stripe key only after the release is approved.
- Apply reviewed database migrations and deploy Edge Functions to production in a controlled release.
- Run smoke tests with internal accounts before opening support to customers.

**Do not enable live refunds or deploy the QA Stripe key to production.** A passing SQL transaction test does not replace a real provider test transaction.
