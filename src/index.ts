import { createHash, timingSafeEqual } from "node:crypto";

export type WompiStatus = "APPROVED" | "DECLINED" | "VOIDED" | "ERROR" | "PENDING";

export type WompiTransaction = {
  id: string;
  status: WompiStatus;
  reference: string;
  amount_in_cents: number;
  currency: string;
};

export type WompiEvent = {
  event?: string;
  data?: { transaction?: WompiTransaction };
  signature?: { properties?: string[]; checksum?: string };
  timestamp?: number;
};

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

function assertCents(amountInCents: number): void {
  if (!Number.isSafeInteger(amountInCents) || amountInCents <= 0) {
    throw new RangeError("amountInCents must be a positive integer");
  }
}

/** SHA-256 of reference + amount in cents + currency + integrity secret. Server side only. */
export function integritySignature(p: {
  reference: string;
  amountInCents: number;
  integritySecret: string;
  currency?: string;
}): string {
  assertCents(p.amountInCents);
  return sha256(`${p.reference}${p.amountInCents}${p.currency ?? "COP"}${p.integritySecret}`);
}

/** Web Checkout link. It carries no buyer data: names and emails do not belong in a URL. */
export function checkoutUrl(p: {
  publicKey: string;
  integritySecret: string;
  reference: string;
  amountInCents: number;
  redirectUrl: string;
  currency?: string;
}): string {
  const currency = p.currency ?? "COP";
  const query = new URLSearchParams({
    "public-key": p.publicKey,
    currency,
    "amount-in-cents": String(p.amountInCents),
    reference: p.reference,
    "signature:integrity": integritySignature({ ...p, currency }),
    "redirect-url": p.redirectUrl,
  });
  return `https://checkout.wompi.co/p/?${query}`;
}

function readPath(source: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (node, key) =>
        node !== null && typeof node === "object" && Object.hasOwn(node, key)
          ? (node as Record<string, unknown>)[key]
          : undefined,
      source,
    );
}

/**
 * True only when the event was signed with your events secret.
 * Wompi chooses which fields it signs in `signature.properties`, so the list is read
 * from each event. Anything malformed returns false instead of throwing.
 */
export function verifyEvent(event: WompiEvent | null | undefined, eventsSecret: string): boolean {
  if (!eventsSecret) throw new Error("eventsSecret is empty");
  const properties = event?.signature?.properties;
  const checksum = event?.signature?.checksum;
  if (!event?.data || !Array.isArray(properties) || properties.length === 0) return false;
  if (typeof checksum !== "string" || typeof event.timestamp !== "number") return false;
  if (!properties.every((path) => typeof path === "string")) return false;

  const values = properties.map((path) => readPath(event.data, path));
  if (values.some((value) => value === undefined || value === null)) return false;

  const expected = Buffer.from(sha256(`${values.join("")}${event.timestamp}${eventsSecret}`));
  const received = Buffer.from(checksum.toLowerCase());
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export type Order = { reference: string; amountInCents: number; currency?: string };

/**
 * Whether a verified event really pays this order. A valid signature proves who sent the
 * event, not that the amount matches what you were going to charge.
 */
export function paysOrder(event: WompiEvent, order: Order): boolean {
  const t = event.data?.transaction;
  return (
    t !== undefined &&
    t.status === "APPROVED" &&
    t.reference === order.reference &&
    t.amount_in_cents === order.amountInCents &&
    t.currency === (order.currency ?? "COP")
  );
}
