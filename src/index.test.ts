import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import {
  BILLING_METADATA_KEYS,
  createBillingMetadata,
  createCheckoutSession,
  createCustomerPortalSession,
  getCheckoutReferences,
  getSubscriptionReferences,
  verifyWebhookEvent,
} from "./index.js";

function createStripeStub() {
  return {
    checkout: { sessions: { create: vi.fn() } },
    billingPortal: { sessions: { create: vi.fn() } },
    webhooks: { constructEvent: vi.fn() },
  } as unknown as Stripe;
}

describe("stripe-kit", () => {
  it("cria metadados padronizados e não permite sobrescrever os campos de propriedade", () => {
    const metadata = createBillingMetadata({
      appId: "trader-vencedor",
      actor: { id: "42" },
      metadata: { feature: "annual-license", app_id: "wrong-app", ignored: null },
    });

    expect(metadata).toEqual({
      feature: "annual-license",
      app_id: "trader-vencedor",
      user_id: "42",
      billing_subject_id: "42",
      contract_version: "1",
    });
  });

  it("cria um Checkout de assinatura com metadados propagados e chave de idempotência", async () => {
    const stripe = createStripeStub();
    const create = stripe.checkout.sessions.create as ReturnType<typeof vi.fn>;
    create.mockResolvedValue({ id: "cs_123", url: "https://checkout.stripe.test/cs_123" });

    const session = await createCheckoutSession({
      stripe,
      actor: { id: "42", email: "aluno@example.com", name: "Aluno" },
      appId: "trader-vencedor",
      plan: { priceId: "price_annual", mode: "subscription" },
      successUrl: "https://app.example.com/sucesso",
      cancelUrl: "https://app.example.com/assinatura",
      metadata: { entitlement: "annual" },
      idempotencyKey: "checkout:42:annual:2026-08-27",
    });

    expect(session.url).toContain("checkout.stripe.test");
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "subscription",
        client_reference_id: "42",
        customer_email: "aluno@example.com",
        allow_promotion_codes: true,
        metadata: expect.objectContaining({
          entitlement: "annual",
          [BILLING_METADATA_KEYS.appId]: "trader-vencedor",
          [BILLING_METADATA_KEYS.userId]: "42",
        }),
        subscription_data: expect.objectContaining({
          metadata: expect.objectContaining({ [BILLING_METADATA_KEYS.appId]: "trader-vencedor" }),
        }),
      }),
      { idempotencyKey: "checkout:42:annual:2026-08-27" },
    );
  });

  it("não cria dados de assinatura em um Checkout de pagamento único", async () => {
    const stripe = createStripeStub();
    const create = stripe.checkout.sessions.create as ReturnType<typeof vi.fn>;
    create.mockResolvedValue({ id: "cs_456", url: "https://checkout.stripe.test/cs_456" });

    await createCheckoutSession({
      stripe,
      actor: { id: "84" },
      appId: "toolbox",
      plan: { priceId: "price_once", mode: "payment", quantity: 2 },
      successUrl: "https://app.example.com/ok",
      cancelUrl: "https://app.example.com/cancelar",
    });

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ mode: "payment", subscription_data: undefined, line_items: [{ price: "price_once", quantity: 2 }] }), undefined);
  });

  it("cria uma sessão do Customer Portal com retorno e configuração opcional", async () => {
    const stripe = createStripeStub();
    const create = stripe.billingPortal.sessions.create as ReturnType<typeof vi.fn>;
    create.mockResolvedValue({ url: "https://billing.stripe.test/session" });

    await createCustomerPortalSession({ stripe, customerId: "cus_123", returnUrl: "https://app.example.com/assinatura", configurationId: "bpc_123" });

    expect(create).toHaveBeenCalledWith({ customer: "cus_123", return_url: "https://app.example.com/assinatura", configuration: "bpc_123" });
  });

  it("verifica webhooks com corpo bruto e encaminha a tolerância quando configurada", () => {
    const stripe = createStripeStub();
    const constructEvent = stripe.webhooks.constructEvent as ReturnType<typeof vi.fn>;
    const event = { id: "evt_123", type: "checkout.session.completed" };
    constructEvent.mockReturnValue(event);

    expect(verifyWebhookEvent({ stripe, rawBody: Buffer.from("{}"), signature: "t=1,v1=sig", webhookSecret: "whsec_123", tolerance: 300 })).toBe(event);
    expect(constructEvent).toHaveBeenCalledWith(Buffer.from("{}"), "t=1,v1=sig", "whsec_123", 300);
  });

  it("extrai apenas IDs e metadados dos recursos Stripe", () => {
    const checkout = getCheckoutReferences({
      id: "cs_123",
      client_reference_id: "42",
      customer: { id: "cus_123" },
      subscription: "sub_123",
      payment_intent: { id: "pi_123" },
      metadata: { user_id: "42" },
    } as unknown as Stripe.Checkout.Session);
    const subscription = getSubscriptionReferences({
      id: "sub_123",
      customer: "cus_123",
      status: "active",
      metadata: { user_id: "42" },
    } as unknown as Stripe.Subscription);

    expect(checkout).toMatchObject({ checkoutSessionId: "cs_123", customerId: "cus_123", subscriptionId: "sub_123", paymentIntentId: "pi_123" });
    expect(subscription).toEqual({ customerId: "cus_123", subscriptionId: "sub_123", status: "active", metadata: { user_id: "42" } });
  });
});
