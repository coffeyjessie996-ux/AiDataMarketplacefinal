import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const route = readFileSync(new URL('../src/routes/companion-store.ts', import.meta.url), 'utf8');
const api = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');

test('Companion Creator price is fixed on the server at the approved one-time amount', () => {
  assert.match(route, /personal_companion_creator:[\s\S]*amountCents: 999/);
  assert.match(route, /productId: z\.literal\('personal_companion_creator'\)/);
  assert.doesNotMatch(route, /req\.body\.amount|priceCents\s*:\s*req\.body/);
});

test('Companion checkout is preview-only and requires an isolated Stripe test key and webhook secret', () => {
  assert.match(route, /VERCEL_ENV === 'preview'/);
  assert.match(route, /STRIPE_SECRET_TEST_KEY\?\.startsWith\('sk_test_'\)/);
  assert.match(route, /COMPANION_FACTORY_CHECKOUT_ENABLED === 'true'/);
  assert.match(route, /STRIPE_WEBHOOK_SECRET/);
  assert.match(route, /isTestDatabaseConfigured/);
});

test('Only the Creator product can be purchased; unfinished skill and voice packs stay unavailable', () => {
  assert.match(route, /productId: z\.literal\('personal_companion_creator'\)/);
  assert.match(route, /daily_planner_skill[\s\S]*available: false/);
  assert.match(route, /voice_style_pack[\s\S]*available: false/);
});

test('Checkout uses Stripe-hosted Checkout and an idempotency key', () => {
  assert.match(route, /stripe\.checkout\.sessions\.create/);
  assert.match(route, /mode: 'payment'/);
  assert.match(route, /idempotencyKey: `companion-purchase-\$\{purchase\.id\}`/);
  assert.match(route, /metadata:[\s\S]*productType: 'companion_factory'/);
});

test('Profile saving requires an active verified Creator entitlement', () => {
  assert.match(route, /router\.post\('\/profiles'/);
  assert.match(route, /productId: 'personal_companion_creator'/);
  assert.match(route, /if \(!entitlement \|\| entitlement\.revokedAt\)/);
  assert.match(route, /router\.put\('\/profiles\/:id'/);
  assert.match(route, /userId: req\.user\.id/);
});

test('Signed webhook validates the purchase and grants entitlement idempotently', () => {
  const start = api.indexOf("if (session.metadata?.productType === 'companion_factory'");
  const end = api.indexOf('const agentWorkOrderId', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const handler = api.slice(start, end);
  assert.match(handler, /session\.id !== purchase\.stripeCheckoutSessionId/);
  assert.match(handler, /session\.payment_status !== 'paid'/);
  assert.match(handler, /session\.amount_total !== purchase\.amountCents/);
  assert.match(handler, /session\.metadata\.buyerId !== purchase\.userId/);
  assert.match(handler, /tx\.companionEntitlement\.upsert/);
  assert.match(handler, /status: 'PAID'/);
});

test('Companion purchase and entitlement data are modeled with uniqueness and ownership relations', () => {
  assert.match(schema, /model CompanionPurchase/);
  assert.match(schema, /stripeCheckoutSessionId\s+String\?\s+@unique/);
  assert.match(schema, /model CompanionEntitlement/);
  assert.match(schema, /@@unique\(\[userId, productId\]\)/);
  assert.match(schema, /model CompanionProfile/);
  assert.match(schema, /profile\s+Json/);
});


test('Companion AI chat is disabled unless an explicit deployment feature flag and provider key are present', () => {
  assert.match(route, /COMPANION_AI_CHAT_ENABLED === 'true'/);
  assert.match(route, /OPENAI_API_KEY/);
  assert.match(route, /router\.post\('\/profiles\/:id\/chat'/);
  assert.match(route, /router\.get\('\/profiles\/:id\/conversation'/);
});

test('Companion conversations are persisted per account and companion profile', () => {
  assert.match(schema, /model CompanionConversation/);
  assert.match(schema, /@@unique\(\[userId, profileId\]\)/);
  assert.match(schema, /messages\s+Json/);
  assert.match(route, /companionConversation\.upsert/);
  assert.match(route, /userId: req\.user\.id/);
});


test('Professional companion skills are draft-only and require an explicit execution gate', () => {
  assert.match(route, /COMPANION_SKILL_EXECUTION_ENABLED === 'true'/);
  assert.match(route, /router\.get\('\/profiles\/:id\/skills'/);
  assert.match(route, /router\.post\('\/profiles\/:id\/skills\/:skillId\/run'/);
  assert.match(route, /noSensitiveDataConfirmed: z\.literal\(true\)/);
  assert.match(route, /recentRuns >= 10/);
  assert.match(route, /draft only/);
  assert.match(route, /Never browse, call tools, send messages, change accounts, spend money, submit bids, sign contracts, publish/);
});

test('Companion skill runs are isolated to the owning account and profile', () => {
  assert.match(route, /where: \{ id: String\(req\.params\.id\), userId: req\.user\.id \}/);
  assert.match(route, /companionSkillRun\.create/);
  assert.match(route, /companionSkillRun\.update/);
  assert.match(schema, /model CompanionSkillRun/);
  assert.match(schema, /@@index\(\[userId, profileId, createdAt\]\)/);
});


test('Saved companion updates retain the Creator entitlement check', () => {
  const start = route.indexOf("router.put('/profiles/:id'");
  const end = route.indexOf("router.", start + 10);
  const updateRoute = route.slice(start, end === -1 ? undefined : end);
  assert.match(updateRoute, /companionEntitlement\.findUnique/);
  assert.match(updateRoute, /productId: 'personal_companion_creator'/);
  assert.match(updateRoute, /if \(!entitlement \|\| entitlement\.revokedAt\)/);
});


test('Professional skill runs receive the saved companion identity profile', () => {
  assert.match(route, /Persistent companion identity: retain the same name, core personality, purpose, and character voice in every task/);
  assert.match(route, /voiceStyle: \(profile\.profile as Record<string, unknown>\)\.voice/);
  assert.match(route, /template: \(profile\.profile as Record<string, unknown>\)\.template/);
  assert.match(route, /purpose: \(profile\.profile as Record<string, unknown>\)\.purpose/);
});

 
test('Companion chat receives the saved identity and keeps the conversation scoped to that profile', () => {
  const start = route.indexOf("router.post('/profiles/:id/chat'");
  const end = route.indexOf("router.get('/profiles/:id/skills'", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const chatRoute = route.slice(start, end);
  assert.match(chatRoute, /Persistent companion identity|personal AI companion/i);
  assert.match(chatRoute, /name: profile\.name/);
  assert.match(chatRoute, /personality: companion\.personality/);
  assert.match(chatRoute, /purpose: companion\.purpose/);
  assert.match(chatRoute, /template: companion\.template/);
  assert.match(chatRoute, /voiceStyle: companion\.voice/);
  assert.match(chatRoute, /userId: req\.user\.id, profileId: profile\.id/);
  assert.match(chatRoute, /companionConversation\.upsert/);
});


test('Disabled companion chat and skill catalog reads do not query new tables before migrations are applied', () => {
  const conversationStart = route.indexOf("router.get('/profiles/:id/conversation'");
  const conversationEnd = route.indexOf("router.post('/profiles/:id/chat'", conversationStart);
  const conversationRoute = route.slice(conversationStart, conversationEnd);
  assert.ok(conversationRoute.indexOf('COMPANION_AI_CHAT_ENABLED') < conversationRoute.indexOf('prisma.companionProfile.findFirst'));
  assert.ok(conversationRoute.indexOf('return res.json({ messages: [], updatedAt: null })') < conversationRoute.indexOf('prisma.companionProfile.findFirst'));

  const skillsStart = route.indexOf("router.get('/profiles/:id/skills'");
  const skillsEnd = route.indexOf("router.post('/profiles/:id/skills/:skillId/run'", skillsStart);
  const skillsRoute = route.slice(skillsStart, skillsEnd);
  assert.ok(skillsRoute.indexOf('COMPANION_SKILL_EXECUTION_ENABLED') < skillsRoute.indexOf('prisma.companionProfile.findFirst'));
  assert.ok(skillsRoute.indexOf('enabled: false') < skillsRoute.indexOf('prisma.companionProfile.findFirst'));
});
