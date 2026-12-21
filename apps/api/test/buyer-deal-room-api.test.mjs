import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const route = readFileSync(new URL('../src/routes/buyer-deal-rooms.ts', import.meta.url), 'utf8');
const buyerRoomPage = readFileSync(new URL('../../web/app/buyer-deal-room/[roomId]/page.tsx', import.meta.url), 'utf8');
const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
const agreementMigration = readFileSync(new URL('../prisma/migrations/20261221120000_buyer_deal_room_agreement_evidence/migration.sql', import.meta.url), 'utf8');

test('Buyer Deal Room route requires authentication and limits room lookup to its buyer or vendor', () => {
  assert.match(route, /router\.use\(auth\)/);
  assert.match(route, /OR: \[\{ buyerId: user\.id \}, \{ vendorId: user\.id \}\]/);
  assert.match(route, /room\.dataset\.sellerId !== room\.vendorId/);
  assert.match(route, /room\.order\.buyerId !== room\.buyerId/);
  assert.match(route, /order: \{ select: \{ id: true, buyerId: true,/);
});

test('Buyer Deal Room returns all five commercial checks and does not unlock when any check fails', () => {
  for (const key of ['identified_payer', 'signed_scope', 'agreed_fee', 'acceptance_criteria', 'payment_status']) {
    assert.ok(route.includes(key), 'missing commercial check ' + key);
  }
  assert.match(route, /releaseEligible: checks\.every\(check => check\.passed\)/);
});

test('Buyer Deal Room exposes previews only after explicit administrator approval', () => {
  assert.match(route, /available: false, status: room[.]previewStatus/);
  assert.match(route, /room[.]previewStatus === 'APPROVED' && room[.]previewSchema && room[.]previewRows/);
});

test('Buyer Deal Room records authenticated views in the audit trail', () => {
  assert.match(route, /eventType: 'ROOM_VIEWED'/);
  assert.match(route, /actorId: user\.id/);
});

test('Buyer Deal Room renders vendor color and versioned legal text without exposing storage object keys', () => {
  assert.match(route, /branding: \{ brandColor: branding\?\.brandColor/);
  assert.match(route, /legalTextVersion: branding\?\.legalTextVersion/);
  assert.match(route, /logoConfigured: Boolean\(branding\?\.logoObjectKey\)/);
  assert.doesNotMatch(route, /logoObjectKey: branding/);
});

test('Vendor branding routes are restricted to seller or administrator accounts and validate inputs', () => {
  assert.match(route, /user\.role !== 'seller' && user\.role !== 'admin'/);
  assert.match(route, /#\[0-9a-fA-F\]\{6\}/);
  assert.match(route, /legalText: z\.string\(\)\.max\(12000\)/);
  assert.match(route, /legalTextVersion: \{ increment: 1 \}/);
});

test('Buyer Deal Room API is mounted behind its own authentication middleware', () => {
  assert.match(index, /app\.use\('\/buyer-deal-rooms', createBuyerDealRoomsRouter\(prisma, requireAuth\)\)/);
});

test('Seller and administrator dashboard navigation exposes organization branding settings', () => {
  const dashboard = readFileSync(new URL('../../web/app/dashboard/page.tsx', import.meta.url), 'utf8');
  assert.match(dashboard, /href="\/vendor\/branding">🎨 Organization branding<\/a>\}/);
});

test('Scope and acceptance proposals require both authenticated deal parties to affirm the same immutable version', () => {
  assert.ok(route.includes("router.put('/:roomId/scope'"));
  assert.ok(route.includes("router.put('/:roomId/acceptance-criteria'"));
  assert.ok(route.includes("router.post('/:roomId/agreements/:documentType/accept'"));
  assert.ok(route.includes("accepted: z.literal(true)"));
  assert.ok(route.includes("hashAgreement(documentType, version, reference, content) !== hash"));
  assert.ok(route.includes("bothPartiesAccepted"));
  assert.ok(route.includes("scopeStatus: 'SIGNED'"));
  assert.ok(route.includes("acceptanceStatus: 'APPROVED'"));
});

test('Deal room read returns immutable agreement evidence for the current viewer', () => {
  assert.ok(route.includes("agreements: { orderBy: { acceptedAt: 'desc' }"));
  assert.ok(route.includes("agreements: room.agreements"));
  assert.ok(route.includes("viewer: { id: user.id, isBuyer: user.id === room.buyerId, isVendor: user.id === room.vendorId, isAdmin: user.role === 'admin' }"));
});

test('Agreement evidence migration stores both document and exact legal-terms hashes with valid SQL constraints', () => {
  assert.ok(agreementMigration.includes('"documentHash" ~ \'^[0-9a-f]{64}$\' AND "legalTextHash" ~ \'^[0-9a-f]{64}$\''));
  assert.ok(agreementMigration.includes('"scopeLegalTextHash" TEXT'));
  assert.ok(agreementMigration.includes('"acceptanceLegalTextHash" TEXT'));
  assert.ok(!agreementMigration.includes(' AND "legalTextHash" ~ \'^[0-9a-f]{64}),'));
  assert.ok(agreementMigration.includes('REVOKE ALL PRIVILEGES ON TABLE public."BuyerDealRoomAgreement"'));
});

test('Buyer Deal Room returns the immutable legal-terms snapshot alongside agreement evidence', () => {
  assert.match(route, /legalTextVersion: true, legalTextHash: true/);
  assert.match(route, /agreements: room\.agreements/);
  const buyerRoomPage = readFileSync(new URL('../../web/app/buyer-deal-room/[roomId]/page.tsx', import.meta.url), 'utf8');
  assert.match(buyerRoomPage, /Recorded agreement evidence/);
  assert.match(buyerRoomPage, /Terms SHA-256/);
});


test('Preview submission is seller-scoped, limited to five rows, and held pending independent approval', () => {
  assert.match(route, /router\.put\('\/:roomId\/preview'/);
  assert.match(route, /rows: z\.array\(z\.record\(z\.unknown\(\)\)\)\.min\(1\)\.max\(5\)/);
  assert.match(route, /previewStatus: 'PENDING_REVIEW'/);
  assert.match(route, /router\.post\('\/:roomId\/preview\/approve'/);
  assert.match(route, /user\.role !== 'admin'/);
  assert.match(route, /datasetRightsReview\.findFirst/);
  assert.match(route, /previewStatus === 'APPROVED'/);
  assert.match(route, /Potential personal or sensitive fields are not allowed/);
});


test('Preview review data is visible to administrators only while buyer preview remains hidden', () => {
  assert.match(route, /user\.role === 'admin' && room\.previewStatus === 'PENDING_REVIEW'/);
  assert.match(route, /sourceEvidence: room\.previewSourceEvidence, piiReview: room\.previewPiiReview/);
  assert.match(buyerRoomPage, /Administrator preview review/);
  assert.match(buyerRoomPage, /Approve preview for buyer display/);
  assert.match(route, /Preview cells must contain only scalar text, number, boolean, or null values/);
});


test('Administrator preview review is exposed to admins and requires complete rights evidence', () => {
  assert.match(route, /isAdmin: user\.role === 'admin'/);
  assert.match(route, /rightsEvidence\.source\.trim\(\)/);
  assert.match(route, /rightsEvidence\.termsUrl\.trim\(\)/);
  assert.match(route, /rightsEvidence\.evidenceNote\.trim\(\)/);
});


test('Vendor branding API does not accept client-supplied private logo object keys', () => {
  assert.doesNotMatch(route, /logoObjectKey: z\.string\(\)/);
  assert.match(route, /logoConfigured: Boolean\(branding\?\.logoObjectKey\)/);
});
