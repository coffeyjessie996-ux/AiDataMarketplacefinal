import express from 'express';
import Stripe from 'stripe';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';
import { z } from 'zod';

type AuthRequest = express.Request & { user?: User };

export const COMPANION_PRODUCTS = {
  personal_companion_creator: {
    name: 'Personal AI Companion Creator — Early Access',
    amountCents: 999,
    description: 'One-time access to save and manage customizable 3D companion profiles. AI chat, voice synthesis, and autonomous job execution are not included yet and remain in development.',
  },
} as const;

const profileSchema = z.object({
  name: z.string().trim().min(1).max(32),
  template: z.enum(['personal','business','creator','teacher','specialist']),
  personality: z.string().trim().min(1).max(80),
  purpose: z.string().trim().max(500),
  voice: z.string().trim().max(50),
  outfit: z.enum(['hoodie','jacket','tshirt','dress','suit','robe']),
  outfitColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  outfitPattern: z.enum(['solid','stripes','stars']),
  hair: z.enum(['swoop','curly','spiky','bob','long','none']),
  eyeColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  expression: z.enum(['happy','surprised','sleepy','serious']),
  accessory: z.enum(['none','glasses','bow','headphones','crown']),
  shoes: z.enum(['sneakers','boots','dress-shoes','barefoot']),
  bodyShape: z.enum(['classic','round','slim','tall']),
  skinTone: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  motion: z.enum(['float','bounce','sway','still']),
});

function isPreviewTestConfigured(): boolean {
  return process.env.VERCEL_ENV === 'preview' &&
    process.env.STRIPE_SECRET_TEST_KEY?.startsWith('sk_test_') === true &&
    process.env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_') === true &&
    process.env.COMPANION_FACTORY_CHECKOUT_ENABLED === 'true' &&
    isDatabaseConfigured();
}

function isProductionLiveConfigured(): boolean {
  return process.env.VERCEL_ENV === 'production' &&
    process.env.STRIPE_SECRET_KEY?.startsWith('sk_live_') === true &&
    process.env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_') === true &&
    typeof process.env.COMPANION_FACTORY_STRIPE_ACCOUNT_ID === 'string' &&
    /^acct_[A-Za-z0-9]+$/.test(process.env.COMPANION_FACTORY_STRIPE_ACCOUNT_ID) &&
    process.env.COMPANION_FACTORY_LIVE_CHECKOUT_ENABLED === 'true' &&
    isDatabaseConfigured();
}

function isDatabaseConfigured(): boolean {
  return typeof process.env.DATABASE_URL === 'string' && process.env.DATABASE_URL.startsWith('postgres');
}

function checkoutMode(): 'live' | 'test' | 'disabled' {
  if (isProductionLiveConfigured()) return 'live';
  if (isPreviewTestConfigured()) return 'test';
  return 'disabled';
}

export function createCompanionStoreRouter(
  prisma: PrismaClient,
  auth: express.RequestHandler,
  getStripe: () => Stripe | null,
) {
  const router = express.Router();

  router.get('/catalog', async (_req, res) => {
    let mode = checkoutMode();
    if (mode === 'live') {
      const stripe = getStripe();
      try {
        const account = stripe ? await stripe.accounts.retrieve() : null;
        if (!account || account.id !== process.env.COMPANION_FACTORY_STRIPE_ACCOUNT_ID) mode = 'disabled';
      } catch (error) {
        console.error('Companion Factory live Stripe preflight failed', error);
        mode = 'disabled';
      }
    }
    return res.json({
      currency: 'USD',
      checkoutEnabled: mode !== 'disabled',
      mode,
      products: [
        { id: 'personal_companion_creator', ...COMPANION_PRODUCTS.personal_companion_creator, available: true },
        { id: 'daily_planner_skill', name: 'Daily Planner', amountCents: 299, available: false },
        { id: 'research_assistant_skill', name: 'Research Assistant', amountCents: 399, available: false },
        { id: 'writing_studio_skill', name: 'Writing Studio', amountCents: 299, available: false },
        { id: 'spreadsheet_helper_skill', name: 'Spreadsheet Helper', amountCents: 499, available: false },
        { id: 'learning_coach_skill', name: 'Learning Coach', amountCents: 399, available: false },
        { id: 'project_coordinator_skill', name: 'Project Coordinator', amountCents: 499, available: false },
        { id: 'premium_outfit_pack', name: 'Premium Outfit Pack', amountCents: 199, available: false },
        { id: 'style_accessory_pack', name: 'Style & Accessory Pack', amountCents: 199, available: false },
        { id: 'animation_pack', name: 'Animation Pack', amountCents: 299, available: false },
        { id: 'voice_style_pack', name: 'Voice Style Pack', amountCents: 399, available: false },
      ],
    });
  });

  router.post('/checkout', auth, async (req: AuthRequest, res) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
    if (req.user.status !== 'active') return res.status(403).json({ error: 'An active account is required.' });
    if (checkoutMode() === 'disabled') {
      return res.status(503).json({ error: 'Companion Factory checkout is not enabled for this deployment. No payment was taken.' });
    }

    const parsed = z.object({ productId: z.literal('personal_companion_creator') }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Choose an available Companion Factory product.' });
    const stripe = getStripe();
    if (!stripe) return res.status(503).json({ error: 'The test payment service is not configured.' });

    try {
      const existing = await prisma.companionEntitlement.findUnique({
        where: { userId_productId: { userId: req.user.id, productId: parsed.data.productId } },
      });
      if (existing && !existing.revokedAt) return res.status(409).json({ error: 'This account already owns the Companion Creator.' });

      const product = COMPANION_PRODUCTS.personal_companion_creator;
      let purchase = await prisma.companionPurchase.findFirst({
        where: { userId: req.user.id, productId: parsed.data.productId, status: 'PENDING' },
        orderBy: { createdAt: 'desc' },
      });
      if (purchase?.stripeCheckoutSessionId) {
        const existingSession = await stripe.checkout.sessions.retrieve(purchase.stripeCheckoutSessionId);
        if (existingSession.status === 'open' && existingSession.url) {
          return res.status(200).json({ purchaseId: purchase.id, checkoutUrl: existingSession.url, status: 'pending' });
        }
        if (existingSession.status === 'complete') {
          return res.status(409).json({ error: 'This payment is being verified. Please check your account before trying again.' });
        }
        await prisma.companionPurchase.updateMany({
          where: { id: purchase.id, status: 'PENDING' },
          data: { status: 'FAILED' },
        });
        purchase = null;
      }
      purchase = purchase ?? await prisma.companionPurchase.create({
        data: {
          userId: req.user.id,
          productId: parsed.data.productId,
          productName: product.name,
          amountCents: product.amountCents,
          currency: 'USD',
          status: 'PENDING',
        },
      });
      const baseUrl = (process.env.FRONTEND_URL || 'https://aidatamarketplacefinal.vercel.app').replace(/\/$/, '');
      try {
        const session = await stripe.checkout.sessions.create({
          mode: 'payment',
          customer_email: req.user.email,
          client_reference_id: purchase.id,
          metadata: {
            productType: 'companion_factory',
            purchaseId: purchase.id,
            productId: purchase.productId,
            buyerId: req.user.id,
          },
          line_items: [{
            quantity: 1,
            price_data: {
              currency: 'usd',
              unit_amount: product.amountCents,
              product_data: { name: product.name, description: product.description },
            },
          }],
          success_url: `${baseUrl}/companion-factory/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${baseUrl}/companion-factory?checkout=cancelled`,
        }, { idempotencyKey: `companion-purchase-${purchase.id}` });
        if (!session.url) throw new Error('Stripe did not return a Checkout URL.');
        await prisma.companionPurchase.update({
          where: { id: purchase.id },
          data: { stripeCheckoutSessionId: session.id },
        });
        return res.status(201).json({ purchaseId: purchase.id, checkoutUrl: session.url, status: 'pending' });
      } catch (error) {
        await prisma.companionPurchase.update({ where: { id: purchase.id }, data: { status: 'FAILED' } });
        throw error;
      }
    } catch (error) {
      console.error('Companion Factory test checkout failed', error);
      return res.status(502).json({ error: 'Unable to start test checkout. No payment was confirmed.' });
    }
  });

  router.get('/purchases/session/:sessionId', auth, async (req: AuthRequest, res) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
    const sessionId = String(req.params.sessionId || '');
    const mode = checkoutMode();
    const validSessionId = mode === 'live'
      ? /^cs_live_[A-Za-z0-9]+$/.test(sessionId)
      : mode === 'test'
        ? /^cs_test_[A-Za-z0-9]+$/.test(sessionId)
        : false;
    if (!validSessionId) return res.status(400).json({ error: 'Invalid Checkout session reference for this environment.' });
    const stripe = getStripe();
    if (!stripe || mode === 'disabled') return res.status(503).json({ error: 'Payment service is not configured for this environment.' });
    try {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      const purchaseId = session.metadata?.purchaseId;
      if (session.livemode !== (mode === 'live') || session.mode !== 'payment' || session.metadata?.productType !== 'companion_factory' ||
          session.metadata?.buyerId !== req.user.id || !purchaseId || session.client_reference_id !== purchaseId) {
        return res.status(404).json({ error: 'Checkout session not found for this account.' });
      }
      const purchase = await prisma.companionPurchase.findFirst({
        where: { id: purchaseId, userId: req.user.id, stripeCheckoutSessionId: session.id },
        select: { id: true, productId: true, productName: true, status: true, amountCents: true, currency: true },
      });
      if (!purchase || session.metadata?.productId !== purchase.productId ||
          session.amount_total !== purchase.amountCents ||
          session.currency?.toLowerCase() !== purchase.currency.toLowerCase()) {
        return res.status(404).json({ error: 'Checkout session does not match this purchase.' });
      }
      return res.json({
        purchaseId: purchase.id, productId: purchase.productId, productName: purchase.productName,
        status: purchase.status.toLowerCase(), paymentStatus: session.payment_status, mode,
        amountCents: purchase.amountCents, currency: purchase.currency,
      });
    } catch (error) {
      console.error('Companion Factory purchase verification failed', error);
      return res.status(502).json({ error: 'Unable to verify this test purchase right now.' });
    }
  });

  router.get('/entitlements', auth, async (req: AuthRequest, res) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
    try {
      const entitlements = await prisma.companionEntitlement.findMany({
        where: { userId: req.user.id, revokedAt: null },
        orderBy: { grantedAt: 'desc' },
      });
      return res.json({ entitlements: entitlements.map(item => ({
        id: item.id, productId: item.productId, grantedAt: item.grantedAt.toISOString(),
      })) });
    } catch (error) {
      console.error('Companion entitlement lookup failed', error);
      return res.status(500).json({ error: 'Unable to load Companion Factory purchases.' });
    }
  });

  router.get('/profiles', auth, async (req: AuthRequest, res) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
    try {
      const profiles = await prisma.companionProfile.findMany({
        where: { userId: req.user.id }, orderBy: { updatedAt: 'desc' }, take: 50,
      });
      return res.json({ profiles });
    } catch (error) {
      console.error('Companion profile list failed', error);
      return res.status(500).json({ error: 'Unable to load saved companion profiles.' });
    }
  });

  router.post('/profiles', auth, async (req: AuthRequest, res) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
    const parsed = z.object({ profile: profileSchema }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    try {
      const entitlement = await prisma.companionEntitlement.findUnique({
        where: { userId_productId: { userId: req.user.id, productId: 'personal_companion_creator' } },
      });
      if (!entitlement || entitlement.revokedAt) return res.status(403).json({ error: 'Purchase the Personal Companion Creator to save profiles to your account.' });
      const profile = await prisma.companionProfile.create({
        data: { userId: req.user.id, name: parsed.data.profile.name, profile: parsed.data.profile },
      });
      return res.status(201).json({ profile });
    } catch (error) {
      console.error('Companion profile save failed', error);
      return res.status(500).json({ error: 'Unable to save this companion profile.' });
    }
  });

  router.put('/profiles/:id', auth, async (req: AuthRequest, res) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
    const parsed = z.object({ profile: profileSchema }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    try {
      const entitlement = await prisma.companionEntitlement.findUnique({
        where: { userId_productId: { userId: req.user.id, productId: 'personal_companion_creator' } },
      });
      if (!entitlement || entitlement.revokedAt) return res.status(403).json({ error: 'An active Companion Creator entitlement is required.' });
      const existing = await prisma.companionProfile.findFirst({ where: { id: String(req.params.id), userId: req.user.id } });
      if (!existing) return res.status(404).json({ error: 'Saved companion profile not found.' });
      const profile = await prisma.companionProfile.update({
        where: { id: existing.id }, data: { name: parsed.data.profile.name, profile: parsed.data.profile },
      });
      return res.json({ profile });
    } catch (error) {
      console.error('Companion profile update failed', error);
      return res.status(500).json({ error: 'Unable to update this companion profile.' });
    }
  });

  return router;
}
