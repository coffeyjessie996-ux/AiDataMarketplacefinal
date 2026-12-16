import express from 'express';
import Stripe from 'stripe';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';
import { z } from 'zod';

type AuthReq = express.Request & { user?: User };

const requestKeySchema = z.string().trim().min(16).max(128).regex(/^[A-Za-z0-9._:-]+$/);

function periodEnd(subscription: Stripe.Subscription): Date | null {
  const seconds = (subscription as Stripe.Subscription & { current_period_end?: number }).current_period_end;
  return typeof seconds === 'number' ? new Date(seconds * 1000) : null;
}

export function createBillingSubscriptionsRouter(
  prisma: PrismaClient,
  auth: express.RequestHandler,
  getStripe: () => Stripe | null,
) {
  const router = express.Router();

  router.get('/available', auth, async (req: AuthReq, res) => {
    if (!req.user || req.user.status !== 'active') {
      return res.status(req.user ? 403 : 401).json({ error: 'An active signed-in account is required.' });
    }
    try {
      const plans = await prisma.billingPlanCatalog.findMany({
        where: { status: 'ACTIVE', approvalRequired: false, amountCents: { gte: 100 } },
        select: {
          id: true, code: true, name: true, description: true, vertical: true,
          billingInterval: true, amountCents: true, currency: true,
          includedRequests: true, includedRecords: true,
        },
        orderBy: [{ vertical: 'asc' }, { amountCents: 'asc' }],
      });
      const checkoutEnabled = process.env.BILLING_PLANS_CHECKOUT_ENABLED === 'true' &&
        process.env.VERCEL_ENV === 'production' &&
        Boolean(process.env.STRIPE_SECRET_KEY?.startsWith('sk_live_')) &&
        Boolean(process.env.STRIPE_WEBHOOK_SECRET);
      return res.json({ plans, checkoutEnabled });
    } catch (error) {
      console.error('Published billing plan read failed', error);
      return res.status(500).json({ error: 'Unable to load published plans.' });
    }
  });

  router.get('/mine', auth, async (req: AuthReq, res) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
    try {
      const subscriptions = await prisma.billingSubscription.findMany({
        where: { userId: req.user.id },
        include: { plan: { select: { name: true, vertical: true } } },
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      return res.json({ subscriptions: subscriptions.map((item) => ({
        id: item.id,
        planName: item.plan.name,
        vertical: item.plan.vertical,
        status: item.status.toLowerCase(),
        interval: item.billingInterval.toLowerCase(),
        amountCents: item.amountCents,
        currency: item.currency,
        currentPeriodEnd: item.currentPeriodEnd?.toISOString() ?? null,
        cancelAtPeriodEnd: item.cancelAtPeriodEnd,
      })) });
    } catch (error) {
      console.error('Billing subscription list failed', error);
      return res.status(500).json({ error: 'Unable to load subscriptions.' });
    }
  });

  router.post('/:planId/checkout', auth, async (req: AuthReq, res) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
    if (req.user.status !== 'active') return res.status(403).json({ error: 'An active marketplace account is required.' });
    const requestKey = requestKeySchema.safeParse(req.header('Idempotency-Key'));
    if (!requestKey.success) return res.status(400).json({ error: 'A stable Idempotency-Key header is required.' });

    // This flag is intentionally absent from production until the merchant separately approves activation.
    if (
      process.env.BILLING_PLANS_CHECKOUT_ENABLED !== 'true' ||
      process.env.VERCEL_ENV !== 'production' ||
      !process.env.STRIPE_SECRET_KEY?.startsWith('sk_live_') ||
      !process.env.STRIPE_WEBHOOK_SECRET
    ) {
      return res.status(503).json({ error: 'Subscription checkout is not activated. No payment was taken.' });
    }

    const stripe = getStripe();
    if (!stripe) return res.status(503).json({ error: 'Stripe is not configured.' });

    try {
      const plan = await prisma.billingPlanCatalog.findFirst({
        where: { id: String(req.params.planId), status: 'ACTIVE', approvalRequired: false },
      });
      if (!plan || !plan.amountCents || plan.amountCents < 100) {
        return res.status(404).json({ error: 'This plan is not available for purchase.' });
      }

      const existing = await prisma.billingSubscription.findUnique({
        where: { checkoutRequestKey: requestKey.data },
      });
      if (existing && existing.userId !== req.user.id) {
        return res.status(409).json({ error: 'This checkout request key has already been used.' });
      }
      if (existing && (existing.planId !== plan.id || existing.amountCents !== plan.amountCents ||
          existing.currency !== plan.currency.toLowerCase() || existing.billingInterval !== plan.billingInterval)) {
        return res.status(409).json({ error: 'The plan terms changed after this checkout attempt. Start a new checkout request.' });
      }
      const activeSubscription = await prisma.billingSubscription.findFirst({
        where: { userId: req.user.id, planId: plan.id, status: { in: ['ACTIVE', 'TRIALING'] } },
      });
      if (activeSubscription && activeSubscription.id !== existing?.id) {
        return res.status(409).json({ error: 'You already have an active subscription to this plan.' });
      }
      if (existing?.stripeCheckoutSessionId) {
        const priorSession = await stripe.checkout.sessions.retrieve(existing.stripeCheckoutSessionId);
        if (priorSession.url) return res.json({ subscriptionId: existing.id, checkoutUrl: priorSession.url, reused: true });
      }

      const subscription = existing ?? await prisma.billingSubscription.create({
        data: {
          userId: req.user.id,
          planId: plan.id,
          checkoutRequestKey: requestKey.data,
          billingInterval: plan.billingInterval,
          amountCents: plan.amountCents,
          currency: plan.currency.toLowerCase(),
          status: 'INCOMPLETE',
        },
      });
      if (subscription.userId !== req.user.id || subscription.planId !== plan.id) {
        return res.status(409).json({ error: 'This checkout request key belongs to a different plan.' });
      }

      const baseUrl = (process.env.FRONTEND_URL || 'https://aidatamarketplacefinal.vercel.app').replace(/\/$/, '');
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        ui_mode: 'hosted',
        line_items: [{
          quantity: 1,
          price_data: {
            currency: plan.currency.toLowerCase(),
            unit_amount: plan.amountCents,
            recurring: { interval: plan.billingInterval === 'YEAR' ? 'year' : 'month' },
            product_data: { name: plan.name.slice(0, 250), description: plan.description.slice(0, 500) },
          },
        }],
        customer_email: req.user.email,
        client_reference_id: subscription.id,
        metadata: { billingSubscriptionId: subscription.id, billingPlanId: plan.id, buyerId: req.user.id },
        subscription_data: { metadata: { billingSubscriptionId: subscription.id, billingPlanId: plan.id, buyerId: req.user.id } },
        success_url: `${baseUrl}/billing?subscription=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${baseUrl}/billing?subscription=cancelled`,
      }, { idempotencyKey: `billing-plan-checkout-${subscription.id}` });

      if (!session.url) throw new Error('Stripe did not return a hosted Checkout URL.');
      await prisma.billingSubscription.update({
        where: { id: subscription.id },
        data: { stripeCheckoutSessionId: session.id },
      });
      return res.status(201).json({ subscriptionId: subscription.id, checkoutUrl: session.url, reused: false });
    } catch (error) {
      console.error('B2B plan Checkout creation failed', error);
      return res.status(502).json({ error: 'Unable to start subscription checkout. No payment was confirmed.' });
    }
  });

  router.post('/:id/portal', auth, async (req: AuthReq, res) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
    const stripe = getStripe();
    if (!stripe) return res.status(503).json({ error: 'Stripe is not configured.' });
    try {
      const subscription = await prisma.billingSubscription.findFirst({
        where: { id: String(req.params.id), userId: req.user.id },
      });
      if (!subscription?.stripeCustomerId) return res.status(404).json({ error: 'Billing customer record not found.' });
      const baseUrl = (process.env.FRONTEND_URL || 'https://aidatamarketplacefinal.vercel.app').replace(/\/$/, '');
      const portal = await stripe.billingPortal.sessions.create({
        customer: subscription.stripeCustomerId,
        return_url: `${baseUrl}/billing`,
      });
      return res.json({ url: portal.url });
    } catch (error) {
      console.error('Billing portal creation failed', error);
      return res.status(502).json({ error: 'Unable to open subscription management.' });
    }
  });

  return router;
}

export async function processBillingSubscriptionWebhook(
  prisma: PrismaClient,
  stripe: Stripe,
  event: Stripe.Event,
) {
  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session;
    if (session.mode !== 'subscription' || !session.metadata?.billingSubscriptionId) return false;
    const subscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
    const recordId = session.metadata.billingSubscriptionId;
    if (!subscriptionId || !session.customer) throw new Error('Billing Checkout session is missing its Stripe references.');
    const stored = await prisma.billingSubscription.findUnique({ where: { id: recordId } });
    if (!stored || stored.userId !== session.metadata.buyerId || stored.planId !== session.metadata.billingPlanId ||
        stored.stripeCheckoutSessionId !== session.id || session.client_reference_id !== stored.id ||
        session.currency?.toLowerCase() !== stored.currency.toLowerCase() ||
        session.amount_total !== stored.amountCents) {
      throw new Error('Billing Checkout session does not match the stored subscription.');
    }
    const remote = await stripe.subscriptions.retrieve(subscriptionId);
    if (remote.metadata.billingSubscriptionId !== stored.id || remote.metadata.billingPlanId !== stored.planId) {
      throw new Error('Stripe subscription metadata does not match the stored billing record.');
    }
    await prisma.billingSubscription.update({
      where: { id: stored.id },
      data: {
        stripeSubscriptionId: remote.id,
        stripeCustomerId: typeof session.customer === 'string' ? session.customer : session.customer.id,
        status: remote.status.toUpperCase(),
        currentPeriodEnd: periodEnd(remote),
        cancelAtPeriodEnd: remote.cancel_at_period_end,
      },
    });
    return true;
  }

  if (event.type.startsWith('customer.subscription.')) {
    const remote = event.data.object as Stripe.Subscription;
    const recordId = remote.metadata?.billingSubscriptionId;
    if (!recordId) return false;
    await prisma.billingSubscription.updateMany({
      where: { id: recordId, stripeSubscriptionId: remote.id },
      data: {
        status: remote.status.toUpperCase(),
        currentPeriodEnd: periodEnd(remote),
        cancelAtPeriodEnd: remote.cancel_at_period_end,
      },
    });
    return true;
  }

  if (event.type === 'invoice.paid' || event.type === 'invoice.payment_failed') {
    const invoice = event.data.object as Stripe.Invoice & { subscription?: string | Stripe.Subscription | null };
    const remoteId = typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id;
    if (!remoteId) return false;
    const remote = await stripe.subscriptions.retrieve(remoteId);
    const recordId = remote.metadata?.billingSubscriptionId;
    if (!recordId) return false;
    await prisma.billingSubscription.updateMany({
      where: { id: recordId, stripeSubscriptionId: remoteId },
      data: {
        status: remote.status.toUpperCase(),
        currentPeriodEnd: periodEnd(remote),
        cancelAtPeriodEnd: remote.cancel_at_period_end,
      },
    });
    return true;
  }
  return false;
}
