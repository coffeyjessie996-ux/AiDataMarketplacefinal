import express from 'express';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';
import { randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { isApprovedNwsForecastRecord, isCommercialReuseApproved } from '../services/source-rights';
import { getDatasetProductGate } from '../services/dataset-product-gates';
import { checkBuyerDealRoomRelease } from '../services/buyer-deal-room-gate';

type AuthReq = express.Request & { user?: User };

async function hashKey(key: string): Promise<string> {
  return bcrypt.hash(key, 12);
}

function currentUsagePeriod(now: Date) {
  const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { periodStart, periodEnd };
}

export function createApiAccessRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();

  router.get('/credentials', auth, async (req: AuthReq, res) => {
    const user = req.user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.status !== 'active') return res.status(403).json({ error: 'An active buyer account is required.' });
    try {
    const credentials = await prisma.apiCredential.findMany({
      where: { buyerId: user.id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, name: true, keyPrefix: true, status: true, lastUsedAt: true, expiresAt: true, createdAt: true,
        entitlements: { select: { id: true, datasetId: true, status: true, planCode: true, monthlyRequestLimit: true, monthlyRecordLimit: true, requestsPerMinute: true, expiresAt: true } },
      },
    });
    return res.json({ credentials, note: 'Secret API keys are shown only once when created. Only key hashes are stored.' });
    } catch (error) {
      console.error('API credentials list failed', error);
      return res.status(500).json({ error: 'Unable to list API credentials.' });
    }
  });

  router.post('/credentials', auth, async (req: AuthReq, res) => {
    const user = req.user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.status !== 'active') return res.status(403).json({ error: 'An active buyer account is required.' });
    const parsed = z.object({ name: z.string().trim().min(2).max(80) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'A credential name between 2 and 80 characters is required.' });
    try {
    const secret = `gsg_${randomBytes(32).toString('base64url')}`;
    const keyPrefix = secret.slice(0, 12);
    const credential = await prisma.apiCredential.create({
      data: { buyerId: user.id, name: parsed.data.name, keyPrefix, keyHash: await hashKey(secret) },
      select: { id: true, name: true, keyPrefix: true, status: true, createdAt: true },
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    return res.status(201).json({ credential, apiKey: secret, warning: 'Copy this key now. It cannot be retrieved again.' });
    } catch (error) {
      console.error('API credential creation failed', error);
      return res.status(500).json({ error: 'Unable to create API credential.' });
    }
  });

  router.delete('/credentials/:credentialId', auth, async (req: AuthReq, res) => {
    const user = req.user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    try {
    const result = await prisma.apiCredential.updateMany({
      where: { id: String(req.params.credentialId), buyerId: user.id, status: 'ACTIVE' },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });
    if (result.count === 0) return res.status(404).json({ error: 'Active API credential not found.' });
    return res.status(200).json({ ok: true, status: 'REVOKED' });
    } catch (error) {
      console.error('API credential revocation failed', error);
      return res.status(500).json({ error: 'Unable to revoke API credential.' });
    }
  });

  router.post('/credentials/:credentialId/entitlements/:datasetId', auth, async (req: AuthReq, res) => {
    const user = req.user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.status !== 'active') return res.status(403).json({ error: 'An active buyer account is required.' });
    try {
      const credential = await prisma.apiCredential.findFirst({
        where: { id: String(req.params.credentialId), buyerId: user.id, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!credential) return res.status(404).json({ error: 'Active API credential not found.' });
      const dataset = await prisma.dataset.findFirst({
        where: { id: String(req.params.datasetId), status: 'PUBLISHED', tags: { has: 'factory:v1' } },
        select: { id: true, sellerId: true },
      });
      if (!dataset) return res.status(404).json({ error: 'Published API dataset not found.' });
      const gate = await getDatasetProductGate(prisma, dataset.id);
      if (!gate.allowed) return res.status(409).json({ error: 'Dataset is not currently eligible for API delivery.', blockers: gate.reasons });
      const now = new Date();
      const [paidOrder, activeSubscription] = await Promise.all([
        (async () => {
          const dealRoomOrder = await prisma.order.findFirst({
            where: { buyerId: user.id, datasetId: dataset.id, status: 'PAID', buyerDealRoom: { isNot: null } },
            select: { id: true, totalCents: true, currency: true },
            orderBy: { createdAt: 'desc' },
          });
          return dealRoomOrder ?? prisma.order.findFirst({
            where: { buyerId: user.id, datasetId: dataset.id, status: 'PAID' },
            select: { id: true, totalCents: true, currency: true },
            orderBy: { createdAt: 'desc' },
          });
        })(),
        prisma.marketplaceSubscription.findFirst({
          where: { buyerId: user.id, datasetId: dataset.id, status: 'ACTIVE', OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: now } }] },
          select: { id: true, currentPeriodEnd: true },
        }),
      ]);
      if (paidOrder) {
        const dealRoomGate = await checkBuyerDealRoomRelease(prisma, {
          id: paidOrder.id, buyerId: user.id, datasetId: dataset.id,
          totalCents: paidOrder.totalCents, currency: paidOrder.currency, vendorId: dataset.sellerId,
        });
        if (!dealRoomGate.allowed) {
          return res.status(403).json({ error: 'Buyer Deal Room release requirements are not satisfied.', blockers: dealRoomGate.blockers });
        }
      }
      if (dataset.sellerId !== user.id && !paidOrder && !activeSubscription) {
        return res.status(403).json({ error: 'A completed paid order or active subscription is required before API access can be enabled.' });
      }
      const entitlement = await prisma.apiEntitlement.upsert({
        where: { credentialId_datasetId: { credentialId: credential.id, datasetId: dataset.id } },
        create: {
          credentialId: credential.id, datasetId: dataset.id,
          planCode: paidOrder ? 'PURCHASED_STARTER' : 'SUBSCRIPTION_STARTER',
          expiresAt: paidOrder ? null : (activeSubscription?.currentPeriodEnd ?? null),
        },
        update: { status: 'ACTIVE', planCode: paidOrder ? 'PURCHASED_STARTER' : 'SUBSCRIPTION_STARTER', expiresAt: paidOrder ? null : (activeSubscription?.currentPeriodEnd ?? null) },
        select: { id: true, credentialId: true, datasetId: true, status: true, planCode: true, monthlyRequestLimit: true, monthlyRecordLimit: true, requestsPerMinute: true, expiresAt: true },
      });
      return res.status(201).json({ entitlement, note: 'Starter quotas are hard limits. Overage charging is not enabled.' });
    } catch (error) {
      console.error('API entitlement creation failed', error);
      return res.status(500).json({ error: 'Unable to enable API entitlement.' });
    }
  });

  router.get('/usage', auth, async (req: AuthReq, res) => {
    const user = req.user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.status !== 'active') return res.status(403).json({ error: 'An active buyer account is required.' });
    try {
    const now = new Date();
    const { periodStart } = currentUsagePeriod(now);
    const credentials = await prisma.apiCredential.findMany({
      where: { buyerId: user.id },
      select: {
        id: true, name: true, keyPrefix: true, status: true,
        entitlements: {
          select: {
            id: true, datasetId: true, status: true, monthlyRequestLimit: true, monthlyRecordLimit: true,
          },
        },
      },
    });
    const withUsage = await Promise.all(credentials.map(async credential => ({
      ...credential,
      entitlements: await Promise.all(credential.entitlements.map(async entitlement => ({
        ...entitlement,
        usageLedger: await prisma.apiUsageLedger.findUnique({ where: { buyerId_datasetId_periodStart: { buyerId: user.id, datasetId: entitlement.datasetId, periodStart } } }),
        usageStatement: await prisma.apiUsageStatement.findUnique({ where: { buyerId_datasetId_periodStart: { buyerId: user.id, datasetId: entitlement.datasetId, periodStart } } }),
      }))),
    })));
    return res.json({
      periodStart,
      periodEnd: currentUsagePeriod(now).periodEnd,
      credentials: withUsage,
      billingNote: 'Usage statements are non-chargeable records. Amounts remain unpriced until an approved rate and payment workflow are configured; no overage is charged.',
    });
    } catch (error) {
      console.error('API usage summary failed', error);
      return res.status(500).json({ error: 'Unable to load API usage summary.' });
    }
  });

  router.get('/v1/datasets/:datasetId', async (req, res) => {
    const rawKey = req.header('x-api-key')?.trim();
    if (!rawKey || rawKey.length < 20 || rawKey.length > 160) return res.status(401).json({ error: 'A valid x-api-key header is required.' });
    try {
      const candidates = await prisma.apiCredential.findMany({
        where: { keyPrefix: rawKey.slice(0, 12), status: 'ACTIVE' },
        take: 10,
        include: {
          buyer: { select: { id: true, status: true } },
          entitlements: { where: { datasetId: String(req.params.datasetId), status: 'ACTIVE' }, take: 1 },
        },
      });
      let credential: (typeof candidates)[number] | null = null;
      for (const candidate of candidates) {
        if (await bcrypt.compare(rawKey, candidate.keyHash)) {
          credential = candidate;
          break;
        }
      }
      if (!credential || credential.status !== 'ACTIVE' || credential.buyer.status !== 'ACTIVE' ||
          (credential.expiresAt && credential.expiresAt <= new Date())) {
        return res.status(401).json({ error: 'API credential is invalid, expired, or revoked.' });
      }
      const entitlement = credential.entitlements[0];
      if (!entitlement || (entitlement.expiresAt && entitlement.expiresAt <= new Date())) {
        return res.status(403).json({ error: 'This API key has no active entitlement for the requested dataset.' });
      }
      const now = new Date();

      const product = await prisma.dataset.findFirst({
        where: { id: String(req.params.datasetId), status: 'PUBLISHED', licenseType: { in: ['COMMERCIAL', 'PERSONAL', 'ENTERPRISE'] }, tags: { has: 'factory:v1' } },
        select: { id: true, title: true, category: true, description: true, tags: true, updatedAt: true },
      });
      if (!product) return res.status(404).json({ error: 'Published API dataset not found.' });
      const gate = await getDatasetProductGate(prisma, product.id);
      if (!gate.allowed) return res.status(409).json({ error: 'API delivery is paused because product requirements are not satisfied.', blockers: gate.reasons });
      const paidOrderForDelivery = await prisma.order.findFirst({
        where: { buyerId: credential.buyerId, datasetId: product.id, status: 'PAID', buyerDealRoom: { isNot: null } },
        orderBy: { createdAt: 'desc' },
        select: { id: true, buyerId: true, datasetId: true, totalCents: true, currency: true,
          dataset: { select: { sellerId: true } } },
      });
      let dealRoomId: string | undefined;
      if (paidOrderForDelivery) {
        const dealRoomGate = await checkBuyerDealRoomRelease(prisma, {
          id: paidOrderForDelivery.id, buyerId: paidOrderForDelivery.buyerId,
          datasetId: paidOrderForDelivery.datasetId, totalCents: paidOrderForDelivery.totalCents,
          currency: paidOrderForDelivery.currency, vendorId: paidOrderForDelivery.dataset.sellerId,
        });
        if (!dealRoomGate.allowed) {
          return res.status(403).json({ error: 'Buyer Deal Room release requirements are not satisfied.', blockers: dealRoomGate.blockers });
        }
        dealRoomId = dealRoomGate.dealRoomId;
      }
      const recordIds = product.tags.filter(tag => tag.startsWith('source-record-id:')).map(tag => tag.slice('source-record-id:'.length)).filter(Boolean);
      const sources = product.tags.filter(tag => tag.startsWith('source:')).map(tag => tag.slice('source:'.length));
      if (!recordIds.length || sources.length !== 1 || sources[0] !== 'nws_api_forecasts' || !isCommercialReuseApproved(sources[0])) {
        return res.status(409).json({ error: 'This API endpoint currently supports only source-reviewed NWS forecast products.' });
      }
      const records = await prisma.supplierResearchRecord.findMany({
        where: { id: { in: recordIds }, source: 'nws_api_forecasts' },
        orderBy: [{ retrievedAt: 'desc' }, { sourceRecordId: 'asc' }],
        select: { source: true, sourceRecordId: true, sourceUrl: true, payload: true, retrievedAt: true },
      });
      if (records.length !== recordIds.length || records.some(record => !isApprovedNwsForecastRecord(record))) {
        return res.status(409).json({ error: 'The complete approved source record set is not available for API delivery.' });
      }

      const { periodStart, periodEnd } = currentUsagePeriod(now);
      const requestId = randomUUID();
      const result = await prisma.$transaction(async tx => {
        // Serialize rate-limit decisions per buyer across credentials and server instances.
        // The transaction-scoped PostgreSQL advisory lock is released automatically on commit/rollback.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${credential.buyerId}))`;
        const recentRequests = await tx.apiUsageEvent.count({
          where: { credential: { buyerId: credential.buyerId }, createdAt: { gte: new Date(now.getTime() - 60_000) }, status: 'SERVED' },
        });
        if (recentRequests >= entitlement.requestsPerMinute) {
          await tx.apiUsageEvent.create({
            data: { requestId, credentialId: credential.id, entitlementId: entitlement.id, datasetId: product.id, operation: 'READ_DATASET', status: 'RATE_LIMITED', units: 0 },
          });
          return 'RATE_LIMITED' as const;
        }
        await tx.apiUsageLedger.upsert({
          where: { buyerId_datasetId_periodStart: { buyerId: credential.buyerId, datasetId: product.id, periodStart } },
          create: { buyerId: credential.buyerId, datasetId: product.id, periodStart, periodEnd },
          update: { periodEnd },
        });
        const increment = await tx.apiUsageLedger.updateMany({
          where: {
            buyerId: credential.buyerId, datasetId: product.id, periodStart,
            requestCount: { lt: entitlement.monthlyRequestLimit },
            recordsServed: { lte: entitlement.monthlyRecordLimit - records.length },
          },
          data: { requestCount: { increment: 1 }, recordsServed: { increment: records.length } },
        });
        if (increment.count === 0) {
          await tx.apiUsageEvent.create({
            data: { requestId, credentialId: credential.id, entitlementId: entitlement.id, datasetId: product.id, operation: 'READ_DATASET', status: 'QUOTA_BLOCKED', units: 0 },
          });
          return 'QUOTA_BLOCKED' as const;
        }
        await tx.apiUsageEvent.create({
          data: { requestId, credentialId: credential.id, entitlementId: entitlement.id, datasetId: product.id, operation: 'READ_DATASET', status: 'SERVED', units: records.length },
        });
        await tx.apiUsageStatement.upsert({
          where: { buyerId_datasetId_periodStart: { buyerId: credential.buyerId, datasetId: product.id, periodStart } },
          create: {
            buyerId: credential.buyerId, datasetId: product.id, periodStart, periodEnd, requestsUsed: 1,
            recordsServed: records.length, includedRequests: entitlement.monthlyRequestLimit, overageRequests: 0, status: 'UNPRICED',
          },
          update: { requestsUsed: { increment: 1 }, recordsServed: { increment: records.length }, periodEnd },
        });
        if (dealRoomId) {
          await tx.buyerDealRoomAuditEvent.create({
            data: {
              dealRoomId, actorType: 'BUYER', actorId: credential.buyerId,
              eventType: 'API_ACCESS_GRANTED', outcome: 'SUCCESS',
              metadata: { datasetId: product.id, requestId, recordsServed: records.length },
            },
          });
        }
        await tx.apiCredential.update({ where: { id: credential.id }, data: { lastUsedAt: now } });
        return 'SERVED' as const;
      });
      if (result === 'RATE_LIMITED') return res.status(429).json({ error: 'API rate limit exceeded.', retryAfterSeconds: 60 });
      if (result === 'QUOTA_BLOCKED') return res.status(429).json({ error: 'Monthly API quota exhausted.', monthlyRequestLimit: entitlement.monthlyRequestLimit, monthlyRecordLimit: entitlement.monthlyRecordLimit });
      return res.json({
        dataset: { id: product.id, title: product.title, category: product.category, description: product.description, updatedAt: product.updatedAt },
        records: records.map(record => ({ ...record, retrievedAt: record.retrievedAt.toISOString() })),
        metering: { requestId, recordsServed: records.length, monthlyRequestLimit: entitlement.monthlyRequestLimit, monthlyRecordLimit: entitlement.monthlyRecordLimit, billingStatus: 'UNPRICED_NO_CHARGE' },
        attribution: 'Source: U.S. National Weather Service (NWS), api.weather.gov. Not an official NWS product. NOAA/NWS does not endorse this dataset.',
      });
    } catch (error) {
      console.error('Metered dataset API request failed', error);
      return res.status(500).json({ error: 'Unable to serve dataset API request.' });
    }
  });

  return router;
}
