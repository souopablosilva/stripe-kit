# @souopablosilva/stripe-kit

`@souopablosilva/stripe-kit` é uma biblioteca **somente de servidor** com primitivas reutilizáveis de Stripe Billing para os SaaS de Pablo Silva. Ela centraliza o contrato de Checkout, Customer Portal, verificação de assinatura de webhook, IDs de recursos e a convenção de metadados. A aplicação consumidora mantém seu catálogo, seu banco de dados, suas regras de entitlement e suas políticas de negócio.

## Princípios

A Checkout Session deve ser criada no servidor e o cliente deve apenas navegar até a URL devolvida pela Stripe. O pacote também propaga um envelope de metadados para a Checkout Session e, em assinaturas, para a Subscription. A Stripe informa que metadados não são copiados automaticamente entre objetos relacionados salvo fluxos específicos; `subscription_data.metadata` é o caminho indicado para incluir esses dados na Subscription criada pelo Checkout.[1]

| Responsabilidade deste pacote | Responsabilidade do SaaS |
|---|---|
| Criar cliente da SDK Stripe | Guardar as chaves no ambiente de execução |
| Montar Checkout e Customer Portal | Escolher `priceId`, UX e rotas de retorno |
| Verificar corpo bruto e assinatura do webhook | Registrar o endpoint e processar regras de acesso |
| Padronizar `app_id`, `user_id`, `billing_subject_id` e `contract_version` | Persistir IDs e tornar os efeitos de negócio idempotentes |

> Nunca coloque chaves Stripe, segredos `whsec_`, dados de cartão ou dados pessoais sensíveis em `metadata`. A Stripe ressalta que dados confidenciais não devem ser armazenados nesse campo.[1]

## Instalação

O pacote é privado e publicado no GitHub Packages. Configure a autenticação em um arquivo de usuário **não versionado** (`~/.npmrc`) ou em configuração global do pnpm:

```ini
@souopablosilva:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Não coloque a linha de token em uma `.npmrc` commitada. Para projetos hospedados que não oferecem uma configuração global antes da instalação, gere um arquivo de autenticação temporário durante o build, configure-o como `NPM_CONFIG_USERCONFIG` apenas para o comando `pnpm install` e remova-o em seguida. Consulte [`AGENTS.md`](AGENTS.md) para o procedimento operacional completo.

Em seguida, instale uma versão explícita:

```bash
pnpm add @souopablosilva/stripe-kit@0.1.1
```

Em ambientes locais e de implantação, injete `NODE_AUTH_TOKEN` com um token que possua `read:packages`. A documentação do GitHub determina autenticação para instalar pacotes privados e permite usar `GITHUB_TOKEN` em workflows que tenham permissão de leitura sobre o pacote.[2]

## Uso no servidor

```ts
import {
  createCheckoutSession,
  createCustomerPortalSession,
  createStripeClient,
  verifyWebhookEvent,
} from "@souopablosilva/stripe-kit";

const stripe = createStripeClient(process.env.STRIPE_SECRET_KEY!);

const checkout = await createCheckoutSession({
  stripe,
  actor: { id: String(ctx.user.id), email: ctx.user.email, name: ctx.user.name },
  appId: "trader-vencedor",
  plan: { priceId: process.env.STRIPE_ANNUAL_PRICE_ID!, mode: "subscription" },
  successUrl: `${origin}/sucesso?session_id={CHECKOUT_SESSION_ID}`,
  cancelUrl: `${origin}/?checkout=cancelado`,
  metadata: { entitlement: "annual" },
  idempotencyKey: `checkout:${ctx.user.id}:annual`,
});
```

O endpoint de webhook continua pertencendo ao SaaS e deve receber o corpo cru antes de parsers JSON. A Stripe exige o payload não modificado, o cabeçalho `Stripe-Signature` e o segredo do endpoint para verificar o evento.[3]

```ts
app.post("/api/stripe/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  const event = verifyWebhookEvent({
    stripe,
    rawBody: req.body,
    signature: String(req.headers["stripe-signature"]),
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET!,
  });

  // Registre event.id atomicamente no banco antes de alterar acessos.
  // Depois aplique a regra própria deste SaaS.
  res.json({ received: true });
});
```

## Publicação

O repositório executa verificação de tipos, testes, build e inspeção do pacote em todo pull request e push para `master`. Para publicar, atualize a versão, envie uma tag correspondente e crie uma Release no GitHub. O workflow de publicação executa as mesmas validações e publica em GitHub Packages usando `GITHUB_TOKEN` com `packages: write`, padrão recomendado pelo GitHub para publicar um pacote associado ao próprio repositório.[2]

```bash
pnpm version minor
git push --follow-tags
gh release create v0.2.0 --generate-notes
```

## Compatibilidade

A biblioteca requer Node.js 20 ou superior e exporta ESM. Ela inclui a SDK `stripe` como dependência direta para manter a mesma versão de tipos e comportamento entre o kit e os seus consumidores.

## Referências

[1] [Stripe — Metadata](https://docs.stripe.com/metadata)

[2] [GitHub Docs — Working with the npm registry](https://docs.github.com/packages/working-with-a-github-packages-registry/working-with-the-npm-registry)

[3] [Stripe — Receive Stripe events in your webhook endpoint](https://docs.stripe.com/webhooks)
