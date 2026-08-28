# Guia operacional para agentes — stripe-kit

## Missão do repositório

`@souopablosilva/stripe-kit` é uma biblioteca **somente de servidor** que concentra primitivas reutilizáveis da Stripe para os SaaS de Pablo Silva. O pacote deve reduzir repetição em Checkout, Customer Portal, verificação de assinatura de webhook e metadados de cobrança, sem passar a controlar banco de dados, catálogo, interface ou regras de acesso de nenhum SaaS.

O pacote é publicado de forma privada no GitHub Packages pelo repositório [`souopablosilva/stripe-kit`](https://github.com/souopablosilva/stripe-kit). Consumidores devem instalar uma **versão explícita**, como `@souopablosilva/stripe-kit@0.1.1`.

## Limites arquiteturais

| Deve ficar neste pacote | Deve permanecer em cada SaaS consumidor |
|---|---|
| Cliente da SDK Stripe, metadados padronizados e tipos de cobrança | Chaves Stripe, configuração de ambiente e IDs de preço |
| Fábricas de Checkout e Customer Portal | Produtos, textos, URLs de UX, cupons e política comercial |
| Verificação de assinatura de webhook | Rota Express/tRPC, registro do endpoint e segredo `whsec_` |
| Extração normalizada de IDs da Session/Subscription | Banco, entitlements, licenças, créditos e idempotência persistida |
| Testes de contrato da API pública | Testes de jornada e regras de negócio do produto |

Não introduza Drizzle, Express, React, tRPC ou um esquema de banco no pacote. Não crie um microserviço de pagamentos dentro deste repositório. A API deve continuar portátil e receber dependências/valores do SaaS chamador.

## API pública e compatibilidade

O ponto de entrada é `src/index.ts`; toda exportação dele passa a integrar a API pública do pacote. As principais funções são `createStripeClient`, `createBillingMetadata`, `createCheckoutSession`, `createCustomerPortalSession`, `verifyWebhookEvent`, `getCheckoutReferences` e `getSubscriptionReferences`.

Mantenha compatibilidade retroativa em versões patch/minor. Uma remoção, renomeação ou alteração de contrato incompatível exige versão major e documentação de migração. Novas opções devem ser opcionais e ter comportamento padrão seguro. Checkout só pode retornar uma URL hospedada confirmada; a função já falha se a Stripe não a fornecer.

## Regras de segurança Stripe

Este pacote nunca deve receber, persistir, imprimir ou versionar chaves `sk_`, segredos `whsec_`, tokens de GitHub, dados de cartão, CVC ou dados pessoais sensíveis. Metadados se limitam a identificadores de negócio não sensíveis; os campos reservados são `app_id`, `user_id`, `billing_subject_id` e `contract_version`.

Em webhooks, o pacote só valida o corpo **bruto** e a assinatura. O SaaS precisa registrar `event.id` de modo atômico antes de conceder/revogar acesso. Não use a página de sucesso como fonte de verdade para liberação de produto.

## Desenvolvimento e validação

Use Node.js 20 ou superior e pnpm. Após qualquer mudança em `src/`, execute, nesta ordem:

```bash
pnpm check
pnpm test
pnpm build
pnpm pack:check
```

Atualize `src/index.test.ts` junto com toda alteração de contrato. Os testes devem usar stubs; não chamem a API real da Stripe nem dependam de segredos. `dist/` e `.artifacts/` são gerados e não devem ser versionados. Antes de um commit, execute também `git diff --check`.

## Dependência privada e publicação

Para instalar este pacote privado localmente, configure a autenticação em uma fonte **confiável e não versionada**, como `~/.npmrc` ou a configuração global do pnpm. Um exemplo de arquivo de usuário é:

```ini
@souopablosilva:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Nunca coloque essa linha de token em uma `.npmrc` commitada. Versões recentes do pnpm recusam expandir credenciais que vêm de arquivos controlados pelo repositório para reduzir risco de exfiltração de segredos.[1]

O CI em `.github/workflows/ci.yml` deve continuar obrigatório em pull requests e em pushes para `master`. A publicação em `.github/workflows/publish.yml` ocorre ao criar uma GitHub Release: o workflow valida o pacote e publica com `GITHUB_TOKEN` e `packages: write`.

Para uma release, primeiro decida a versão semântica, altere `package.json`, valide localmente, envie o commit e crie a release com tag correspondente. Exemplo:

```bash
pnpm version patch
git push --follow-tags
gh release create v0.1.2 --generate-notes
```

Espere a execução **Publish package** concluir antes de instruir qualquer SaaS a consumir a nova versão. Depois, atualize cada projeto consumidor, execute seus testes e confirme o build em ambiente limpo.

## Referência de consumidores

O projeto-piloto é [`souopablosilva/o-trader-ganhador`](https://github.com/souopablosilva/o-trader-ganhador). Ele ilustra a separação correta: `server/products.ts`, licenças, `registerStripeEvent`, rotas e UI permanecem locais; o pacote fornece a infraestrutura comum. Ao alterar este kit, revise o impacto nesse projeto antes de publicar uma versão.

## Referências

[1] [pnpm — Authentication Settings](https://pnpm.io/npmrc)
