# wompi-checkout-kit

Signed checkout links and verified webhooks for [Wompi](https://wompi.com), a payment gateway used in Colombia. TypeScript, no runtime dependencies.

An online store has two easy ways to lose money: letting the browser choose the price, and marking an order as paid because the buyer landed on the "thank you" page. This kit covers both. The server signs the amount, and the order is paid only when a signed event says so.

## Use

Clone the repository and run `npm install && npm run build`. It is not on npm yet.

```ts
import { checkoutUrl, paysOrder, verifyEvent } from "wompi-checkout-kit";

// 1. Send the buyer to pay. The amount comes from your database, never from the browser.
const url = checkoutUrl({
  publicKey: process.env.WOMPI_PUBLIC_KEY!,
  integritySecret: process.env.WOMPI_INTEGRITY_SECRET!,
  reference: order.reference,
  amountInCents: order.amountInCents,
  redirectUrl: "https://example.com/orders/thanks",
});

// 2. Receive the event (any framework that gives you a Request).
export async function POST(request: Request) {
  const event = await request.json().catch(() => null);
  if (!verifyEvent(event, process.env.WOMPI_EVENTS_SECRET!)) {
    return new Response("invalid signature", { status: 401 });
  }
  const order = await findOrder(event.data.transaction.reference);
  if (order && paysOrder(event, order)) await markAsPaid(order); // make this idempotent
  return new Response("ok");
}
```

`findOrder` and `markAsPaid` are yours. Wompi retries an event when it does not get a 200, so `markAsPaid` can run more than once for the same order.

## What it checks

- The signed fields are read from each event, because Wompi can change the list.
- Checksums are compared in constant time.
- A malformed event returns `false`; it does not crash the endpoint.
- `paysOrder` compares reference, amount and currency. A valid signature proves who sent the event, not that it covers the order.

The integrity signature is tested against the worked example in Wompi's [checkout documentation](https://docs.wompi.co/en/docs/colombia/widget-checkout-web/). The event checksum is tested against the formula in the [events documentation](https://docs.wompi.co/en/docs/colombia/eventos/), computed independently in the test: the sample hash on that page did not match its own sample text when I checked it (December 2026).

```bash
npm test
```

## Limits

It does not support the optional `expiration-time` parameter, and it does not call Wompi's API. It is an independent project, not affiliated with Wompi.

## En español

Enlaces de pago firmados y verificación de eventos de Wompi. El servidor firma el monto y el pedido se marca como pagado solo con un evento de firma válida, nunca por la pantalla de regreso.

## License

MIT
