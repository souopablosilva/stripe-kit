import Stripe from "stripe";

/** A stable namespace for all resources created by a SaaS using this package. */
export const BILLING_METADATA_KEYS = {
  appId: "app_id",
  userId: "user_id",
  billingSubjectId: "billing_subject_id",
  contractVersion: "contract_version",
} as const;

export const DEFAULT_CONTRACT_VERSION = "1";

export type BillingActor = {
  /** Stable internal identifier of the authenticated subject in the SaaS. */
  id: string;
  /** Used only to prefill Stripe Checkout; it is not stored in metadata. */
  email?: string | null;
  /** Used only to prefill Stripe Checkout; it is not stored in metadata. */
  name?: string | null;
};

export type CheckoutPlan = {
  priceId: string;
  mode: "payment" | "subscription";
  quantity?: number;
};

export type CreateCheckoutSessionInput = {
  stripe: Stripe;
  actor: BillingActor;
  /** Identifies the product that owns the resulting payment/subscription. */
  appId: string;
  /** Allows an app to map a customer-facing user to another billing entity. */
  billingSubjectId?: string;
  contractVersion?: string;
  plan: CheckoutPlan;
  successUrl: string;
  cancelUrl: string;
  /** Additional non-sensitive metadata required by the calling application. */
  metadata?: Record<string, string | undefined | null>;
  allowPromotionCodes?: boolean;
  /** Use one unique key per business operation to avoid duplicate creates after retries. */
  idempotencyKey?: string;
};

export type CreateCustomerPortalSessionInput = {
  stripe: Stripe;
  customerId: string;
  returnUrl: string;
  configurationId?: string;
};

export type VerifyWebhookEventInput = {
  stripe: Stripe;
  rawBody: Buffer | string;
  signature: string;
  webhookSecret: string;
  tolerance?: number;
};

export type CheckoutReferences = {
  checkoutSessionId: string;
  clientReferenceId: string | null;
  customerId: string | null;
  subscriptionId: string | null;
  paymentIntentId: string | null;
  metadata: Stripe.Metadata;
};

/** A Checkout Session whose URL was verified before it was returned to the caller. */
export type HostedCheckoutSession = Stripe.Checkout.Session & { url: string };

export type SubscriptionReferences = {
  customerId: string;
  subscriptionId: string;
  status: Stripe.Subscription.Status;
  metadata: Stripe.Metadata;
};

function requireText(value: string | null | undefined, label: string): string {
  const normalized = value?.trim();
  if (!normalized) throw new Error(`${label} é obrigatório.`);
  return normalized;
}

function cleanMetadata(metadata: Record<string, string | undefined | null> | undefined): Stripe.MetadataParam {
  if (!metadata) return {};

  const normalized: Stripe.MetadataParam = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (typeof value === "string" && value.trim().length > 0) {
      normalized[requireText(key, "A chave de metadata")] = value.trim();
    }
  }
  return normalized;
}

function resourceId(resource: string | { id: string } | null | undefined): string | null {
  if (!resource) return null;
  return typeof resource === "string" ? resource : resource.id;
}

/** Creates the official Stripe SDK client for server-side use only. */
export function createStripeClient(secretKey: string): Stripe {
  return new Stripe(requireText(secretKey, "A chave secreta da Stripe"));
}

/**
 * Builds the canonical metadata envelope shared by every SaaS. Standard keys
 * are assigned last, so callers cannot accidentally overwrite ownership data.
 */
export function createBillingMetadata(input: {
  appId: string;
  actor: BillingActor;
  billingSubjectId?: string;
  contractVersion?: string;
  metadata?: Record<string, string | undefined | null>;
}): Stripe.MetadataParam {
  const actorId = requireText(input.actor.id, "O identificador do ator de cobrança");
  return {
    ...cleanMetadata(input.metadata),
    [BILLING_METADATA_KEYS.appId]: requireText(input.appId, "O identificador da aplicação"),
    [BILLING_METADATA_KEYS.userId]: actorId,
    [BILLING_METADATA_KEYS.billingSubjectId]: requireText(input.billingSubjectId ?? actorId, "O identificador do sujeito de cobrança"),
    [BILLING_METADATA_KEYS.contractVersion]: requireText(input.contractVersion ?? DEFAULT_CONTRACT_VERSION, "A versão do contrato de cobrança"),
  };
}

/** Creates a hosted Stripe Checkout session with the shared ownership metadata. */
export async function createCheckoutSession(input: CreateCheckoutSessionInput): Promise<HostedCheckoutSession> {
  const quantity = input.plan.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1) throw new Error("A quantidade do plano deve ser um inteiro positivo.");

  const metadata = createBillingMetadata({
    appId: input.appId,
    actor: input.actor,
    billingSubjectId: input.billingSubjectId,
    contractVersion: input.contractVersion,
    metadata: input.metadata,
  });

  const session = await input.stripe.checkout.sessions.create(
    {
      mode: input.plan.mode,
      line_items: [{ price: requireText(input.plan.priceId, "O priceId"), quantity }],
      client_reference_id: requireText(input.actor.id, "O identificador do ator de cobrança"),
      customer_email: input.actor.email?.trim() || undefined,
      metadata,
      subscription_data: input.plan.mode === "subscription" ? { metadata } : undefined,
      allow_promotion_codes: input.allowPromotionCodes ?? true,
      success_url: requireText(input.successUrl, "A URL de sucesso"),
      cancel_url: requireText(input.cancelUrl, "A URL de cancelamento"),
    },
    input.idempotencyKey ? { idempotencyKey: requireText(input.idempotencyKey, "A chave de idempotência") } : undefined,
  );

  if (!session.url) throw new Error("A Stripe não retornou uma URL de Checkout.");
  return session as HostedCheckoutSession;
}

/** Creates a short-lived customer portal URL after the SaaS has authenticated the customer. */
export async function createCustomerPortalSession(input: CreateCustomerPortalSessionInput): Promise<Stripe.BillingPortal.Session> {
  return input.stripe.billingPortal.sessions.create({
    customer: requireText(input.customerId, "O Stripe Customer ID"),
    return_url: requireText(input.returnUrl, "A URL de retorno"),
    ...(input.configurationId ? { configuration: requireText(input.configurationId, "O identificador da configuração do portal") } : {}),
  });
}

/** Verifies Stripe's signature against the untouched request body. */
export function verifyWebhookEvent(input: VerifyWebhookEventInput): Stripe.Event {
  const signature = requireText(input.signature, "O cabeçalho Stripe-Signature");
  const secret = requireText(input.webhookSecret, "O segredo do webhook");

  return input.tolerance === undefined
    ? input.stripe.webhooks.constructEvent(input.rawBody, signature, secret)
    : input.stripe.webhooks.constructEvent(input.rawBody, signature, secret, input.tolerance);
}

/** Pulls only resource identifiers and metadata from a completed Checkout Session. */
export function getCheckoutReferences(session: Stripe.Checkout.Session): CheckoutReferences {
  return {
    checkoutSessionId: session.id,
    clientReferenceId: session.client_reference_id,
    customerId: resourceId(session.customer),
    subscriptionId: resourceId(session.subscription),
    paymentIntentId: resourceId(session.payment_intent),
    metadata: session.metadata ?? {},
  };
}

/** Pulls only the identifiers and source-of-truth subscription state needed by a local adapter. */
export function getSubscriptionReferences(subscription: Stripe.Subscription): SubscriptionReferences {
  return {
    customerId: resourceId(subscription.customer) ?? "",
    subscriptionId: subscription.id,
    status: subscription.status,
    metadata: subscription.metadata ?? {},
  };
}
