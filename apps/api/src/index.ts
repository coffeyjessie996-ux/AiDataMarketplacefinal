import './instrument';
import * as Sentry from '@sentry/node';
import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import Stripe from 'stripe';
import { createHash, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { z } from 'zod';

import { scrapeSources } from './services/scraper';
import { prisma } from './lib/prisma';
import { User } from './types';
import { createPipelineRouter } from './routes/pipeline';
import { createDealControlRouter } from './routes/deal-control';
import { createCronRouter } from './routes/cron';
import { createDataBankRouter } from './routes/data-bank';
import { createAgentsRouter } from './routes/agents';
import { createAiResearchAgentRouter } from './routes/ai-research-agent';
import { createOperationsRouter } from './routes/operations';
import { createPartnerRevenueRouter } from './routes/partner-revenue';
import { createLabelingRouter } from './routes/labeling';
import { createAgentWorkOrdersRouter } from './routes/agent-work-orders';
import { createAgentExchangeLifecycleRouter } from './routes/agentexchange-lifecycle';
import { createAgentWorkQueueRouter } from './routes/agent-work-queue';
import { createAgentOrchestratorRouter } from './routes/agent-orchestrator';
import { createDatasetProductRouter } from './routes/dataset-products';
import { createApiAccessRouter } from './routes/api-access';
import { createBuyerDealRoomsRouter } from './routes/buyer-deal-rooms';
import { createBillingCatalogRouter } from './routes/billing-catalog';
import { createAuctionsRouter } from './routes/auctions';
import { createGmailRouter } from './routes/gmail';
import { createSubscriptionsRouter, processSubscriptionWebhook } from './routes/subscriptions';
import { createCompanionStoreRouter } from './routes/companion-store';
import { createDropshippingRouter } from './routes/dropshipping';
import { finishAgentTask, startAgentTask } from './services/agent-activity';
import { upsertResearchRecordPreservingAnalysis } from './services/research-records';
import { isApprovedCommercialSourceRecord, isCommercialReuseApproved } from './services/source-rights';
import { scoreBuyerIntent } from './services/buyer-intent';
import { checkBuyerDealRoomRelease } from './services/buyer-deal-room-gate';

dotenv.config();

const app = express();
app.set('trust proxy', 1); // Vercel's single trusted proxy hop supplies the client IP for rate limiting.
const port = Number(process.env.PORT || 4000);

const allowedOrigin = process.env.FRONTEND_URL || 'http://localhost:3000';
app.use(cors({ origin: allowedOrigin }));
app.use(express.json({
  verify: (req, _res, buffer) => {
    (req as express.Request & { rawBody?: Buffer }).rawBody = Buffer.from(buffer);
  },
}));

// The web app calls `/api/*` (rewritten to this service), while routes are defined without the prefix.
app.use((req, _res, next) => {
  if (req.url === '/api' || req.url.startsWith('/api/') || req.url.startsWith('/api?')) {
    req.url = req.url.slice(4) || '/';
  }
  next();
});

function hasValidDatabaseUrl() {
  const urls = [
    process.env.DATABASE_URL,
    process.env.supabase_connection_string,
    process.env.SUPABASE_POOLER_URL,
    process.env.POSTGRES_PRISMA_URL,
  ];
  return urls.some(
    (url) => url?.startsWith('postgresql://') || url?.startsWith('postgres://'),
  );
}

// Do not let a missing/invalid DATABASE_URL look like an empty, successful marketplace.
// Keep /health available so deployment diagnostics can report the configuration state.
app.use((req, res, next) => {
  if (req.path === '/health' || req.path === '/companion-store/catalog' || hasValidDatabaseUrl()) return next();
  return res.status(503).json({
    error: 'Database not configured: set DATABASE_URL to a valid PostgreSQL connection string to load live marketplace figures.',
  });
});

const JWT_SECRET = process.env.JWT_SECRET || 'dev-only-change-this-secret';

function makeUserToken(userId: string) {
  return jwt.sign({ sub: userId }, JWT_SECRET, { expiresIn: '7d' });
}

function decodeUserToken(token: string) {
  try {
    const payload = jwt.verify(token, JWT_SECRET) as any;
    return typeof payload === 'object' && typeof payload.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
}

function getAuthenticatedUserId(req: express.Request) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return decodeUserToken(authHeader.replace('Bearer ', '').trim());
  }

  return null;
}

const serializeUser = (user: {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  passwordHash?: string;
}) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role.toLowerCase(),
  status: user.status.toLowerCase(),
  createdAt: user.createdAt.toISOString(),
  updatedAt: user.updatedAt.toISOString(),
});

const serializeDataset = (dataset: {
  id: string;
  sellerId: string;
  title: string;
  category: string;
  description: string;
  priceCents: number;
  monthlyPriceCents: number | null;
  annualPriceCents: number | null;
  qualityScore: number;
  licenseType: string;
  sourceCount: number;
  status: string;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
}) => ({
  id: dataset.id,
  sellerId: dataset.sellerId,
  title: dataset.title,
  category: dataset.category,
  description: dataset.description,
  priceCents: dataset.priceCents,
  monthlyPriceCents: dataset.monthlyPriceCents,
  annualPriceCents: dataset.annualPriceCents,
  qualityScore: dataset.qualityScore,
  licenseType: dataset.licenseType.toLowerCase(),
  sourceCount: dataset.sourceCount,
  status: dataset.status.toLowerCase(),
  tags: dataset.tags,
  createdAt: dataset.createdAt.toISOString(),
  updatedAt: dataset.updatedAt.toISOString(),
});

const serializeWallet = (wallet: {
  id: string;
  userId: string;
  balanceCents: number;
  currency: string;
  status: string;
  createdAt: Date;
}) => ({
  id: wallet.id,
  userId: wallet.userId,
  balanceCents: wallet.balanceCents,
  currency: wallet.currency,
  status: wallet.status.toLowerCase(),
  createdAt: wallet.createdAt.toISOString(),
});

const serializePayout = (payout: {
  id: string;
  userId: string;
  walletAccountId: string;
  amountCents: number;
  method: string;
  destinationAccount: string;
  status: string;
  requestedAt: Date;
  processedAt?: Date | null;
}) => ({
  id: payout.id,
  userId: payout.userId,
  walletAccountId: payout.walletAccountId,
  amountCents: payout.amountCents,
  method: payout.method.toLowerCase(),
  destinationAccount: payout.destinationAccount,
  status: payout.status.toLowerCase(),
  requestedAt: payout.requestedAt.toISOString(),
  processedAt: payout.processedAt ? payout.processedAt.toISOString() : undefined,
});

async function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const userId = getAuthenticatedUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  try {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(401).json({ error: 'User not found.' });
    }

    (req as express.Request & { user?: User }).user = serializeUser(user) as User;
    return next();
  } catch (error) {
    console.error('requireAuth failed', error);
    return res.status(500).json({ error: 'Authentication failed.' });
  }
}

function requireRole(roles: string[]) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const user = (req as express.Request & { user?: User }).user;
    if (!user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!roles.includes(user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions.' });
    }
    next();
  };
}

/**
 * Project EVERYTHING's data marketplace and Companion Factory are customer-facing product surfaces.
 * Internal research and operations APIs remain administrator-only. Public catalog reads are
 * read-only; checkout, order downloads, subscriptions, and API access retain route-level
 * authentication and their existing payment, source-rights, and entitlement checks.
 */
app.use((req, res, next) => {
  const publicRequest =
    req.path === '/health' ||
    req.path === '/auth/login' ||
    req.path === '/auth/register' ||
    req.path === '/auth/me' ||
    req.path === '/webhooks/stripe' ||
    req.path === '/api-access' ||
    req.path === '/buyer-deal-rooms' ||
    req.path.startsWith('/buyer-deal-rooms/') ||
    req.path === '/billing-catalog/available' ||
    req.path.startsWith('/api-access/') ||
    req.path === '/companion-store' ||
    req.path.startsWith('/companion-store/') ||
    req.path === '/cron' ||
    req.path.startsWith('/cron/') ||
    (req.method === 'GET' && (
      req.path === '/datasets' ||
      /^\/datasets\/[^/]+$/.test(req.path) ||
      req.path === '/marketplace/overview'
    )) ||
    (req.path === '/orders' && req.method === 'POST') ||
    (req.path.startsWith('/orders/') && req.method === 'GET') ||
    (req.path === '/subscriptions' || req.path.startsWith('/subscriptions/')) ||
    (req.method === 'POST' && req.path === '/buyer-inquiries');

  if (publicRequest) return next();
  return requireAuth(req, res, () => requireRole(['admin'])(req, res, next));
});

app.use('/pipeline', createPipelineRouter(prisma, requireAuth));
app.use('/deal-control', createDealControlRouter(prisma, requireAuth));
app.use('/cron', createCronRouter(prisma));
app.use('/cron/ai', createAiResearchAgentRouter(prisma));
app.use('/data-bank', createDataBankRouter(prisma, requireAuth));
app.use('/agents', createAgentsRouter(prisma, requireAuth));
app.use('/operations', createOperationsRouter(prisma, requireAuth));
app.use('/dropshipping', createDropshippingRouter(prisma, requireAuth));
app.use('/partner-revenue', createPartnerRevenueRouter(prisma, requireAuth));
app.use('/labeling', createLabelingRouter(prisma, requireAuth));
app.use('/agent-work-orders', createAgentWorkOrdersRouter(prisma, requireAuth, () => stripeClient()));
app.use('/agentexchange-lifecycle', createAgentExchangeLifecycleRouter(prisma, requireAuth));
app.use('/agent-work-queue', createAgentWorkQueueRouter(prisma, requireAuth));
app.use('/agent-orchestrator', createAgentOrchestratorRouter(prisma, requireAuth));
app.use('/dataset-products', createDatasetProductRouter(prisma, requireAuth));
app.use('/api-access', createApiAccessRouter(prisma, requireAuth));
app.use('/buyer-deal-rooms', createBuyerDealRoomsRouter(prisma, requireAuth));
app.use('/billing-catalog', createBillingCatalogRouter(prisma, requireAuth));
app.use('/auctions', createAuctionsRouter(prisma, requireAuth));
app.use('/gmail', createGmailRouter(prisma, requireAuth));
app.use('/subscriptions', createSubscriptionsRouter(prisma, requireAuth, () => stripeClient()));
app.use('/companion-store', createCompanionStoreRouter(prisma, requireAuth, () => stripeClient()));

const registerSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(6),
  role: z.enum(['buyer', 'seller']).default('buyer'),
});

const datasetSchema = z.object({
  title: z.string().min(5),
  category: z.string().min(2),
  description: z.string().min(20),
  priceCents: z.number().int().positive(),
  monthlyPriceCents: z.number().int().min(100).max(100000000).optional().nullable(),
  annualPriceCents: z.number().int().min(100).max(100000000).optional().nullable(),
  qualityScore: z.number().int().min(0).max(100),
  licenseType: z
    .enum(['commercial', 'personal', 'enterprise', 'restricted'])
    .default('commercial'),
  sourceCount: z.number().int().min(1).default(1),
  tags: z.array(z.string()).default([]),
  status: z.enum(['draft', 'review', 'published', 'archived']).default('published'),
});

const payoutSchema = z.object({
  amountCents: z.number().int().positive(),
  method: z.enum(['bank_transfer', 'wire', 'stripe']).default('bank_transfer'),
  destinationAccount: z.string().min(4),
});

// Seed data is explicitly marked by its local-only email domain and sample labels.
// Exclude it from public/live metrics so test rows cannot look like real sales.
const nonDemoDatasetFilter = {
  seller: { isNot: { email: { endsWith: '@local.test' } } },
  title: { not: { contains: '(Sample)' } },
};
const nonDemoOrderFilter = {
  buyer: { isNot: { email: { endsWith: '@local.test' } } },
  dataset: {
    is: {
      seller: { isNot: { email: { endsWith: '@local.test' } } },
      title: { not: { contains: '(Sample)' } },
    },
  },
};
const nonDemoPaidOrderFilter = nonDemoOrderFilter;
const nonDemoPayoutFilter = {
  user: { isNot: { email: { endsWith: '@local.test' } } },
};
const nonDemoUserFilter = {
  email: { not: { endsWith: '@local.test' } },
};

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'ai-data-marketplace-api',
    databaseConfigured: hasValidDatabaseUrl(),
    timestamp: new Date().toISOString(),
  });
});

// Public, read-only weather pilot preview. It fetches only NWS-issued point/grid forecasts;
// it never reads private marketplace drafts or exposes saved customer data.
app.get('/weather-pilot/preview', async (_req, res) => {
  const location = 'Denver, NC';
  const latitude = 35.5315;
  const longitude = -81.0287;
  const headers = {
    accept: 'application/geo+json',
    'user-agent': 'AI-Data-Marketplace/1.0 (+https://aidatamarketplacefinal.vercel.app)',
  };

  try {
    const pointResponse = await fetch(`https://api.weather.gov/points/${latitude},${longitude}`, {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    if (!pointResponse.ok) {
      return res.status(502).json({ error: 'The National Weather Service location service is temporarily unavailable.' });
    }
    const pointPayload = await pointResponse.json() as {
      properties?: { forecast?: string };
    };
    const forecastUrl = pointPayload.properties?.forecast;
    if (!forecastUrl) return res.status(502).json({ error: 'No official point forecast is available for this preview location.' });

    const validatedForecastUrl = new URL(forecastUrl);
    if (
      validatedForecastUrl.protocol !== 'https:' ||
      validatedForecastUrl.hostname !== 'api.weather.gov' ||
      !validatedForecastUrl.pathname.includes('/gridpoints/')
    ) {
      return res.status(502).json({ error: 'The forecast service returned an unexpected source URL.' });
    }

    const forecastResponse = await fetch(validatedForecastUrl.toString(), {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    if (!forecastResponse.ok) {
      return res.status(502).json({ error: 'The National Weather Service forecast is temporarily unavailable.' });
    }
    const forecastPayload = await forecastResponse.json() as {
      properties?: {
        updateTime?: string;
        periods?: Array<Record<string, unknown>>;
      };
    };
    const periods = (forecastPayload.properties?.periods ?? []).slice(0, 8).map((period) => {
      const precipitation = period.probabilityOfPrecipitation && typeof period.probabilityOfPrecipitation === 'object'
        ? (period.probabilityOfPrecipitation as Record<string, unknown>).value ?? null
        : null;
      return {
        name: String(period.name ?? 'Forecast period').slice(0, 80),
        startTime: String(period.startTime ?? ''),
        temperature: typeof period.temperature === 'number' ? period.temperature : null,
        temperatureUnit: String(period.temperatureUnit ?? 'F'),
        shortForecast: String(period.shortForecast ?? 'Forecast details unavailable').slice(0, 180),
        windSpeed: String(period.windSpeed ?? ''),
        windDirection: String(period.windDirection ?? ''),
        precipitationChance: typeof precipitation === 'number' ? precipitation : null,
      };
    }).filter((period) => period.startTime && !Number.isNaN(Date.parse(period.startTime)));

    if (!periods.length) return res.status(502).json({ error: 'The forecast service returned no usable forecast periods.' });

    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=300');
    return res.json({
      location,
      source: 'National Weather Service API (api.weather.gov)',
      sourceUrl: validatedForecastUrl.toString(),
      sourceTermsUrl: 'https://www.weather.gov/disclaimer',
      forecastUpdatedAt: forecastPayload.properties?.updateTime ?? null,
      retrievedAt: new Date().toISOString(),
      periods,
      disclaimer: 'This is a planning preview derived from NWS forecast data, not an official NWS product or a safety determination. Forecasts can change. Check current official alerts and site conditions before making operational decisions. No NOAA/NWS endorsement is implied.',
    });
  } catch (error) {
    console.error('Public weather pilot preview failed', error);
    return res.status(502).json({ error: 'Unable to load the weather preview right now. Please try again later.' });
  }
});

app.post('/auth/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const { name, email, password, role } = parsed.data;
  const existingUser = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (existingUser) {
    return res.status(409).json({ error: 'User already exists.' });
  }

  try {
    const user = await prisma.user.create({
      data: {
        name,
        email: email.toLowerCase(),
        passwordHash: await bcrypt.hash(password, 12),
        role: role.toUpperCase() as any,
        status: 'ACTIVE',
      },
    });

    await prisma.walletAccount.create({
      data: {
        userId: user.id,
        balanceCents: 0,
        currency: 'USD',
        status: 'ACTIVE',
      },
    });

    res.status(201).json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role.toLowerCase(),
        status: user.status.toLowerCase(),
      },
      token: makeUserToken(user.id),
    });
  } catch (error) {
    console.error('register failed', error);
    return res.status(500).json({ error: 'Registration failed.' });
  }
});

app.post('/auth/login', async (req, res) => {
  const schema = z.object({
    email: z.string().email(),
    password: z.string().min(6),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  let user: Awaited<ReturnType<typeof prisma.user.findUnique>>;
  try {
    user = await prisma.user.findUnique({
      where: { email: parsed.data.email.toLowerCase() },
    });
  } catch (error) {
    console.error('login database lookup failed', error);
    return res.status(503).json({
      error: 'Sign-in is temporarily unavailable because the database connection is not responding. Please try again shortly.',
    });
  }

  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
    return res.status(401).json({ error: 'Invalid credentials.' });
  }

  return res.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role.toLowerCase(),
      status: user.status.toLowerCase(),
    },
    token: makeUserToken(user.id),
  });
});

app.get('/auth/me', requireAuth, async (req, res) => {
  const user = (req as express.Request & { user?: User }).user;
  if (!user) return res.status(404).json({ error: 'User not found.' });

  const wallet = await prisma.walletAccount.findUnique({ where: { userId: user.id } });
  return res.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
    },
    wallet: wallet ? serializeWallet(wallet) : null,
  });
});

app.get('/users', requireAuth, requireRole(['admin']), async (_req, res) => {
  const users = await prisma.user.findMany({ orderBy: { createdAt: 'desc' } });
  return res.json({ users: users.map((user) => serializeUser(user)) });
});

app.get('/datasets', async (req, res) => {
  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
  const normalizedQuery = rawQuery.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\+?\d[\d ()-]{7,}\d/g, '[phone]')
    .replace(/\s+/g, ' ').toLowerCase().slice(0, 80);
  const where: any = {
    AND: [
      { status: 'PUBLISHED' },
      { NOT: { tags: { has: 'subscription-only:weather-pilot' } } },
      nonDemoDatasetFilter,
      ...(rawQuery.length >= 2 ? [{
        OR: [
          { title: { contains: rawQuery, mode: 'insensitive' } },
          { category: { contains: rawQuery, mode: 'insensitive' } },
          { description: { contains: rawQuery, mode: 'insensitive' } },
          { tags: { has: rawQuery.toLowerCase() } },
        ],
      }] : []),
    ],
  };

  try {
    const datasets = await prisma.dataset.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    if (normalizedQuery.length >= 2) {
      // Store search intent only: no IP address, email, account ID, or browser fingerprint.
      await prisma.buyerDemandEvent.create({
        data: {
          query: normalizedQuery,
          category: datasets.find((dataset) => dataset.category.toLowerCase() === normalizedQuery)?.category ?? null,
          resultCount: datasets.length,
        },
      });
    }
    return res.json({
      datasets: datasets.map(serializeDataset),
      search: rawQuery.length >= 2 ? { query: normalizedQuery, resultCount: datasets.length, tracked: normalizedQuery.length >= 2 } : null,
    });
  } catch (error) {
    console.error('Marketplace dataset search failed', error);
    return res.status(500).json({ error: 'Unable to search marketplace datasets.' });
  }
});


// Public GovCon buyer inquiry capture. Contact details are stored only when a visitor
// explicitly submits this form and confirms permission to be contacted.
const buyerInquirySchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254),
  company: z.string().trim().min(2).max(160),
  interest: z.enum(['supplier-intelligence', 'engineering-awards', 'agency-trends', 'custom-research', 'weather-planning', 'agent-services']),
  budgetRange: z.enum(['under-25', '25-49', '50-99', '100-249', '250-plus', 'not-sure']).optional().default('not-sure'),
  budgetAmount: z.union([z.literal(''), z.coerce.number().finite().positive().max(1000000000)]).optional().default(''),
  message: z.string().trim().max(1500).optional().default(''),
  consent: z.literal(true),
  website: z.string().max(0).optional().default(''),
});

app.post('/buyer-inquiries', async (req, res) => {
  const parsed = buyerInquirySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please complete the required fields and confirm contact permission.' });
  if (parsed.data.website) return res.status(400).json({ error: 'Invalid submission.' });

  const email = parsed.data.email.toLowerCase();
  try {
    const recent = await prisma.buyerDemandEvent.count({
      where: { buyerEmail: email, status: 'NEW', createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
    });
    if (recent >= 3) return res.status(429).json({ error: 'We have received your recent requests. Please wait before submitting again.' });

    const budgetNote = [parsed.data.budgetRange !== 'not-sure' ? `Budget range: ${parsed.data.budgetRange}` : '', parsed.data.budgetAmount !== '' ? `Buyer-stated exact budget: ${Number(parsed.data.budgetAmount).toFixed(2)} USD (unverified)` : ''].filter(Boolean).join('\\n');
    const inquiryMessage = [parsed.data.message, budgetNote].filter(Boolean).join('\\n\\n') || null;
    const intent = scoreBuyerIntent({
      interest: parsed.data.interest,
      message: inquiryMessage,
      budgetRange: parsed.data.budgetAmount !== '' ? 'exact-amount' : parsed.data.budgetRange,
    });
    await prisma.buyerDemandEvent.create({
      data: {
        query: 'buyer_inquiry',
        category: parsed.data.interest === 'weather-planning' ? 'weather-planning' : parsed.data.interest === 'agent-services' ? 'ai-agent-services' : 'government-contracting',
        resultCount: 0,
        buyerName: parsed.data.name,
        buyerEmail: email,
        companyName: parsed.data.company,
        interest: parsed.data.interest,
        message: inquiryMessage,
        status: 'NEW',
        contactConsentAt: new Date(),
      },
    });
    return res.status(201).json({
      message: 'Your request has been received. Our team can follow up using the contact details you provided.',
      intentAssessment: { score: intent.score, tier: intent.tier, status: intent.status },
    });
  } catch (error) {
    console.error('Buyer inquiry submission failed', error);
    return res.status(500).json({ error: 'We could not save your request. Please try again later.' });
  }
});


app.get('/buyer-inquiries', requireAuth, requireRole(['seller', 'admin']), async (_req, res) => {
  try {
    const inquiries = await prisma.buyerDemandEvent.findMany({
      where: { status: { in: ['NEW', 'CONTACTED', 'CLOSED'] }, buyerEmail: { not: null } },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true, buyerName: true, buyerEmail: true, companyName: true,
        interest: true, message: true, status: true, createdAt: true,
      },
    });
    const scoredInquiries = inquiries.map(inquiry => {
      const budgetRange = inquiry.message?.match(/budget range:\s*(under-25|25-49|50-99|100-249|250-plus)/i)?.[1] || null;
      const intent = scoreBuyerIntent({ interest: inquiry.interest, message: inquiry.message, budgetRange });
      return { ...inquiry, intentScore: intent.score, intentTier: intent.tier, intentSignals: intent.signals, intentScoredAt: intent.scoredAt, buyerIntentStatus: intent.status };
    });
    return res.json({ inquiries: scoredInquiries });
  } catch (error) {
    console.error('Buyer inquiry inbox failed', error);
    return res.status(500).json({ error: 'Unable to load buyer inquiries.' });
  }
});

app.patch('/buyer-inquiries/:id', requireAuth, requireRole(['seller', 'admin']), async (req, res) => {
  const parsed = z.object({ status: z.enum(['NEW', 'CONTACTED', 'CLOSED']) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Choose a valid inquiry status.' });
  try {
    const result = await prisma.buyerDemandEvent.updateMany({
      where: { id: String(req.params.id), buyerEmail: { not: null }, status: { in: ['NEW', 'CONTACTED', 'CLOSED'] } },
      data: { status: parsed.data.status },
    });
    if (!result.count) return res.status(404).json({ error: 'Buyer inquiry not found.' });
    return res.json({ status: parsed.data.status });
  } catch (error) {
    console.error('Buyer inquiry update failed', error);
    return res.status(500).json({ error: 'Unable to update buyer inquiry.' });
  }
});

// Aggregate real marketplace search activity. Search phrases are collected without IPs,
// contact details, account IDs, or browser fingerprints.
app.get('/demand/summary', requireAuth, requireRole(['seller', 'admin']), async (_req, res) => {
  try {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [totalSearches, topQueries, categoryDemand, zeroResultSearches] = await Promise.all([
      prisma.buyerDemandEvent.count({ where: { status: 'SEARCH', createdAt: { gte: since } } }),
      prisma.buyerDemandEvent.groupBy({
        by: ['query'],
        where: { status: 'SEARCH', createdAt: { gte: since } },
        _count: { _all: true },
        _avg: { resultCount: true },
        orderBy: { _count: { query: 'desc' } },
        take: 10,
      }),
      prisma.buyerDemandEvent.groupBy({
        by: ['category'],
        where: { status: 'SEARCH', createdAt: { gte: since }, category: { not: null } },
        _count: { _all: true },
        orderBy: { _count: { category: 'desc' } },
        take: 8,
      }),
      prisma.buyerDemandEvent.count({ where: { status: 'SEARCH', createdAt: { gte: since }, resultCount: 0 } }),
    ]);

    return res.json({
      source: 'recorded_marketplace_searches',
      windowDays: 30,
      totalSearches,
      zeroResultSearches,
      topQueries: topQueries.map((item) => ({
        query: item.query,
        searches: item._count._all,
        averageResults: Math.round(item._avg.resultCount ?? 0),
      })),
      categoryDemand: categoryDemand.map((item) => ({
        category: item.category,
        searches: item._count._all,
      })),
      note: 'These are actual search events recorded by the marketplace, not estimated market size, purchase intent, or sales.',
    });
  } catch (error) {
    console.error('Buyer demand summary failed', error);
    return res.status(500).json({ error: 'Unable to load buyer demand intelligence.' });
  }
});

// Pricing guidance uses current published competitor listings and recorded marketplace searches.
// It is advisory only: it never changes a dataset price or publishes a listing.
app.get('/pricing/recommendations', requireAuth, requireRole(['seller', 'admin']), async (req, res) => {
  const user = (req as express.Request & { user?: User }).user;
  if (!user) return res.status(401).json({ error: 'Authentication required.' });

  const isAdmin = user.role === 'admin';
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  try {
    const [datasets, competitorDatasets, demandEvents] = await Promise.all([
      prisma.dataset.findMany({
        where: {
          AND: [
            isAdmin ? { status: 'PUBLISHED' } : { sellerId: user.id, status: 'PUBLISHED' },
            nonDemoDatasetFilter,
          ],
        },
        include: {
          orders: {
            where: { status: 'PAID' },
            select: { totalCents: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      prisma.dataset.findMany({
        where: { AND: [{ status: 'PUBLISHED' }, nonDemoDatasetFilter] },
        select: { id: true, sellerId: true, category: true, priceCents: true },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      }),
      prisma.buyerDemandEvent.findMany({
        where: { status: 'SEARCH', createdAt: { gte: since } },
        select: { query: true, resultCount: true },
        orderBy: { createdAt: 'desc' },
        take: 2000,
      }),
    ]);

    const tokenize = (value: string) => value.toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .split(/\s+/)
      .filter((word) => word.length > 2 && !['the', 'and', 'for', 'with', 'from', 'data'].includes(word));
    const median = (values: number[]) => {
      if (!values.length) return null;
      const sorted = [...values].sort((a, b) => a - b);
      const middle = Math.floor(sorted.length / 2);
      return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
    };

    const recommendations = datasets.map((dataset) => {
      const comparablePrices = competitorDatasets
        .filter((candidate) =>
          candidate.id !== dataset.id &&
          candidate.sellerId !== dataset.sellerId &&
          candidate.category.trim().toLowerCase() === dataset.category.trim().toLowerCase(),
        )
        .map((candidate) => candidate.priceCents)
        .filter((price) => Number.isInteger(price) && price > 0);
      const benchmarkMedianCents = median(comparablePrices);
      const qualityAdjustmentPercent = Math.max(-10, Math.min(10, Math.round((dataset.qualityScore - 70) * 0.2)));
      const suggestedPriceCents = benchmarkMedianCents === null
        ? null
        : Math.max(100, Math.round(benchmarkMedianCents * (1 + qualityAdjustmentPercent / 100)));
      const productTerms = new Set(tokenize(dataset.title + ' ' + dataset.category));
      const demandSearches = demandEvents.filter((event) =>
        tokenize(event.query).some((term) => productTerms.has(term)),
      ).length;
      const paidOrderValueCents = dataset.orders.reduce((total, order) => total + order.totalCents, 0);

      return {
        datasetId: dataset.id,
        title: dataset.title,
        category: dataset.category,
        currentPriceCents: dataset.priceCents,
        qualityScore: dataset.qualityScore,
        benchmarkMedianCents,
        suggestedPriceCents,
        qualityAdjustmentPercent,
        comparableListings: comparablePrices.length,
        demandSearchesLast30Days: demandSearches,
        paidOrdersRecorded: dataset.orders.length,
        paidOrderValueCents,
        confidence: comparablePrices.length >= 5 ? 'high' : comparablePrices.length >= 3 ? 'medium' : 'low',
        note: suggestedPriceCents === null
          ? 'Not enough published competitor listings in this category to calculate a responsible price benchmark.'
          : 'Suggestion is based on the median price of other sellers’ published listings in the same category, adjusted modestly for the stored quality score.',
      };
    });

    return res.json({
      source: 'published_marketplace_listings_and_recorded_searches',
      windowDays: 30,
      recommendations,
      note: 'Search counts are interest signals, not purchase intent. Paid-order counts reflect database records marked PAID and are not payment-provider settlement verification. Suggestions never change prices automatically.',
    });
  } catch (error) {
    console.error('Pricing recommendations failed', error);
    return res.status(500).json({ error: 'Unable to calculate pricing recommendations from marketplace data.' });
  }
});

app.get('/datasets/:id', async (req, res) => {
  const dataset = await prisma.dataset.findFirst({
    where: { AND: [{ id: req.params.id, status: 'PUBLISHED' }, nonDemoDatasetFilter] },
  });
  if (!dataset) return res.status(404).json({ error: 'Dataset not found.' });
  return res.json({ dataset: serializeDataset(dataset) });
});



app.patch('/datasets/:id/recurring-pricing', requireAuth, requireRole(['seller', 'admin']), async (req, res) => {
  const parsed = z.object({
    monthlyPriceCents: z.number().int().min(100).max(100000000).nullable(),
    annualPriceCents: z.number().int().min(100).max(100000000).nullable(),
  }).refine((value) => value.monthlyPriceCents !== null || value.annualPriceCents !== null, {
    message: 'Set at least one recurring price.',
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const user = (req as express.Request & { user?: User }).user;
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  try {
    const dataset = await prisma.dataset.findUnique({ where: { id: String(req.params.id) } });
    if (!dataset) return res.status(404).json({ error: 'Dataset not found.' });
    if (user.role !== 'admin' && dataset.sellerId !== user.id) return res.status(403).json({ error: 'You can only set prices for your own dataset.' });
    if (dataset.status !== 'DRAFT' && dataset.status !== 'REVIEW') return res.status(409).json({ error: 'Recurring prices can only be changed while the dataset is a draft or under review.' });
    const updated = await prisma.dataset.update({
      where: { id: dataset.id },
      data: { monthlyPriceCents: parsed.data.monthlyPriceCents, annualPriceCents: parsed.data.annualPriceCents },
    });
    return res.json({ dataset: serializeDataset(updated), note: 'Recurring prices saved. This does not publish the dataset or approve source rights.' });
  } catch (error) {
    console.error('Recurring price update failed', error);
    return res.status(500).json({ error: 'Unable to save recurring prices.' });
  }
});

app.post('/datasets', requireAuth, requireRole(['seller', 'admin']), async (req, res) => {
  const parsed = datasetSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const user = (req as express.Request & { user?: User }).user;
  if (!user) return res.status(404).json({ error: 'User not found.' });

  const dataset = await prisma.dataset.create({
    data: {
      sellerId: user.id,
      title: parsed.data.title,
      category: parsed.data.category,
      description: parsed.data.description,
      priceCents: 0,
      monthlyPriceCents: parsed.data.monthlyPriceCents ?? null,
      annualPriceCents: parsed.data.annualPriceCents ?? null,
      qualityScore: parsed.data.qualityScore,
      licenseType: 'RESTRICTED',
      sourceCount: parsed.data.sourceCount,
      status: 'DRAFT',
      tags: [...parsed.data.tags, 'license:review-required', 'rights-review:pending'],
    },
  });

  return res.status(201).json({ dataset: serializeDataset(dataset) });
});

// Public-page research ingestion. Successful snapshots are persisted for later
// deduplication, quality review, and dataset curation; they are NOT auto-published.
app.post('/scrapers/start', requireAuth, async (req, res) => {
  const requestSchema = z.object({
    urls: z.array(z.string().url().max(2048)).min(1).max(20),
  });
  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Provide between 1 and 20 valid public HTTP/HTTPS URLs.',
      details: parsed.error.flatten(),
    });
  }

  // Public availability does not itself grant permission to scrape or retain page content.
  // Require exact hostnames to be reviewed for terms, robots guidance, and permitted use.
  const allowedHosts = (process.env.PUBLIC_WEB_SCRAPE_ALLOWED_HOSTS || '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  if (!allowedHosts.length) {
    return res.status(503).json({
      error: 'Public web scraping is paused until website terms, robots guidance, and collection permissions are reviewed and approved hostnames are configured.',
    });
  }
  const unapprovedHosts = [...new Set(parsed.data.urls
    .map((value) => new URL(value).hostname.toLowerCase())
    .filter((hostname) => !allowedHosts.includes(hostname)))];
  if (unapprovedHosts.length) {
    return res.status(403).json({
      error: 'One or more URLs use a hostname that has not been approved for collection.',
      blockedHostCount: unapprovedHosts.length,
    });
  }

  const taskId = await startAgentTask(prisma, 'Public web scraper', 'Fetch and store submitted public web pages');
  try {
    const results = await scrapeSources(parsed.data.urls);
    const successfulResults = results.filter(
      (record): record is typeof record & { sourceUrl: string; textSnippet: string } =>
        typeof record.sourceUrl === 'string' &&
        typeof record.textSnippet === 'string' &&
        !('error' in record),
    );

    const saved = await Promise.all(successfulResults.map(async (record) => {
      const sourceRecordId = createHash('sha256')
        .update(record.sourceUrl)
        .digest('hex');
      const payload = JSON.parse(JSON.stringify({
        title: record.title,
        textSnippet: record.textSnippet,
        contentType: record.contentType,
        status: record.status,
        fetchedAt: record.fetchedAt,
        extractionMethod: record.extractionMethod,
      }));

      return prisma.supplierResearchRecord.upsert({
        where: {
          source_sourceRecordId: {
            source: 'public_web_scrape',
            sourceRecordId,
          },
        },
        create: {
          source: 'public_web_scrape',
          sourceRecordId,
          sourceUrl: record.sourceUrl,
          payload,
        },
        update: {
          sourceUrl: record.sourceUrl,
          payload,
          retrievedAt: new Date(),
        },
        select: { id: true },
      });
    }));

    await finishAgentTask(prisma, taskId, 'COMPLETED', {
      message: `Public web scrape completed: ${saved.length} pages saved, ${results.length - successfulResults.length} failed.`,
      recordsFetched: results.length, recordsSaved: saved.length, recordsFailed: results.length - successfulResults.length,
    });
    return res.status(200).json({
      success: true,
      requested: parsed.data.urls.length,
      scraped: results.length,
      saved: saved.length,
      failed: results.length - successfulResults.length,
      results,
      note: 'Successful public-page snapshots are saved for review. They are not verified supplier contacts or published products.',
    });
  } catch (error) {
    await finishAgentTask(prisma, taskId, 'FAILED', { message: 'Public web scraper failed before completion.' });
    console.error('Scraper ingestion failed', error);
    return res.status(500).json({
      error: 'Scraper ingestion failed. No dataset was published.',
    });
  }
});


// Public-source supplier intelligence: US federal contract awards from USAspending.gov.
// Results retain the official source URL and retrieval timestamp; this endpoint does not
// claim that records are independently verified or that a sale has occurred.
app.get('/research/suppliers/federal-awards', requireAuth, async (req, res) => {
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const today = new Date();
  const defaultEnd = today.toISOString().slice(0, 10);
  const defaultStartDate = new Date(today);
  defaultStartDate.setUTCDate(defaultStartDate.getUTCDate() - 90);
  const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : defaultStartDate.toISOString().slice(0, 10);
  const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : defaultEnd;
  const requestedLimit = Number(req.query.limit ?? 50);
  const limit = Number.isInteger(requestedLimit) ? Math.max(1, Math.min(100, requestedLimit)) : 50;

  if (!datePattern.test(startDate) || !datePattern.test(endDate) || startDate > endDate) {
    return res.status(400).json({ error: 'Use valid YYYY-MM-DD startDate and endDate values, with startDate no later than endDate.' });
  }

  try {
    const response = await fetch('https://api.usaspending.gov/api/v2/search/spending_by_award/', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        filters: {
          time_period: [{ start_date: startDate, end_date: endDate }],
          award_type_codes: ['A', 'B', 'C', 'D'],
        },
        fields: [
          'Award ID', 'Recipient Name', 'Award Amount', 'Start Date', 'End Date',
          'Awarding Agency', 'Description', 'Place of Performance State Code', 'NAICS', 'Recipient UEI',
        ],
        page: 1,
        limit,
        sort: 'Award Amount',
        order: 'desc',
      }),
    });

    if (!response.ok) {
      return res.status(502).json({ error: 'USAspending.gov returned an error.', sourceStatus: response.status });
    }

    const payload = await response.json() as { results?: Array<Record<string, unknown>>; page_metadata?: unknown };
    const sourceValue = (row: Record<string, unknown>, label: string, normalized: string) => row[label] ?? row[normalized] ?? null;
    const retrievedAt = new Date().toISOString();
    const records = (Array.isArray(payload.results) ? payload.results : []).map((row) => ({
      awardId: sourceValue(row, 'Award ID', 'award_id'),
      supplierName: sourceValue(row, 'Recipient Name', 'recipient_name'),
      awardAmount: sourceValue(row, 'Award Amount', 'award_amount'),
      startDate: sourceValue(row, 'Start Date', 'start_date'),
      endDate: sourceValue(row, 'End Date', 'end_date'),
      awardingAgency: sourceValue(row, 'Awarding Agency', 'awarding_agency_name'),
      description: sourceValue(row, 'Description', 'description'),
      performanceState: sourceValue(row, 'Place of Performance State Code', 'place_of_performance_state_code'),
      naics: sourceValue(row, 'NAICS', 'naics'),
      supplierUei: sourceValue(row, 'Recipient UEI', 'recipient_uei'),
      sourceUrl: 'https://www.usaspending.gov/',
      retrievedAt,
    }));

    let persistedCount = 0;
    for (const record of records) {
      const sourceRecordId = String(record.awardId ?? '').trim();
      if (!sourceRecordId) continue;

      const amount = Number(record.awardAmount);
      await upsertResearchRecordPreservingAnalysis(prisma, {
        source: 'usaspending.gov',
        sourceRecordId,
        supplierName: typeof record.supplierName === 'string' ? record.supplierName : null,
        awardAmount: Number.isFinite(amount) && amount >= 0 ? amount : null,
        sourceUrl: String(record.sourceUrl),
        payload: record,
        retrievedAt: new Date(retrievedAt),
      });
      persistedCount += 1;
    }

    return res.json({
      source: 'USAspending.gov',
      sourceUrl: 'https://api.usaspending.gov/api/v2/search/spending_by_award/',
      retrievedAt,
      dateRange: { startDate, endDate },
      count: records.length,
      persistedCount,
      records,
      note: 'Public federal award data for supplier research. Check the source record before making commercial decisions; results are not independently verified and are not saved as a marketplace product by this endpoint.',
    });
  } catch (error) {
    console.error('USAspending supplier research failed', error);
    return res.status(502).json({ error: 'Unable to retrieve supplier records from USAspending.gov right now.' });
  }
});

app.get('/research/suppliers/federal-awards/saved', requireAuth, async (req, res) => {
  const requestedLimit = Number(req.query.limit ?? 50);
  const limit = Number.isInteger(requestedLimit) ? Math.max(1, Math.min(100, requestedLimit)) : 50;
  const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';

  try {
    const records = await prisma.supplierResearchRecord.findMany({
      where: {
        source: 'usaspending.gov',
        ...(search ? { supplierName: { contains: search, mode: 'insensitive' as const } } : {}),
      },
      orderBy: { retrievedAt: 'desc' },
      take: limit,
    });

    return res.json({
      source: 'USAspending.gov',
      count: records.length,
      records: records.map((record) => ({
        id: record.id,
        source: record.source,
        sourceRecordId: record.sourceRecordId,
        supplierName: record.supplierName,
        awardAmount: record.awardAmount?.toString() ?? null,
        sourceUrl: record.sourceUrl,
        payload: record.payload,
        retrievedAt: record.retrievedAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('Saved supplier research lookup failed', error);
    return res.status(500).json({ error: 'Unable to read saved supplier records.' });
  }
});

app.get('/wallet', requireAuth, async (req, res) => {
  const user = (req as express.Request & { user?: User }).user;
  if (!user) return res.status(404).json({ error: 'User not found.' });

  const wallet = await prisma.walletAccount.findUnique({ where: { userId: user.id } });
  return res.json({ wallet: wallet ? serializeWallet(wallet) : null });
});

app.post('/wallet/payout', requireAuth, async (_req, res) => {
  // Payout integrations are currently simulated. Do not debit wallets or imply money will be sent.
  return res.status(503).json({
    error: 'Payouts are not enabled yet. A verified payout provider integration is required.',
  });
});

const stripeClient = () => {
  // Preview deployments must use a dedicated test-mode key; never fall back
  // to the Production STRIPE_SECRET_KEY in an isolated checkout test.
  const isPreview = process.env.VERCEL_ENV === 'preview';
  const secretKey = isPreview
    ? process.env.STRIPE_SECRET_TEST_KEY
    : process.env.STRIPE_SECRET_KEY;
  if (!secretKey) return null;
  if (isPreview && !secretKey.startsWith('sk_test_')) return null;
  if (process.env.VERCEL_ENV === 'production' && !secretKey.startsWith('sk_live_')) return null;
  return new Stripe(secretKey);
};

// Stripe Checkout is gated until secure dataset delivery and its end-to-end tests are verified.
app.get('/orders/:id', requireAuth, async (req, res) => {
  const user = (req as express.Request & { user?: User }).user;
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  try {
    const order = await prisma.order.findUnique({
      where: { id: String(req.params.id) },
      include: { dataset: { select: { id: true, title: true, sellerId: true, tags: true } } },
    });
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (order.buyerId !== user.id && order.dataset.sellerId !== user.id && user.role !== 'admin') {
      return res.status(403).json({ error: 'You are not allowed to view this order.' });
    }
    return res.json({
      order: {
        id: order.id,
        status: order.status.toLowerCase(),
        totalCents: order.totalCents,
        currency: order.currency,
        datasetId: order.datasetId,
        datasetTitle: order.dataset.title,
        downloadAvailable: order.status === 'PAID' && order.dataset.tags.includes('factory:v1'),
      },
    });
  } catch (error) {
    console.error('Order status lookup failed', error);
    return res.status(500).json({ error: 'Unable to load order status.' });
  }
});

app.post('/orders', requireAuth, async (req, res) => {
  const parsed = z.object({ datasetId: z.string().min(1).max(128) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'A valid datasetId is required.' });

  if (process.env.STRIPE_CHECKOUT_ENABLED !== 'true') {
    return res.status(503).json({
      error: 'Checkout is not enabled yet. Secure dataset delivery must be ready before buyers can be charged.',
    });
  }

  const stripe = stripeClient();
  if (!stripe) return res.status(503).json({ error: 'Stripe is not configured on the server.' });

  const user = (req as express.Request & { user?: User }).user;
  if (!user) return res.status(401).json({ error: 'Authentication required.' });

  try {
    const dataset = await prisma.dataset.findFirst({
      where: {
        AND: [
          { id: parsed.data.datasetId, status: 'PUBLISHED', priceCents: { gt: 0 }, licenseType: { not: 'RESTRICTED' }, tags: { has: 'factory:v1' } },
          nonDemoDatasetFilter,
        ],
      },
      include: {
        seller: { select: { email: true } },
      },
    });
    if (!dataset) return res.status(404).json({ error: 'This dataset is not available for purchase.' });
    const includedRecordIds = dataset.tags
      .filter((tag) => tag.startsWith('source-record-id:'))
      .map((tag) => tag.slice('source-record-id:'.length));
    if (includedRecordIds.length === 0) {
      return res.status(409).json({ error: 'This listing has no attached source records and cannot be delivered.' });
    }
    if (new Set(includedRecordIds).size !== includedRecordIds.length) {
      return res.status(409).json({ error: 'This listing contains duplicate source references and cannot be sold yet.' });
    }
    if (!dataset.tags.includes('license-review-status:seller_reviewed') ||
        !dataset.tags.some((tag) => tag.startsWith('license-review-evidence:'))) {
      return res.status(409).json({ error: 'Seller source-rights review and evidence are required before checkout.' });
    }
    const sourceNames = dataset.tags
      .filter((tag) => tag.startsWith('source:'))
      .map((tag) => tag.slice('source:'.length));
    if (!sourceNames.length || sourceNames.some((source) => !isCommercialReuseApproved(source))) {
      return res.status(409).json({
        error: 'Checkout is blocked because commercial redistribution rights have not been approved for every source in this dataset.',
      });
    }
    if (sourceNames.length !== 1 || !['nws_api_forecasts', 'worldbank_procurement'].includes(sourceNames[0])) {
      return res.status(409).json({ error: 'Automated checkout supports only source-reviewed NWS forecasts or World Bank Procurement Notices records.' });
    }
    const approvedSource = sourceNames[0];
    const availableRecords = await prisma.supplierResearchRecord.findMany({
      where: { id: { in: includedRecordIds }, source: approvedSource },
      select: { id: true, sourceRecordId: true, sourceUrl: true, payload: true },
    });
    if (availableRecords.length !== includedRecordIds.length ||
        availableRecords.some((record) => !isApprovedCommercialSourceRecord(approvedSource, record))) {
      return res.status(409).json({ error: 'The complete approved source-specific record set is not available for delivery.' });
    }
    if (dataset.sellerId === user.id) return res.status(400).json({ error: 'You cannot purchase your own dataset.' });

    // Reuse a pending order so client retries cannot create duplicate Stripe sessions.
    const existingPendingOrder = await prisma.order.findFirst({
      where: { buyerId: user.id, datasetId: dataset.id, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
    });
    const order = existingPendingOrder ?? await prisma.order.create({
      data: {
        buyerId: user.id,
        datasetId: dataset.id,
        totalCents: dataset.priceCents,
        currency: 'USD',
        status: 'PENDING',
      },
    });

    const baseUrl = (process.env.FRONTEND_URL || 'https://aidatamarketplacefinal.vercel.app').replace(/\/$/, '');
    try {
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        line_items: [{
          quantity: 1,
          price_data: {
            currency: 'usd',
            unit_amount: order.totalCents,
            product_data: {
              name: dataset.title.slice(0, 250),
              description: dataset.description.slice(0, 500),
            },
          },
        }],
        client_reference_id: order.id,
        metadata: { orderId: order.id, datasetId: dataset.id, buyerId: user.id },
        success_url: `${baseUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${baseUrl}/?checkout=cancelled`,
      }, { idempotencyKey: `marketplace-order-${order.id}` });
      if (!session.url) throw new Error('Stripe did not return a Checkout URL.');
      return res.status(201).json({ orderId: order.id, checkoutUrl: session.url, status: 'pending' });
    } catch (stripeError) {
      // Keep the order PENDING so a retry can reuse the same Stripe idempotency key.
      throw stripeError;
    }
  } catch (error) {
    console.error('Stripe Checkout session creation failed', error);
    return res.status(502).json({ error: 'Unable to start secure checkout. No payment was confirmed.' });
  }
});

// Stripe alone can confirm payment. Browser redirects never mark an order as paid.
app.post('/webhooks/stripe', async (req, res) => {
  const stripe = stripeClient();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const signature = req.headers['stripe-signature'];
  const rawBody = (req as express.Request & { rawBody?: Buffer }).rawBody;

  if (!stripe || !webhookSecret) {
    return res.status(503).json({ error: 'Stripe webhook is not configured.' });
  }
  if (typeof signature !== 'string' || !rawBody) {
    return res.status(400).json({ error: 'Missing Stripe signature or raw request body.' });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (error) {
    console.warn('Stripe webhook signature verification failed', error);
    return res.status(400).json({ error: 'Invalid webhook signature.' });
  }

  try {
    if (event.type.startsWith('customer.subscription.') || event.type === 'invoice.paid' || event.type === 'invoice.payment_failed' || (event.type === 'checkout.session.completed' && (event.data.object as Stripe.Checkout.Session).mode === 'subscription')) {
      await processSubscriptionWebhook(prisma, stripe, event);
      return res.json({ received: true });
    }
    if (event.type === 'charge.refunded') {
      const charge = event.data.object as Stripe.Charge;
      const paymentIntentId = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id ?? null;
      if (!paymentIntentId || charge.amount_refunded <= 0) return res.json({ received: true, ignored: true });
      const order = await prisma.order.findFirst({ where: { stripePaymentIntentId: paymentIntentId } });
      if (!order) return res.json({ received: true, unmatchedRefund: true });
      await prisma.$transaction(async (tx) => {
        await tx.stripeWebhookEvent.create({ data: {
          stripeEventId: event.id, eventType: event.type, orderId: order.id,
          payloadDigest: createHash('sha256').update(rawBody).digest('hex'),
          processingStatus: 'PROCESSED', outcome: 'PAYMENT_REVERSED', processedAt: new Date(),
        } });
        await tx.order.updateMany({ where: { id: order.id, status: { in: ['PAID', 'PENDING'] } }, data: { status: 'REFUNDED' } });
        const room = await tx.buyerDealRoom.findUnique({ where: { orderId: order.id }, select: { id: true } });
        if (room) {
          await tx.buyerDealRoom.update({ where: { id: room.id }, data: {
            paymentStatus: 'REVERSED', paymentVerificationMethod: 'stripe_refund', paymentVerifiedAt: new Date(),
          } });
          await tx.buyerDealRoomAuditEvent.create({ data: {
            dealRoomId: room.id, actorType: 'SYSTEM', actorId: null, eventType: 'PAYMENT_REVERSED', outcome: 'SUCCESS',
            metadata: { stripeEventId: event.id, amountRefunded: charge.amount_refunded, amount: charge.amount, currency: charge.currency },
          } });
        }
      });
      return res.json({ received: true });
    }
    const session = event.data.object as Stripe.Checkout.Session;
    if (session.metadata?.productType === 'companion_factory' && [
      'checkout.session.completed',
      'checkout.session.async_payment_succeeded',
      'checkout.session.async_payment_failed',
      'checkout.session.expired',
    ].includes(event.type)) {
      const purchaseId = session.metadata.purchaseId;
      if (!purchaseId) return res.status(400).json({ error: 'Companion checkout session is missing its purchase reference.' });
      const purchase = await prisma.companionPurchase.findUnique({ where: { id: purchaseId } });
      if (!purchase || session.mode !== 'payment' || session.client_reference_id !== purchase.id ||
          session.id !== purchase.stripeCheckoutSessionId ||
          session.metadata.buyerId !== purchase.userId ||
          session.metadata.productId !== purchase.productId ||
          session.amount_total !== purchase.amountCents ||
          session.currency?.toLowerCase() !== purchase.currency.toLowerCase()) {
        return res.status(400).json({ error: 'Stripe session does not match the Companion Factory purchase.' });
      }
      if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
        if (session.payment_status !== 'paid') return res.status(200).json({ received: true, pendingPayment: true });
        const paymentIntentId = typeof session.payment_intent === 'string' ? session.payment_intent : null;
        await prisma.$transaction(async (tx) => {
          await tx.companionPurchase.updateMany({
            where: { id: purchase.id, status: 'PENDING' },
            data: { status: 'PAID', paidAt: new Date(), stripePaymentIntentId: paymentIntentId },
          });
          await tx.companionEntitlement.upsert({
            where: { userId_productId: { userId: purchase.userId, productId: purchase.productId } },
            create: { userId: purchase.userId, purchaseId: purchase.id, productId: purchase.productId },
            update: { purchaseId: purchase.id, revokedAt: null },
          });
        });
      } else {
        await prisma.companionPurchase.updateMany({
          where: { id: purchase.id, status: 'PENDING' },
          data: { status: 'FAILED' },
        });
      }
      return res.json({ received: true });
    }
    const agentWorkOrderId = session.metadata?.agentWorkOrderId;
    if (agentWorkOrderId && [
      'checkout.session.completed',
      'checkout.session.async_payment_succeeded',
      'checkout.session.async_payment_failed',
      'checkout.session.expired',
    ].includes(event.type)) {
      const workOrder = await prisma.agentWorkOrder.findUnique({ where: { id: agentWorkOrderId } });
      if (!workOrder || session.mode !== 'payment' || session.client_reference_id !== agentWorkOrderId ||
          session.id !== workOrder.stripeCheckoutSessionId) {
        return res.status(400).json({ error: 'Stripe session does not match the agent work order.' });
      }
      if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
        if (session.payment_status !== 'paid') return res.status(200).json({ received: true, pendingPayment: true });
        if (session.amount_total !== workOrder.quoteAmountCents ||
            session.currency?.toLowerCase() !== workOrder.currency.toLowerCase()) {
          console.error('Stripe session does not match agent work order amount', { workOrderId: agentWorkOrderId, eventId: event.id });
          return res.status(400).json({ error: 'Stripe payment does not match the agent work order quote.' });
        }
        const updated = await prisma.agentWorkOrder.updateMany({
          where: { id: agentWorkOrderId, status: 'INVOICED', paidAt: null },
          data: { status: 'PAID', paidAt: new Date() },
        });
        if (updated.count > 0) {
          await prisma.agentWorkOrderEvent.create({
            data: { workOrderId: agentWorkOrderId, actorUserId: workOrder.createdByUserId, eventType: 'PAYMENT_CONFIRMED', note: `Stripe confirmed payment ${event.id}; amount ${session.amount_total} ${session.currency}.` },
          });
        }
      } else {
        await prisma.agentWorkOrderEvent.create({
          data: { workOrderId: agentWorkOrderId, actorUserId: workOrder.createdByUserId, eventType: event.type === 'checkout.session.expired' ? 'CHECKOUT_EXPIRED' : 'PAYMENT_FAILED', note: `Stripe reported ${event.type}; no revenue was recognized.` },
        });
      }
      return res.json({ received: true });
    }
    if ([
      'checkout.session.completed',
      'checkout.session.async_payment_succeeded',
      'checkout.session.async_payment_failed',
      'checkout.session.expired',
    ].includes(event.type)) {
      const orderId = session.metadata?.orderId;
      if (!orderId) return res.status(400).json({ error: 'Checkout session is missing its order reference.' });

      const order = await prisma.order.findUnique({ where: { id: orderId } });
      if (!order) return res.status(404).json({ error: 'Order not found.' });

      if (session.mode !== 'payment' || session.client_reference_id !== orderId) {
        return res.status(400).json({ error: 'Stripe session does not match the order reference.' });
      }

      if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
        if (session.payment_status !== 'paid') return res.status(200).json({ received: true, pendingPayment: true });
        const paidAmountMatches = session.amount_total === order.totalCents;
        const currencyMatches = session.currency?.toLowerCase() === order.currency.toLowerCase();
        const buyerMatches = session.metadata?.buyerId === order.buyerId;
        const datasetMatches = session.metadata?.datasetId === order.datasetId;
        if (!paidAmountMatches || !currencyMatches || !buyerMatches || !datasetMatches) {
          console.error('Stripe session does not match stored order', { orderId, eventId: event.id });
          return res.status(400).json({ error: 'Stripe payment does not match the stored order.' });
        }
        const paymentIntentId = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null;
        await prisma.$transaction(async (tx) => {
          await tx.stripeWebhookEvent.create({ data: {
            stripeEventId: event.id, eventType: event.type, orderId,
            payloadDigest: createHash('sha256').update(rawBody).digest('hex'),
            processingStatus: 'PROCESSED', outcome: 'PAYMENT_CONFIRMED', processedAt: new Date(),
          } });
          await tx.order.updateMany({ where: { id: orderId, status: 'PENDING' }, data: { status: 'PAID', stripePaymentIntentId: paymentIntentId } });
          const room = await tx.buyerDealRoom.findUnique({ where: { orderId }, select: { id: true } });
          if (room) {
            await tx.buyerDealRoom.update({ where: { id: room.id }, data: {
              paymentStatus: 'PAID', paymentVerificationMethod: 'stripe_webhook', paymentVerifiedAt: new Date(),
            } });
            await tx.buyerDealRoomAuditEvent.create({ data: {
              dealRoomId: room.id, actorType: 'SYSTEM', actorId: null, eventType: 'PAYMENT_CONFIRMED', outcome: 'SUCCESS',
              metadata: { stripeEventId: event.id, paymentIntentId, amountCents: session.amount_total, currency: session.currency },
            } });
          }
        });
      } else {
        await prisma.$transaction(async (tx) => {
          await tx.stripeWebhookEvent.create({ data: {
            stripeEventId: event.id, eventType: event.type, orderId,
            payloadDigest: createHash('sha256').update(rawBody).digest('hex'),
            processingStatus: 'PROCESSED', outcome: 'PAYMENT_FAILED', processedAt: new Date(),
          } });
          await tx.order.updateMany({ where: { id: orderId, status: 'PENDING' }, data: { status: 'FAILED' } });
          const room = await tx.buyerDealRoom.findUnique({ where: { orderId }, select: { id: true } });
          if (room) await tx.buyerDealRoomAuditEvent.create({ data: {
            dealRoomId: room.id, actorType: 'SYSTEM', actorId: null, eventType: 'PAYMENT_FAILED', outcome: 'SUCCESS',
            metadata: { stripeEventId: event.id },
          } });
        });
      }
    }
    return res.json({ received: true });
  } catch (error) {
    const errorCode = error && typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code) : '';
    if (errorCode === 'P2002') return res.json({ received: true, duplicate: true });
    console.error('Stripe webhook processing failed', error);
    return res.status(500).json({ error: 'Webhook processing failed.' });
  }
});

// Payment overrides are admin-only, evidence-backed, and never waive the other four release checks.
app.post('/admin/buyer-deal-rooms/:id/payment-override', requireAuth, async (req, res) => {
  const user = (req as express.Request & { user?: User }).user;
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  if (user.role !== 'admin') return res.status(403).json({ error: 'Administrator access is required.' });
  const input = z.object({
    reason: z.string().trim().min(20).max(1000),
    evidenceRef: z.string().trim().min(5).max(500),
  }).safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: 'Provide an override reason and evidence reference.', details: input.error.flatten() });
  try {
    const room = await prisma.buyerDealRoom.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, paymentStatus: true, orderId: true, buyerId: true, datasetId: true, vendorId: true },
    });
    if (!room) return res.status(404).json({ error: 'Buyer Deal Room not found.' });
    if (room.paymentStatus !== 'PENDING') {
      return res.status(409).json({ error: 'Only a pending payment can receive an administrator override. Reversed payments cannot be overridden.' });
    }
    await prisma.$transaction(async (tx) => {
      const updated = await tx.buyerDealRoom.updateMany({
        where: { id: room.id, paymentStatus: 'PENDING' },
        data: {
          paymentStatus: 'OVERRIDDEN',
          paymentVerificationMethod: 'admin_override',
          paymentVerifiedAt: new Date(),
          adminOverrideReason: input.data.reason,
          adminOverrideEvidenceRef: input.data.evidenceRef,
        },
      });
      if (updated.count !== 1) throw new Error('Buyer Deal Room payment state changed; reload before retrying.');
      await tx.buyerDealRoomAuditEvent.create({
        data: {
          dealRoomId: room.id, actorType: 'ADMIN', actorId: user.id,
          eventType: 'PAYMENT_ADMIN_OVERRIDE', outcome: 'SUCCESS',
          metadata: {
            previousPaymentStatus: 'PENDING', newPaymentStatus: 'OVERRIDDEN',
            reason: input.data.reason, evidenceRef: input.data.evidenceRef,
            orderId: room.orderId, buyerId: room.buyerId, datasetId: room.datasetId, vendorId: room.vendorId,
          },
        },
      });
    });
    return res.json({
      dealRoomId: room.id, paymentStatus: 'OVERRIDDEN',
      note: 'The override satisfies only the payment condition. The remaining four release conditions still apply.',
    });
  } catch (error) {
    console.error('Buyer Deal Room payment override failed', error);
    return res.status(409).json({ error: 'Unable to apply the payment override. Reload the deal room and verify its current state.' });
  }
});

// A buyer can check the server-side order state after Stripe redirects back.
// This endpoint never marks an order paid; only the signed webhook can do that.
app.get('/orders/checkout-session/:sessionId', requireAuth, async (req, res) => {
  const user = (req as express.Request & { user?: User }).user;
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  const sessionId = String(req.params.sessionId || '');
  if (!/^cs_(live|test)_[A-Za-z0-9]+$/.test(sessionId)) {
    return res.status(400).json({ error: 'Invalid Checkout session reference.' });
  }
  const stripe = stripeClient();
  if (!stripe) return res.status(503).json({ error: 'Stripe is not configured on the server.' });
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const orderId = session.metadata?.orderId;
    if (session.mode !== 'payment' || session.metadata?.buyerId !== user.id || !orderId || session.client_reference_id !== orderId) {
      return res.status(404).json({ error: 'Checkout session not found for this account.' });
    }
    const order = await prisma.order.findFirst({
      where: { id: orderId, buyerId: user.id },
      select: { id: true, datasetId: true, status: true, totalCents: true, currency: true },
    });
    if (!order || session.metadata?.datasetId !== order.datasetId ||
        session.amount_total !== order.totalCents ||
        session.currency?.toLowerCase() !== order.currency.toLowerCase()) {
      return res.status(404).json({ error: 'Checkout session does not match this order.' });
    }
    return res.json({
      orderId: order.id,
      status: order.status.toLowerCase(),
      paymentStatus: session.payment_status,
      totalCents: order.totalCents,
      currency: order.currency,
    });
  } catch (error) {
    console.error('Stripe Checkout session lookup failed', error);
    return res.status(502).json({ error: 'Unable to verify Checkout status right now.' });
  }
});

// Dataset delivery is generated only from original records covered by the active source-rights adapter.
// Access requires this buyer's webhook-confirmed PAID order. TSV is spreadsheet-friendly, not native XLSX.
app.get('/orders/:id/download', requireAuth, async (req, res) => {
  const user = (req as express.Request & { user?: User }).user;
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  try {
    const order = await prisma.order.findFirst({
      where: { id: String(req.params.id), buyerId: user.id, status: 'PAID' },
      include: { dataset: true },
    });
    if (!order) return res.status(404).json({ error: 'A paid order for this account was not found.' });
    const dealRoomGate = await checkBuyerDealRoomRelease(prisma, {
      id: order.id, buyerId: order.buyerId, datasetId: order.datasetId,
      totalCents: order.totalCents, currency: order.currency, vendorId: order.dataset.sellerId,
    });
    if (!dealRoomGate.allowed) {
      return res.status(403).json({ error: 'Buyer Deal Room release requirements are not satisfied.', blockers: dealRoomGate.blockers });
    }
    const requestedFormat = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'csv';
    if (!['csv', 'json', 'ndjson', 'tsv'].includes(requestedFormat)) {
      return res.status(400).json({ error: 'Choose one of the supported download formats: csv, json, ndjson, or tsv.' });
    }
    if (order.dataset.status !== 'PUBLISHED' ||
        order.dataset.licenseType === 'RESTRICTED' ||
        !order.dataset.tags.includes('factory:v1') ||
        !order.dataset.tags.includes('license-review-status:seller_reviewed') ||
        !order.dataset.tags.some((tag) => tag.startsWith('license-review-evidence:'))) {
      return res.status(409).json({ error: 'This purchased listing is not approved for automated file delivery.' });
    }
    const recordIds = order.dataset.tags
      .filter((tag) => tag.startsWith('source-record-id:'))
      .map((tag) => tag.slice('source-record-id:'.length));
    if (recordIds.length === 0 || new Set(recordIds).size !== recordIds.length) {
      return res.status(409).json({ error: 'The purchased listing has no valid attached source records.' });
    }

    const sourceNames = order.dataset.tags
      .filter((tag) => tag.startsWith('source:'))
      .map((tag) => tag.slice('source:'.length));
    if (sourceNames.length !== 1 || !['nws_api_forecasts', 'worldbank_procurement'].includes(sourceNames[0]) ||
        sourceNames.some((source) => !isCommercialReuseApproved(source))) {
      return res.status(409).json({ error: 'Automated delivery supports only source-reviewed NWS forecasts or World Bank Procurement Notices records.' });
    }

    const deliverySource = sourceNames[0];
    const records = await prisma.supplierResearchRecord.findMany({
      where: { id: { in: recordIds }, source: deliverySource },
      orderBy: [{ retrievedAt: 'desc' }, { sourceRecordId: 'asc' }],
    });
    if (records.length !== recordIds.length || records.some((record) => !isApprovedCommercialSourceRecord(deliverySource, record))) {
      return res.status(409).json({ error: 'The complete approved source record set is not available for delivery. Contact the seller for assistance.' });
    }

    const headers = deliverySource === 'worldbank_procurement' ? [
      'notice_id', 'title', 'country', 'implementing_agency_if_supplied', 'notice_type',
      'description', 'published_at', 'submission_deadline_if_supplied', 'submission_deadline_time_if_supplied', 'source',
      'source_record_id', 'source_url', 'retrieved_at', 'attribution',
      'license', 'license_url', 'dataset_terms_url', 'changes_note', 'non_endorsement_notice',
    ] : [
      'location', 'latitude', 'longitude', 'forecastPeriod', 'startTime', 'endTime',
      'isDaytime', 'temperature', 'temperatureUnit', 'probabilityOfPrecipitation',
      'windSpeed', 'windDirection', 'description', 'detailedForecast', 'attribution',
      'sourceTermsUrl', 'source', 'sourceRecordId', 'sourceUrl', 'forecastUpdatedAt', 'retrievedAt',
      'nonEndorsementNotice',
    ];
    const rows = records.map((record) => {
      const payload = record.payload && typeof record.payload === 'object' && !Array.isArray(record.payload)
        ? record.payload as Record<string, unknown>
        : {};
      if (deliverySource === 'worldbank_procurement') {
        return [
          payload.id, payload.title, payload.country, payload.buyer, payload.noticeType,
          payload.description, payload.publishedAt, payload.deadline, payload.deadlineTime, 'The World Bank Procurement Notices dataset',
          record.sourceRecordId, record.sourceUrl, record.retrievedAt.toISOString(),
          payload.attribution ?? 'The World Bank: Procurement Notice dataset.',
          'Creative Commons Attribution 4.0 International (CC BY 4.0)',
          'https://creativecommons.org/licenses/by/4.0/',
          'https://www.worldbank.org/ext/en/legal/terms-conditions/datasets',
          'Normalized notice fields; missing source fields are left blank. Retrieval date is preserved.',
          'This is an independently prepared dataset, not an official World Bank product. The World Bank does not endorse it.',
        ];
      }
      return [
        payload.location, payload.latitude, payload.longitude, payload.title, payload.startTime, payload.endTime,
        payload.isDaytime, payload.temperature, payload.temperatureUnit, payload.probabilityOfPrecipitation,
        payload.windSpeed, payload.windDirection, payload.description, payload.detailedForecast,
        payload.attribution ?? 'Source: U.S. National Weather Service (NWS).',
        payload.sourceTermsUrl ?? 'https://www.weather.gov/disclaimer',
        record.source, record.sourceRecordId, record.sourceUrl, payload.forecastUpdatedAt,
        record.retrievedAt.toISOString(),
        'Not an official NWS product. NOAA/NWS does not endorse this dataset.',
      ];
    });
    const exportRecords = deliverySource === 'worldbank_procurement'
      ? records.map((record) => {
          const payload = record.payload && typeof record.payload === 'object' && !Array.isArray(record.payload)
            ? record.payload as Record<string, unknown> : {};
          return {
            id: payload.id, title: payload.title, country: payload.country, buyer: payload.buyer,
            noticeType: payload.noticeType, description: payload.description,
            publishedAt: payload.publishedAt, deadline: payload.deadline, deadlineTime: payload.deadlineTime,
            attribution: payload.attribution, license: 'CC BY 4.0',
            licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
            datasetTermsUrl: 'https://www.worldbank.org/ext/en/legal/terms-conditions/datasets',
            changesNote: 'Normalized notice fields; missing source fields are left blank. Retrieval date is preserved.',
            nonEndorsementNotice: 'This is an independently prepared dataset, not an official World Bank product. The World Bank does not endorse it.',
            _provenance: { source: record.source, sourceRecordId: record.sourceRecordId, sourceUrl: record.sourceUrl, retrievedAt: record.retrievedAt.toISOString() },
          };
        })
      : records.map((record) => ({
          ...(record.payload && typeof record.payload === 'object' && !Array.isArray(record.payload)
            ? record.payload as Record<string, unknown> : {}),
          _provenance: { source: record.source, sourceRecordId: record.sourceRecordId, sourceUrl: record.sourceUrl, retrievedAt: record.retrievedAt.toISOString() },
        }));
    const safeName = order.dataset.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'dataset';
    const delimitedCell = (value: unknown, delimiter: ',' | '\t') => {
      let text = value === null || value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value);
      if (/^[\s]*[=+\-@]/.test(text)) text = "'" + text;
      return /["\r\n]/.test(text) || text.includes(delimiter)
        ? `"${text.replace(/"/g, '""')}"`
        : text;
    };

    if (dealRoomGate.required && dealRoomGate.dealRoomId) {
      await prisma.buyerDealRoomAuditEvent.create({
        data: {
          dealRoomId: dealRoomGate.dealRoomId, actorType: 'BUYER', actorId: user.id,
          eventType: 'FILE_RELEASED', outcome: 'SUCCESS',
          metadata: { orderId: order.id, datasetId: order.datasetId, format: requestedFormat, recordCount: records.length },
        },
      });
    }
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}-${order.id}.${requestedFormat}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    if (requestedFormat === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(200).send(JSON.stringify({
        format: 'ai-data-marketplace.dataset.v1',
        exportedAt: new Date().toISOString(),
        product: {
          id: order.dataset.id,
          title: order.dataset.title,
          category: order.dataset.category,
          description: order.dataset.description,
          licenseType: order.dataset.licenseType,
        },
        attribution: 'Source: U.S. National Weather Service (NWS). Not an official NWS product. NOAA/NWS does not endorse this dataset.',
        records: exportRecords,
      }, null, 2));
    }
    if (requestedFormat === 'ndjson') {
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      return res.status(200).send(exportRecords.map((record) => JSON.stringify(record)).join('\n') + '\n');
    }
    if (requestedFormat === 'tsv') {
      res.setHeader('Content-Type', 'text/tab-separated-values; charset=utf-8');
      const lines = [
        headers.map((header) => delimitedCell(header, '\t')).join('\t'),
        ...rows.map((row) => row.map((value) => delimitedCell(value, '\t')).join('\t')),
      ];
      return res.status(200).send('\uFEFF' + lines.join('\r\n'));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    const csv = [
      headers.map((header) => delimitedCell(header, ',')).join(','),
      ...rows.map((row) => row.map((value) => delimitedCell(value, ',')).join(',')),
    ].join('\r\n');
    return res.status(200).send('\uFEFF' + csv);
  } catch (error) {
    console.error('Paid dataset download failed', error);
    return res.status(500).json({ error: 'Unable to prepare the purchased dataset download.' });
  }
});

// Public marketplace figures come from persisted database records only.
app.get('/marketplace/overview', async (_req, res) => {
  try {
    const [
      paidOrderValue,
      paidOrders,
      publishedDatasets,
      totalDatasets,
      supplierResearchRecords,
      latestSupplierRecord,
    ] = await Promise.all([
      prisma.order.aggregate({
        _sum: { totalCents: true },
        where: { AND: [{ status: 'PAID' }, nonDemoPaidOrderFilter] },
      }),
      prisma.order.count({ where: { AND: [{ status: 'PAID' }, nonDemoPaidOrderFilter] } }),
      prisma.dataset.count({ where: { AND: [{ status: 'PUBLISHED' }, nonDemoDatasetFilter] } }),
      prisma.dataset.count({ where: nonDemoDatasetFilter }),
      prisma.supplierResearchRecord.count(),
      prisma.supplierResearchRecord.findFirst({
        orderBy: { retrievedAt: 'desc' },
        select: { retrievedAt: true },
      }),
    ]);

    return res.json({
      source: 'database',
      updatedAt: new Date().toISOString(),
      // These are database records, not confirmation of a processed payment.
      paymentProcessingEnabled: process.env.STRIPE_CHECKOUT_ENABLED === 'true',
      snapshot: {
        recordedPaidOrderValueCents: Number(paidOrderValue._sum.totalCents ?? 0),
        paidOrders,
        publishedDatasets,
        totalDatasets,
        supplierResearchRecords,
        latestSupplierRetrievedAt: latestSupplierRecord?.retrievedAt.toISOString() ?? null,
      },
    });
  } catch (error) {
    console.error('Marketplace overview failed', error);
    return res.status(500).json({ error: 'Unable to load marketplace figures from the database.' });
  }
});

// Authenticated dashboard figures are scoped to the signed-in account, except for admins.
app.get('/dashboard/overview', requireAuth, async (req, res) => {
  const user = (req as express.Request & { user?: User }).user;
  if (!user) return res.status(401).json({ error: 'Authentication required.' });

  const isAdmin = user.role === 'admin';
  const isTestAccount = user.email.toLowerCase().endsWith('@local.test');
  const orderScope: any = isAdmin
    ? {}
    : user.role === 'seller'
      ? { dataset: { sellerId: user.id } }
      : { buyerId: user.id };
  const paidOrderWhere: any = {
    AND: [{ status: 'PAID' }, orderScope, nonDemoPaidOrderFilter],
  };

  const datasetScope: any = isAdmin
    ? {}
    : user.role === 'seller'
      ? { sellerId: user.id }
      : { status: 'PUBLISHED' };
  const datasetWhere: any = { AND: [datasetScope, nonDemoDatasetFilter] };

  const publishedDatasetScope: any = user.role === 'seller'
    ? { sellerId: user.id, status: 'PUBLISHED' }
    : { status: 'PUBLISHED' };
  const publishedDatasetWhere: any = {
    AND: [publishedDatasetScope, nonDemoDatasetFilter],
  };

  const payoutScope: any = isAdmin ? {} : { userId: user.id };
  const payoutWhere: any = {
    AND: [
      payoutScope,
      nonDemoPayoutFilter,
      { status: { in: ['REQUESTED', 'PROCESSING', 'APPROVED'] } },
    ],
  };

  try {
    const [
      wallet,
      totalDatasets,
      publishedDatasets,
      paidOrderValue,
      paidOrders,
      pendingPayouts,
      supplierResearchRecords,
      latestSupplierRecord,
      recentOrders,
      recentSupplierRecords,
      userCount,
    ] = await Promise.all([
      prisma.walletAccount.findUnique({ where: { userId: user.id } }),
      prisma.dataset.count({ where: datasetWhere }),
      prisma.dataset.count({ where: publishedDatasetWhere }),
      prisma.order.aggregate({ _sum: { totalCents: true }, where: paidOrderWhere }),
      prisma.order.count({ where: paidOrderWhere }),
      prisma.payout.count({ where: payoutWhere }),
      prisma.supplierResearchRecord.count(),
      prisma.supplierResearchRecord.findFirst({
        orderBy: { retrievedAt: 'desc' },
        select: { retrievedAt: true },
      }),
      prisma.order.findMany({
        where: paidOrderWhere,
        include: { dataset: { select: { title: true } } },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
      prisma.supplierResearchRecord.findMany({
        orderBy: { retrievedAt: 'desc' },
        select: {
          id: true,
          source: true,
          supplierName: true,
          awardAmount: true,
          sourceUrl: true,
          retrievedAt: true,
        },
        take: 5,
      }),
      isAdmin ? prisma.user.count({ where: nonDemoUserFilter }) : Promise.resolve(null),
    ]);

    return res.json({
      source: 'database',
      updatedAt: new Date().toISOString(),
      role: user.role,
      testAccount: isTestAccount,
      paymentProcessingEnabled: process.env.STRIPE_CHECKOUT_ENABLED === 'true',
      snapshot: {
        walletBalanceCents: isTestAccount ? 0 : (wallet?.balanceCents ?? 0),
        totalDatasets,
        publishedDatasets,
        recordedPaidOrderValueCents: Number(paidOrderValue._sum.totalCents ?? 0),
        paidOrders,
        pendingPayouts,
        supplierResearchRecords,
        latestSupplierRetrievedAt: latestSupplierRecord?.retrievedAt.toISOString() ?? null,
        userCount,
      },
      recentOrders: recentOrders.map((order) => ({
        id: order.id,
        datasetTitle: order.dataset.title,
        totalCents: order.totalCents,
        currency: order.currency,
        status: order.status.toLowerCase(),
        createdAt: order.createdAt.toISOString(),
      })),
      recentSupplierRecords: recentSupplierRecords.map((record) => ({
        id: record.id,
        source: record.source,
        supplierName: record.supplierName,
        awardAmount: record.awardAmount?.toString() ?? null,
        sourceUrl: record.sourceUrl,
        retrievedAt: record.retrievedAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('Dashboard overview failed', error);
    return res.status(500).json({ error: 'Unable to load live dashboard figures from the database.' });
  }
});

// Role-scoped dashboard detail endpoints use stored records; no local demo data is returned.
app.get('/dashboard/datasets', requireAuth, async (req, res) => {
  const user = (req as express.Request & { user?: User }).user;
  if (!user) return res.status(401).json({ error: 'Authentication required.' });

  const scope: any = user.role === 'admin'
    ? {}
    : user.role === 'seller'
      ? { sellerId: user.id }
      : { status: 'PUBLISHED' };
  try {
    const datasets = await prisma.dataset.findMany({
      where: { AND: [scope, nonDemoDatasetFilter] },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ datasets: datasets.map(serializeDataset) });
  } catch (error) {
    console.error('Dashboard datasets failed', error);
    return res.status(500).json({ error: 'Unable to load datasets from the database.' });
  }
});

app.get('/dashboard/orders', requireAuth, async (req, res) => {
  const user = (req as express.Request & { user?: User }).user;
  if (!user) return res.status(401).json({ error: 'Authentication required.' });

  const scope: any = user.role === 'admin'
    ? {}
    : user.role === 'seller'
      ? { dataset: { sellerId: user.id } }
      : { buyerId: user.id };
  try {
    const orders = await prisma.order.findMany({
      where: { AND: [scope, nonDemoOrderFilter] },
      include: { dataset: { select: { title: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return res.json({
      orders: orders.map((order) => ({
        id: order.id,
        datasetTitle: order.dataset.title,
        totalCents: order.totalCents,
        currency: order.currency,
        status: order.status.toLowerCase(),
        createdAt: order.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('Dashboard orders failed', error);
    return res.status(500).json({ error: 'Unable to load orders from the database.' });
  }
});

app.get('/dashboard/payouts', requireAuth, async (req, res) => {
  const user = (req as express.Request & { user?: User }).user;
  if (!user) return res.status(401).json({ error: 'Authentication required.' });

  const scope: any = user.role === 'admin' ? {} : { userId: user.id };
  try {
    const payouts = await prisma.payout.findMany({
      where: { AND: [scope, nonDemoPayoutFilter] },
      orderBy: { requestedAt: 'desc' },
      take: 100,
    });
    return res.json({ payouts: payouts.map(serializePayout) });
  } catch (error) {
    console.error('Dashboard payouts failed', error);
    return res.status(500).json({ error: 'Unable to load payout requests from the database.' });
  }
});

// Admin-only diagnostic: inspect the exact PostgreSQL role used by this API connection.
 // Never returns connection strings, credentials, or role names.
app.get('/admin/database-security-check', requireAuth, requireRole(['admin']), async (_req, res) => {
  try {
    const rows = await prisma.$queryRaw<Array<{
      isSuperuser: boolean;
      bypassRls: boolean;
      tableName: string;
      tableExists: boolean;
      rlsEnabled: boolean;
      forceRls: boolean;
      isTableOwner: boolean;
      canSelect: boolean;
      canInsert: boolean;
      canUpdate: boolean;
      canDelete: boolean;
    }>>`
      SELECT
        role.rolsuper AS "isSuperuser",
        role.rolbypassrls AS "bypassRls",
        requested.table_name AS "tableName",
        (table_info.oid IS NOT NULL) AS "tableExists",
        COALESCE(table_info.relrowsecurity, false) AS "rlsEnabled",
        COALESCE(table_info.relforcerowsecurity, false) AS "forceRls",
        COALESCE(table_info.relowner = role.oid, false) AS "isTableOwner",
        COALESCE(has_table_privilege(current_user, table_info.oid, 'SELECT'), false) AS "canSelect",
        COALESCE(has_table_privilege(current_user, table_info.oid, 'INSERT'), false) AS "canInsert",
        COALESCE(has_table_privilege(current_user, table_info.oid, 'UPDATE'), false) AS "canUpdate",
        COALESCE(has_table_privilege(current_user, table_info.oid, 'DELETE'), false) AS "canDelete"
      FROM pg_roles AS role
      CROSS JOIN (VALUES
        ('User'),
        ('WalletAccount'),
        ('Dataset'),
        ('Listing'),
        ('Order'),
        ('WalletTransaction'),
        ('SupplierResearchRecord'),
        ('Payout'),
        ('Lead'),
        ('LeadActivity')
      ) AS requested(table_name)
      LEFT JOIN pg_class AS table_info
        ON table_info.relname = requested.table_name
       AND table_info.relnamespace = 'public'::regnamespace
       AND table_info.relkind IN ('r', 'p')
      WHERE role.rolname = current_user
      ORDER BY requested.table_name
    `;

    const role = rows[0];
    const tableChecks = rows.map((table) => ({
      table: table.tableName,
      exists: table.tableExists,
      rlsEnabled: table.rlsEnabled,
      forceRls: table.forceRls,
      isTableOwner: table.isTableOwner,
      canSelect: table.canSelect,
      canInsert: table.canInsert,
      canUpdate: table.canUpdate,
      canDelete: table.canDelete,
      canOperateWithRls: table.tableExists && (
        role.isSuperuser ||
        role.bypassRls ||
        (table.isTableOwner && !table.forceRls)
      ),
    }));

    return res.json({
      source: 'current_api_database_connection',
      roleCanBypassRls: Boolean(role?.isSuperuser || role?.bypassRls),
      tables: tableChecks,
      note: 'Run this diagnostic using an administrator account. It does not reveal credentials or modify database state.',
    });
  } catch (error) {
    console.error('Database security diagnostic failed', error);
    return res.status(500).json({ error: 'Unable to inspect the API database connection permissions.' });
  }
});

app.get('/admin/overview', requireAuth, requireRole(['admin']), async (_req, res) => {
  const [
    datasets,
    orders,
    payouts,
    users,
    totalRevenue,
    activeOrders,
    pendingPayouts,
    platformLiquidity,
  ] = await Promise.all([
    prisma.dataset.findMany({ where: nonDemoDatasetFilter, orderBy: { createdAt: 'desc' } }),
    prisma.order.findMany({ where: nonDemoPaidOrderFilter, orderBy: { createdAt: 'desc' } }),
    prisma.payout.findMany({ where: nonDemoPayoutFilter, orderBy: { requestedAt: 'desc' } }),
    prisma.user.findMany({ where: nonDemoUserFilter, orderBy: { createdAt: 'desc' } }),
    prisma.order.aggregate({
      _sum: { totalCents: true },
      where: { AND: [{ status: 'PAID' }, nonDemoPaidOrderFilter] },
    }),
    prisma.order.count({ where: { AND: [{ status: 'PAID' }, nonDemoPaidOrderFilter] } }),
    prisma.payout.count({ where: { AND: [{ status: { in: ['REQUESTED', 'PROCESSING', 'APPROVED'] } }, nonDemoPayoutFilter] } }),
    prisma.walletAccount.aggregate({
      _sum: { balanceCents: true },
      where: { user: { isNot: { email: { endsWith: '@local.test' } } } },
    }),
  ]);

  return res.json({
    snapshot: {
      totalRevenueCents: Number(totalRevenue._sum.totalCents ?? 0),
      totalDatasets: datasets.length,
      activeOrders,
      pendingPayouts,
      platformLiquidityCents: Number(platformLiquidity._sum.balanceCents ?? 0),
      updatedAt: new Date().toISOString(),
    },
    datasets: datasets.map(serializeDataset),
    orders: orders.map((order) => ({
      id: order.id,
      buyerId: order.buyerId,
      datasetId: order.datasetId,
      totalCents: order.totalCents,
      currency: order.currency,
      status: order.status.toLowerCase(),
      createdAt: order.createdAt.toISOString(),
    })),
    payouts: payouts.map(serializePayout),
    users: users.map(({ passwordHash: _passwordHash, ...user }) => serializeUser(user as any)),
  });
});

Sentry.setupExpressErrorHandler(app);

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Unhandled API error', err);
  if (res.headersSent) return;
  res.status(500).json({ error: 'Internal server error.' });
});

export default app;

if (process.env.VERCEL !== '1') {
  app.listen(port, () => {
    console.log(`AI Data Marketplace API listening on http://localhost:${port}`);
  });
}
