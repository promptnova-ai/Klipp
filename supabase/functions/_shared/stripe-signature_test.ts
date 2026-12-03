import { verifyStripeSignature } from "./stripe-signature.ts";

Deno.test("accepts a valid Stripe signature", async () => {
  const secret = "whsec_dGVzdF9zZWNyZXQ=";
  const body = JSON.stringify({ id: "evt_test", type: "payment_intent.succeeded" });
  const timestamp = 1_800_000_000;
  const keyMaterial = new ArrayBuffer(11);
  new Uint8Array(keyMaterial).set([116, 101, 115, 116, 95, 115, 101, 99, 114, 101, 116]);
  const key = await crypto.subtle.importKey(
    "raw",
    keyMaterial,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${timestamp}.${body}`),
  );
  const signature = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const valid = await verifyStripeSignature(body, `t=${timestamp},v1=${signature}`, secret, timestamp);
  if (!valid) throw new Error("Expected signature to be valid");
});

Deno.test("rejects a stale Stripe signature", async () => {
  const valid = await verifyStripeSignature("{}", "t=1,v1=deadbeef", "whsec_dGVzdF9zZWNyZXQ=", 10_000);
  if (valid) throw new Error("Expected stale signature to be rejected");
});

Deno.test("rejects a modified request body", async () => {
  const secret = "whsec_dGVzdF9zZWNyZXQ=";
  const timestamp = 1_800_000_000;
  const keyMaterial = new ArrayBuffer(11);
  new Uint8Array(keyMaterial).set([116, 101, 115, 116, 95, 115, 101, 99, 114, 101, 116]);
  const key = await crypto.subtle.importKey(
    "raw",
    keyMaterial,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${timestamp}.{"amount":100}`),
  );
  const signature = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const valid = await verifyStripeSignature('{"amount":101}', `t=${timestamp},v1=${signature}`, secret, timestamp);
  if (valid) throw new Error("Expected modified body to be rejected");
});
