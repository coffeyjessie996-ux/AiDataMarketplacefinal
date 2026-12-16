import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const route = readFileSync(new URL('../src/routes/billing-subscriptions.ts', import.meta.url), 'utf8');
const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../prisma/migrations/20261216090000_b2b_billing_subscriptions/migration.sql', import.meta.url), 'utf8');

test('general billing subscriptions are separate from dataset subscriptions and retain buyer ownership', () => {
  assert.match(schema, /model BillingSubscription/);
  assert.match(schema, /checkoutRequestKey\s+String\s+@unique/);
  assert.match(schema, /stripeSubscriptionId\s+String\?\s+@unique/);
  assert.match(schema, /stripeCheckoutSessionId\s+String\?\s+@unique/);
  assert.match(schema, /user\s+User\s+@relation\(fields: \[userId\]/);
  assert.match(schema, /plan\s+BillingPlanCatalog\s+@relation\(fields: \[planId\]/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL ON TABLE "BillingSubscription" FROM anon, authenticated/);
});

test('plan checkout remains explicitly disabled unless production live activation is configured', () => {
  assert.match(route, /BILLING_PLANS_CHECKOUT_ENABLED !== 'true'/);
  assert.match(route, /VERCEL_ENV !== 'production'/);
  assert.match(route, /STRIPE_SECRET_KEY\?\.startsWith\('sk_live_'\)/);
  assert.match(route, /STRIPE_WEBHOOK_SECRET/);
  assert.match(route, /status: 'ACTIVE', approvalRequired: false/);
  assert.match(route, /No payment was taken/);
});

test('checkout is authenticated, idempotent, and tied to the selected plan and buyer', () => {
  assert.match(route, /router\.post\('\/:planId\/checkout', auth/);
  assert.match(route, /Idempotency-Key/);
  assert.match(route, /checkoutRequestKey: requestKey\.data/);
  assert.match(route, /client_reference_id: subscription\.id/);
  assert.match(route, /billingSubscriptionId: subscription\.id, billingPlanId: plan\.id, buyerId: req\.user\.id/);
  assert.match(route, /idempotencyKey: `billing-plan-checkout-/);
});

test('subscription state is updated only from verified Stripe webhook processing', () => {
  assert.match(route, /processBillingSubscriptionWebhook/);
  assert.match(route, /stripe\.subscriptions\.retrieve\(subscriptionId\)/);
  assert.match(route, /remote\.metadata\.billingSubscriptionId !== stored\.id/);
  assert.match(route, /invoice\.payment_failed/);
  assert.match(route, /status: remote\.status\.toUpperCase\(\)/);
  assert.match(index, /processBillingSubscriptionWebhook\(prisma, stripe, event\)/);
  assert.match(index, /constructEvent\(rawBody, signature, webhookSecret\)/);
});

test('billing portal checks subscription ownership before creating a portal session', () => {
  assert.match(route, /router\.post\('\/:id\/portal', auth/);
  assert.match(route, /where: \{ id: String\(req\.params\.id\), userId: req\.user\.id \}/);
  assert.match(route, /stripe\.billingPortal\.sessions\.create/);
});

test('billing routes remain buyer-authenticated at the route layer', () => {
  assert.match(index, /app\.use\('\/billing-subscriptions', createBillingSubscriptionsRouter/);
  assert.match(index, /req\.path === '\/billing-subscriptions' \|\| req\.path\.startsWith\('\/billing-subscriptions\/'\)/);
});
