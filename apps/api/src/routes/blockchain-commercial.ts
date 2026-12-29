import express from 'express';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };

const router = express.Router();

export function platformAllocation(feeCents: number, shareBps: number) {
  if (!Number.isSafeInteger(feeCents) || feeCents < 1 || feeCents > 100_000_000) {
    throw new Error('customerFeeCents must be an integer between 1 and 100000000.');
  }
  if (!Number.isSafeInteger(shareBps) || shareBps < 0 || shareBps > 10_000) {
    throw new Error('platformShareBps must be an integer from 0 to 10000.');
  }
  const platformShareCents = Math.floor((feeCents * shareBps) / 10_000);
  return { platformShareCents, providerShareCents: feeCents - platformShareCents };
}

export function createBlockchainCommercialRouter(prisma: PrismaClient, requireAuth: express.RequestHandler) {
  router.post('/fees/draft', requireAuth, async (req: AuthReq, res) => {
    const body = req.body ?? {};
    const chain = String(body.chain ?? '').toLowerCase();
    const transactionHash = String(body.transactionHash ?? '').trim();
    const customerUserId = String(body.customerUserId ?? '').trim();
    const idempotencyKey = String(body.idempotencyKey ?? '').trim();
    const pricingPlanVersion = String(body.pricingPlanVersion ?? '').trim();
    const customerFeeCents = Number(body.customerFeeCents);
    const platformShareBps = Number(body.platformShareBps);
    const currency = String(body.currency ?? 'USD').toUpperCase();

    if (!['bitcoin', 'ethereum', 'solana'].includes(chain)) {
      return res.status(400).json({ error: 'Unsupported blockchain.' });
    }
    if (!transactionHash || transactionHash.length > 160 || !customerUserId ||
        !idempotencyKey || idempotencyKey.length > 160 ||
        !pricingPlanVersion || pricingPlanVersion.length > 80 || !/^[A-Z]{3}$/.test(currency)) {
      return res.status(400).json({ error: 'Missing or invalid fee agreement fields.' });
    }

    let allocation: { platformShareCents: number; providerShareCents: number };
    try {
      allocation = platformAllocation(customerFeeCents, platformShareBps);
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid fee allocation.' });
    }

    const verification = await prisma.blockchainVerification.findFirst({
      where: {
        actorUserId: customerUserId,
        chain,
        transactionHash,
        verificationLevel: 'two_provider_agreement',
        state: { in: ['included', 'included_success', 'finalized'] },
      },
      select: { id: true },
    });
    if (!verification) {
      return res.status(409).json({ error: 'A matching successful two-provider verification is required before drafting a fee.' });
    }

    const existing = await prisma.blockchainFeeLedger.findUnique({ where: { idempotencyKey } });
    if (existing) return res.json({ ledger: existing, reused: true });

    try {
      const ledger = await prisma.blockchainFeeLedger.create({
        data: {
          customerUserId,
          verificationId: verification.id,
          chain,
          transactionHash,
          customerFeeCents,
          platformShareBps,
          platformShareCents: allocation.platformShareCents,
          providerShareCents: allocation.providerShareCents,
          currency,
          pricingPlanVersion,
          status: 'DRAFT',
          idempotencyKey,
        },
      });
      return res.status(201).json({
        ledger,
        revenueModel: 'percentage_of_customer_paid_verification_fee',
        paymentRequired: false,
        note: 'Draft only. No invoice, charge, transfer, or payment release was initiated.',
      });
    } catch (error) {
      const raced = await prisma.blockchainFeeLedger.findUnique({ where: { idempotencyKey } });
      if (raced) return res.json({ ledger: raced, reused: true });
      console.error('Blockchain fee draft failed', error);
      return res.status(500).json({ error: 'Unable to create fee draft.' });
    }
  });

  router.get('/fees/ledger', requireAuth, async (_req, res) => {
    try {
      const entries = await prisma.blockchainFeeLedger.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      return res.json({ entries });
    } catch (error) {
      console.error('Blockchain fee ledger read failed', error);
      return res.status(500).json({ error: 'Unable to load blockchain fee ledger.' });
    }
  });

  return router;
}
