import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { checkoutUrl, integritySignature, paysOrder, verifyEvent } from "../dist/index.js";

// Sample secrets published in Wompi's own documentation. They are not real credentials.
const INTEGRITY = "prod_integrity_Z5mMke9x0k8gpErbDqwrJXMqsI6SFli6";
const EVENTS = "prod_events_OcHnIzeBl5socpwByQ4hA52Em3USQ93Z";

const event = () => ({
  event: "transaction.updated",
  data: {
    transaction: {
      id: "1234-1610641025-49201",
      status: "APPROVED",
      reference: "order-1",
      amount_in_cents: 4490000,
      currency: "COP",
    },
  },
  signature: {
    properties: ["transaction.id", "transaction.status", "transaction.amount_in_cents"],
    checksum: "5A18EC5E8FDB7DF463E9F94774CBA8F583BA21BD04A09CEFF2EA68A4BC0AEFBE",
  },
  timestamp: 1530291411,
});

test("integrity signature matches the documented example", () => {
  assert.equal(
    integritySignature({ reference: "sk8-438k4-xmxm392-sn2m", amountInCents: 2490000, integritySecret: INTEGRITY }),
    "37c8407747e595535433ef8f6a811d853cd943046624a0ec04662b17bbf33bf5",
  );
});

test("event checksum follows the documented formula", () => {
  const e = event();
  const text = `1234-1610641025-49201APPROVED44900001530291411${EVENTS}`;
  assert.equal(createHash("sha256").update(text).digest("hex"), e.signature.checksum.toLowerCase());
  assert.equal(verifyEvent(e, EVENTS), true);
});

test("an altered amount, status or timestamp is rejected", () => {
  const a = event(); a.data.transaction.amount_in_cents = 100;
  const b = event(); b.data.transaction.status = "DECLINED";
  const c = event(); c.timestamp += 1;
  for (const e of [a, b, c]) assert.equal(verifyEvent(e, EVENTS), false);
});

test("a wrong secret is rejected and an empty one throws", () => {
  assert.equal(verifyEvent(event(), "another-secret"), false);
  assert.throws(() => verifyEvent(event(), ""));
});

test("malformed events return false", () => {
  const noFields = event(); noFields.signature.properties = [];
  const unknownField = event(); unknownField.signature.properties = ["transaction.nope"];
  const inherited = event(); inherited.signature.properties = ["transaction.constructor.name"];
  const notText = event(); notText.signature.properties = [1];
  for (const e of [null, undefined, {}, noFields, unknownField, inherited, notText]) {
    assert.equal(verifyEvent(e, EVENTS), false);
  }
});

test("an approved event only pays the order it matches", () => {
  const order = { reference: "order-1", amountInCents: 4490000 };
  assert.equal(paysOrder(event(), order), true);
  assert.equal(paysOrder(event(), { ...order, amountInCents: 4490001 }), false);
  assert.equal(paysOrder(event(), { ...order, reference: "order-2" }), false);
  const declined = event(); declined.data.transaction.status = "DECLINED";
  assert.equal(paysOrder(declined, order), false);
});

test("the checkout link is signed and rejects invalid amounts", () => {
  const p = { publicKey: "pub_test_x", integritySecret: "s", reference: "a 1", amountInCents: 5000, redirectUrl: "https://example.com/thanks?x=1" };
  const url = new URL(checkoutUrl(p));
  assert.equal(url.origin, "https://checkout.wompi.co");
  assert.equal(url.searchParams.get("reference"), "a 1");
  assert.equal(url.searchParams.get("redirect-url"), p.redirectUrl);
  assert.equal(url.searchParams.get("signature:integrity"), integritySignature(p));
  assert.equal(url.href.includes("integritySecret"), false);
  for (const amountInCents of [0, -1, 10.5, NaN]) assert.throws(() => checkoutUrl({ ...p, amountInCents }), RangeError);
});
