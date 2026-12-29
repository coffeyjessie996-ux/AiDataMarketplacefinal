import express from 'express';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';
import type Stripe from 'stripe';

type AuthReq = express.Request & { user?: User };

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

export function createBlockchainCommercialRouter(prisma: PrismaClient, requireAuth: express.RequestHandler, getStripe: () => Stripe | null) {
  const router = express.Router();

  router.post('/agreements', requireAuth, async (req: AuthReq, res) => {
    if (req.user?.role?.toLowerCase() !== 'admin') return res.status(403).json({ error: 'Administrator approval is required to record a commercial agreement.' });
    const body = req.body ?? {};
    const customerUserId = String(body.customerUserId ?? '').trim();
    const signedScopeReference = String(body.signedScopeReference ?? '').trim();
    const termsText = String(body.termsText ?? '').trim();
    const pricingPlanVersion = String(body.pricingPlanVersion ?? '').trim();
    const currency = String(body.currency ?? 'USD').toUpperCase();
    const customerFeeCents = Number(body.customerFeeCents);
    const platformShareBps = Number(body.platformShareBps);
    try {
      platformAllocation(customerFeeCents, platformShareBps);
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid agreement allocation.' });
    }
    if (!customerUserId || !signedScopeReference || signedScopeReference.length > 500 || !termsText || termsText.length < 30 || termsText.length > 12000 ||
        !pricingPlanVersion || pricingPlanVersion.length > 80 || !/^[A-Z]{3}$/.test(currency)) {
      return res.status(400).json({ error: 'Provide the customer, signed scope reference, complete agreement terms, valid fee, percentage, currency, and plan version.' });
    }
    const agreement = await prisma.blockchainCommercialAgreement.create({
      data: { customerUserId, customerFeeCents, platformShareBps, currency, pricingPlanVersion, signedScopeReference, termsText },
    });
    return res.status(201).json({ agreement, accepted: false, billingEnabled: false });
  });


  router.post('/agreements/:id/accept', requireAuth, async (req: AuthReq, res) => {
    const customerUserId = req.user?.id;
    if (!customerUserId) return res.status(401).json({ error: 'Authentication required.' });
    const agreementId = String(req.params.id);
    const agreement = await prisma.blockchainCommercialAgreement.findFirst({
      where: { id: agreementId, customerUserId, active: true },
    });
    if (!agreement) return res.status(404).json({ error: 'Active agreement not found for this account.' });
    if (agreement.acceptedByUserId && agreement.acceptedAt) {
      return res.json({ accepted: true, acceptedAt: agreement.acceptedAt, reused: true });
    }
    const acceptedAt = new Date();
    const updated = await prisma.blockchainCommercialAgreement.updateMany({
      where: { id: agreementId, customerUserId, acceptedByUserId: null, acceptedAt: null, active: true },
      data: { acceptedByUserId: customerUserId, acceptedAt },
    });
    if (!updated.count) return res.status(409).json({ error: 'Agreement changed; refresh and try again.' });
    return res.json({ accepted: true, acceptedAt });
  });

  router.get('/agreements', requireAuth, async (req: AuthReq, res) => {
    const customerUserId = req.user?.id;
    if (!customerUserId) return res.status(401).json({ error: 'Authentication required.' });
    const agreements = await prisma.blockchainCommercialAgreement.findMany({
      where: req.user?.role?.toLowerCase() === 'admin' ? {} : { customerUserId },
      orderBy: { createdAt: 'desc' }, take: 100,
    });
    return res.json({ agreements });
  });

  router.post('/fees/draft', requireAuth, async (req: AuthReq, res) => {
    const body = req.body ?? {};
    const chain = String(body.chain ?? '').toLowerCase();
    const transactionHash = String(body.transactionHash ?? '').trim();
    const customerUserId = req.user?.id ?? '';
    const idempotencyKey = String(body.idempotencyKey ?? '').trim();
    const agreementId = String(body.agreementId ?? '').trim();

    if (!['bitcoin', 'ethereum', 'solana'].includes(chain)) {
      return res.status(400).json({ error: 'Unsupported blockchain.' });
    }
    if (!transactionHash || transactionHash.length > 160 || !customerUserId ||
        !idempotencyKey || idempotencyKey.length > 160 ||
        !agreementId || agreementId.length > 100) {
      return res.status(400).json({ error: 'Missing or invalid fee agreement fields.' });
    }

    const agreement = await prisma.blockchainCommercialAgreement.findFirst({
      where: { id: agreementId, customerUserId, active: true, acceptedByUserId: customerUserId },
    });
    if (!agreement) return res.status(409).json({ error: 'An active customer-accepted commercial agreement is required.' });
    let allocation: { platformShareCents: number; providerShareCents: number };
    try {
      allocation = platformAllocation(agreement.customerFeeCents, agreement.platformShareBps);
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
          customerFeeCents: agreement.customerFeeCents,
          platformShareBps: agreement.platformShareBps,
          platformShareCents: allocation.platformShareCents,
          providerShareCents: allocation.providerShareCents,
          currency: agreement.currency,
          pricingPlanVersion: agreement.pricingPlanVersion,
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


  router.post('/fees/:id/checkout', requireAuth, async (req: AuthReq, res) => {
    if (process.env.BLOCKCHAIN_VERIFICATION_BILLING_ENABLED !== 'true' ||
        (process.env.NODE_ENV === 'production' && process.env.BLOCKCHAIN_VERIFICATION_BILLING_LIVE_ENABLED !== 'true')) {
      return res.status(503).json({ error: 'Blockchain verification billing is not enabled on this server yet.' });
    }
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });
    const stripe = getStripe();
    if (!stripe) return res.status(503).json({ error: 'Stripe is not configured for this environment.' });
    try {
      const ledger = await prisma.blockchainFeeLedger.findFirst({
        where: { id: String(req.params.id), customerUserId: userId },
      });
      if (!ledger) return res.status(404).json({ error: 'Fee draft not found.' });
      if (ledger.status !== 'DRAFT') return res.status(409).json({ error: 'Only an unpaid draft can be checked out.' });
      if (ledger.stripeCheckoutSessionId) {
        const existing = await stripe.checkout.sessions.retrieve(ledger.stripeCheckoutSessionId);
        if (existing.url && existing.status === 'open') return res.json({ checkoutUrl: existing.url, reused: true });
        return res.status(409).json({ error: 'A checkout session already exists for this fee draft. Refresh the fee status before retrying.' });
      }
      const appUrl = (process.env.FRONTEND_URL || 'https://project-everything.onrender.com').replace(/\/$/, '');
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        client_reference_id: ledger.id,
        metadata: { productType: 'blockchain_verification_fee', blockchainFeeLedgerId: ledger.id, customerUserId: userId },
        line_items: [{
          quantity: 1,
          price_data: {
            currency: ledger.currency.toLowerCase(),
            unit_amount: ledger.customerFeeCents,
            product_data: { name: 'Blockchain transaction verification', description: ledger.chain.toUpperCase() + ' transaction verification · ' + ledger.transactionHash.slice(0, 18) + '…' },
          },
        }],
        success_url: appUrl + '/blockchain-verifier?fee=success&session_id={CHECKOUT_SESSION_ID}',
        cancel_url: appUrl + '/blockchain-verifier?fee=cancelled',
      }, { idempotencyKey: 'blockchain-fee-checkout-' + ledger.id });
      if (!session.url) return res.status(502).json({ error: 'Stripe did not return a checkout URL.' });
      await prisma.blockchainFeeLedger.updateMany({
        where: { id: ledger.id, status: 'DRAFT', stripeCheckoutSessionId: null },
        data: { stripeCheckoutSessionId: session.id },
      });
      return res.status(201).json({ checkoutUrl: session.url, sessionId: session.id });
    } catch (error) {
      console.error('Blockchain verification checkout creation failed', error);
      return res.status(502).json({ error: 'Unable to create secure checkout. No payment has been confirmed.' });
    }
  });

  router.get('/fees/ledger', requireAuth, async (req: AuthReq, res) => {
    try {
      const entries = await prisma.blockchainFeeLedger.findMany({
        where: req.user?.role?.toLowerCase() === 'admin' ? {} : { customerUserId: req.user?.id ?? '' },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      return res.json({ entries });
    } catch (error) {
      console.error('Blockchain fee ledger read failed', error);
      return res.status(500).json({ error: 'Unable to load blockchain fee ledger.' });
    }
  });

  router.post('/watches', requireAuth, async (req: AuthReq, res) => {
    const ownerUserId = req.user?.id;
    if (!ownerUserId) return res.status(401).json({ error: 'Authentication required.' });
    const chain = String(req.body?.chain ?? '').toLowerCase();
    const transactionHash = String(req.body?.transactionHash ?? '').trim();
    const inputSchema: Record<string, RegExp> = {
      bitcoin: /^[0-9a-fA-F]{64}$/,
      ethereum: /^0x[0-9a-fA-F]{64}$/,
      solana: /^[1-9A-HJ-NP-Za-km-z]{80,90}$/,
    };
    if (!inputSchema[chain]?.test(transactionHash)) {
      return res.status(400).json({ error: 'Choose a supported chain and provide a valid transaction identifier.' });
    }
    try {
      const normalizedHash = chain === 'bitcoin' ? transactionHash.toLowerCase() : transactionHash;
      const watch = await prisma.blockchainWatch.upsert({
        where: { ownerUserId_chain_transactionHash: { ownerUserId, chain, transactionHash: normalizedHash } },
        create: { ownerUserId, chain, transactionHash: normalizedHash, active: true, nextCheckAt: new Date() },
        update: { active: true, nextCheckAt: new Date() },
      });
      return res.status(201).json({ watch, monitoring: 'scheduled', note: 'Monitoring is queued; checks run when the scheduled worker is configured.' });
    } catch (error) {
      console.error('Blockchain watch registration failed', error);
      return res.status(503).json({ error: 'Unable to register this transaction for monitoring.' });
    }
  });

  router.get('/watches', requireAuth, async (req: AuthReq, res) => {
    const ownerUserId = req.user?.id;
    if (!ownerUserId) return res.status(401).json({ error: 'Authentication required.' });
    try {
      const watches = await prisma.blockchainWatch.findMany({
        where: { ownerUserId }, orderBy: { createdAt: 'desc' }, take: 100,
      });
      return res.json({ watches });
    } catch (error) {
      console.error('Blockchain watches read failed', error);
      return res.status(503).json({ error: 'Unable to load transaction watches.' });
    }
  });

  router.delete('/watches/:id', requireAuth, async (req: AuthReq, res) => {
    const ownerUserId = req.user?.id;
    if (!ownerUserId) return res.status(401).json({ error: 'Authentication required.' });
    try {
      const result = await prisma.blockchainWatch.updateMany({
        where: { id: String(req.params.id), ownerUserId },
        data: { active: false },
      });
      if (!result.count) return res.status(404).json({ error: 'Watch not found.' });
      return res.json({ ok: true, monitoring: 'stopped' });
    } catch (error) {
      console.error('Blockchain watch stop failed', error);
      return res.status(503).json({ error: 'Unable to stop transaction monitoring.' });
    }
  });

  return router;
}
