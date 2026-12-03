import express from 'express';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };
const httpUrl = z.string().url().refine((value) => value.startsWith('https://'), 'Use an HTTPS evidence URL.');
const cents = z.number().int().min(0).max(100_000_000);

function adminOnly(req: express.Request, res: express.Response) {
  const user = (req as AuthReq).user;
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return false;
  }
  if (user.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required.' });
    return false;
  }
  return true;
}

function calculateEconomics(input: {
  supplierCostCents: number; shippingCostCents: number; sellingPriceCents: number;
  marketingCostCents: number; paymentFixedFeeCents: number; platformFeeBps: number;
  paymentFeeBps: number; refundReserveBps: number; taxReserveBps: number;
}) {
  const variableReserveBps = input.platformFeeBps + input.paymentFeeBps + input.refundReserveBps + input.taxReserveBps;
  const variableCosts = Math.round(input.sellingPriceCents * variableReserveBps / 10_000);
  const estimatedNetCents = input.sellingPriceCents - input.supplierCostCents - input.shippingCostCents
    - input.marketingCostCents - input.paymentFixedFeeCents - variableCosts;
  const estimatedMarginBps = input.sellingPriceCents > 0
    ? Math.round(estimatedNetCents * 10_000 / input.sellingPriceCents) : 0;
  return { estimatedNetCents, estimatedMarginBps, variableCosts };
}

export function createDropshippingRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();
  router.use(auth);

  // Read-only Printful connection check. This endpoint never creates products or orders.
  router.get('/printful/status', async (req, res) => {
    if (!adminOnly(req, res)) return;
    const apiToken = process.env.PRINTFUL_API_TOKEN;
    if (!apiToken) return res.status(503).json({ connected: false, error: 'Printful token is not configured for this environment.' });
    try {
      const response = await fetch('https://api.printful.com/store/products?limit=1', {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiToken}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
        cache: 'no-store',
      });
      if (!response.ok) {
        const status = response.status;
        return res.status(status === 401 || status === 403 ? 502 : 503).json({
          connected: false,
          error: status === 401 || status === 403
            ? 'Printful rejected the token or its store product read permission.'
            : 'Printful could not complete the read-only connection check.',
        });
      }
      const payload = await response.json() as {
        result?: unknown[];
        paging?: { total?: number };
      };
      return res.json({
        connected: true,
        source: 'printful_live_api',
        storeProductCount: Number.isFinite(payload.paging?.total) ? payload.paging?.total : null,
        sampleCount: Array.isArray(payload.result) ? payload.result.length : 0,
        checkedAt: new Date().toISOString(),
        permissionsUsed: ['sync_products/read'],
        actionsEnabled: { createProducts: false, createOrders: false, fulfillment: false },
      });
    } catch (error) {
      console.error('Printful read-only connection check failed', error);
      return res.status(503).json({ connected: false, error: 'Printful connection timed out or could not be reached.' });
    }
  });

  // Public Printful catalog reads only. The catalog is public; the private token is never sent to this endpoint.
  router.get('/printful/catalog', async (req, res) => {
    if (!adminOnly(req, res)) return;
    try {
      const catalogResponse = await fetch('https://api.printful.com/products', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(12000),
        cache: 'no-store',
      });
      if (!catalogResponse.ok) {
        return res.status(503).json({ error: 'Printful catalog is temporarily unavailable.' });
      }
      const catalogPayload = await catalogResponse.json() as {
        result?: Array<{ id?: number; title?: string; type_name?: string; brand?: string; model?: string; image?: string; variant_count?: number; currency?: string; is_discontinued?: boolean; avg_fulfillment_time?: number }>;
      };
      const listed = Array.isArray(catalogPayload.result) ? catalogPayload.result : [];
      // Bound enrichment to 12 product-detail reads so one dashboard refresh stays below
      // Printful's unauthenticated Catalog API rate limit.
      const selected = listed.filter((p) => Number.isInteger(p.id) && !p.is_discontinued).slice(0, 12);
      const enriched = await Promise.all(selected.map(async (item) => {
        try {
          const detailResponse = await fetch(`https://api.printful.com/products/${item.id}`, {
            method: 'GET',
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(10000),
            cache: 'no-store',
          });
          if (!detailResponse.ok) return { ...item, variants: [] as Array<{ id: number; name: string; price: string; size?: string; color?: string; in_stock?: boolean }> };
          const detail = await detailResponse.json() as {
            result?: { variants?: Array<{ id?: number; name?: string; price?: string; size?: string; color?: string; in_stock?: boolean }> };
          };
          const variants = Array.isArray(detail.result?.variants) ? detail.result.variants : [];
          return {
            id: item.id,
            title: item.title || 'Untitled Printful product',
            type: item.type_name || 'Uncategorized',
            brand: item.brand || null,
            model: item.model || null,
            image: item.image || null,
            currency: item.currency || null,
            variantCount: item.variant_count ?? variants.length,
            averageFulfillmentDays: item.avg_fulfillment_time ?? null,
            variants: variants.slice(0, 4).map((variant) => ({
              id: variant.id,
              name: variant.name || 'Variant',
              price: variant.price ?? null,
              size: variant.size || null,
              color: variant.color || null,
              inStock: variant.in_stock ?? null,
            })).filter((variant) => Number.isInteger(variant.id)),
          };
        } catch {
          return {
            id: item.id,
            title: item.title || 'Untitled Printful product',
            type: item.type_name || 'Uncategorized',
            brand: item.brand || null,
            model: item.model || null,
            image: item.image || null,
            currency: item.currency || null,
            variantCount: item.variant_count ?? 0,
            averageFulfillmentDays: item.avg_fulfillment_time ?? null,
            variants: [],
          };
        }
      }));
      return res.json({
        source: 'printful_public_catalog',
        fetchedAt: new Date().toISOString(),
        returnedProducts: enriched.length,
        totalCatalogProducts: listed.length,
        products: enriched,
        limitations: [
          'Catalog prices are Printful list prices and may not include account discounts.',
          'Displayed variant prices exclude shipping, taxes, and any additional print placements or options.',
          'Demand is not inferred from catalog availability; products require separate market-demand evidence.',
        ],
        actionsEnabled: { createProducts: false, createOrders: false, fulfillment: false },
      });
    } catch (error) {
      console.error('Printful catalog read failed', error);
      return res.status(503).json({ error: 'Printful catalog could not be reached.' });
    }
  });

  router.get('/overview', async (req, res) => {
    if (!adminOnly(req, res)) return;
    try {
      const [suppliers, products, approved, verifiedSuppliers, margin] = await Promise.all([
        prisma.dropshipSupplier.count(),
        prisma.dropshipProductCandidate.count(),
        prisma.dropshipProductCandidate.count({ where: { reviewStatus: 'APPROVED_FOR_MANUAL_LISTING' } }),
        prisma.dropshipSupplier.count({ where: { verificationStatus: 'VERIFIED', resaleRightsStatus: 'CONFIRMED' } }),
        prisma.dropshipProductCandidate.aggregate({ _avg: { estimatedMarginBps: true } }),
      ]);
      return res.json({
        source: 'live_database',
        suppliers,
        products,
        approvedForManualListing: approved,
        verifiedSuppliers,
        averageEstimatedMarginBps: margin._avg.estimatedMarginBps ?? null,
        automation: { inventorySync: 'NOT_CONNECTED', orderRouting: 'NOT_ENABLED', payments: 'NOT_CONNECTED' },
      });
    } catch (error) {
      console.error('Dropshipping overview failed', error);
      return res.status(500).json({ error: 'Unable to load dropshipping records.' });
    }
  });

  router.get('/suppliers', async (req, res) => {
    if (!adminOnly(req, res)) return;
    try {
      const suppliers = await prisma.dropshipSupplier.findMany({
        orderBy: { createdAt: 'desc' }, take: 100,
        include: { _count: { select: { products: true } } },
      });
      return res.json({ suppliers });
    } catch (error) {
      console.error('Dropshipping suppliers query failed', error);
      return res.status(500).json({ error: 'Unable to load suppliers.' });
    }
  });

  router.post('/suppliers', async (req, res) => {
    if (!adminOnly(req, res)) return;
    const schema = z.object({
      name: z.string().trim().min(2).max(160),
      website: httpUrl,
      contactEmail: z.string().email().max(254).optional().or(z.literal('')),
      termsUrl: httpUrl.optional().or(z.literal('')),
      fulfillmentRegions: z.array(z.string().trim().min(2).max(80)).max(30).default([]),
      shippingDaysMin: z.number().int().min(0).max(180).nullable().optional(),
      shippingDaysMax: z.number().int().min(0).max(180).nullable().optional(),
      returnPolicy: z.string().max(2000).default(''),
      notes: z.string().max(2000).default(''),
    }).refine((value) => value.shippingDaysMin == null || value.shippingDaysMax == null || value.shippingDaysMin <= value.shippingDaysMax, {
      message: 'Minimum shipping days cannot exceed maximum shipping days.',
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid supplier details.', details: parsed.error.flatten() });
    try {
      const { notes, ...supplierData } = parsed.data;
      const supplier = await prisma.dropshipSupplier.create({
        data: {
          ...supplierData,
          contactEmail: supplierData.contactEmail || null,
          termsUrl: supplierData.termsUrl || null,
          evidenceNote: notes,
        },
      });
      return res.status(201).json({ supplier });
    } catch (error) {
      console.error('Dropshipping supplier create failed', error);
      return res.status(500).json({ error: 'Unable to save supplier.' });
    }
  });

  router.patch('/suppliers/:id/review', async (req, res) => {
    if (!adminOnly(req, res)) return;
    const schema = z.object({
      verificationStatus: z.enum(['UNVERIFIED', 'VERIFIED', 'REJECTED']),
      resaleRightsStatus: z.enum(['UNCONFIRMED', 'CONFIRMED', 'REJECTED']),
      termsUrl: httpUrl,
      evidenceNote: z.string().trim().min(30).max(4000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide the supplier terms URL and at least 30 characters of review evidence.', details: parsed.error.flatten() });
    if ((parsed.data.verificationStatus === 'VERIFIED' || parsed.data.resaleRightsStatus === 'CONFIRMED') && !parsed.data.evidenceNote.toLowerCase().match(/(resell|resale|authorized|authorised|dropship|drop-ship|permission|agreement|terms)/)) {
      return res.status(400).json({ error: 'Evidence note must explain the documented resale or dropshipping permission.' });
    }
    try {
      const supplier = await prisma.dropshipSupplier.update({
        where: { id: req.params.id },
        data: {
          verificationStatus: parsed.data.verificationStatus,
          resaleRightsStatus: parsed.data.resaleRightsStatus,
          termsUrl: parsed.data.termsUrl,
          evidenceNote: parsed.data.evidenceNote,
          verifiedAt: parsed.data.verificationStatus === 'VERIFIED' && parsed.data.resaleRightsStatus === 'CONFIRMED' ? new Date() : null,
        },
      });
      return res.json({ supplier });
    } catch (error) {
      console.error('Dropshipping supplier review failed', error);
      return res.status(404).json({ error: 'Supplier not found or could not be updated.' });
    }
  });

  router.get('/products', async (req, res) => {
    if (!adminOnly(req, res)) return;
    try {
      const products = await prisma.dropshipProductCandidate.findMany({
        orderBy: { createdAt: 'desc' }, take: 100,
        include: { supplier: { select: { id: true, name: true, verificationStatus: true, resaleRightsStatus: true } } },
      });
      return res.json({ products });
    } catch (error) {
      console.error('Dropshipping product query failed', error);
      return res.status(500).json({ error: 'Unable to load product candidates.' });
    }
  });

  router.post('/products', async (req, res) => {
    if (!adminOnly(req, res)) return;
    const schema = z.object({
      supplierId: z.string().min(1),
      title: z.string().trim().min(3).max(180),
      description: z.string().max(4000).default(''),
      sourceUrl: httpUrl,
      demandEvidenceUrl: httpUrl.optional().or(z.literal('')),
      supplierCostCents: cents,
      shippingCostCents: cents,
      sellingPriceCents: z.number().int().min(1).max(100_000_000),
      marketingCostCents: cents.default(0),
      paymentFixedFeeCents: cents.default(30),
      platformFeeBps: z.number().int().min(0).max(3000).default(0),
      paymentFeeBps: z.number().int().min(0).max(1500).default(290),
      refundReserveBps: z.number().int().min(0).max(5000).default(300),
      taxReserveBps: z.number().int().min(0).max(3000).default(0),
      notes: z.string().max(3000).default(''),
    }).refine((value) => value.sellingPriceCents > value.supplierCostCents + value.shippingCostCents, {
      message: 'Selling price must exceed supplier and shipping costs.',
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid product candidate.', details: parsed.error.flatten() });
    try {
      const supplier = await prisma.dropshipSupplier.findUnique({ where: { id: parsed.data.supplierId } });
      if (!supplier) return res.status(404).json({ error: 'Select an existing supplier first.' });
      const economics = calculateEconomics(parsed.data);
      const { variableCosts, ...storedEconomics } = economics;
      const product = await prisma.dropshipProductCandidate.create({
        data: {
          ...parsed.data,
          demandEvidenceUrl: parsed.data.demandEvidenceUrl || null,
          ...storedEconomics,
          rightsStatus: supplier.resaleRightsStatus,
          reviewStatus: 'REVIEW_REQUIRED',
        },
        include: { supplier: { select: { id: true, name: true, verificationStatus: true, resaleRightsStatus: true } } },
      });
      return res.status(201).json({ product, economics });
    } catch (error) {
      console.error('Dropshipping product create failed', error);
      return res.status(500).json({ error: 'Unable to save product candidate.' });
    }
  });

  router.post('/products/:id/approve-for-manual-listing', async (req, res) => {
    if (!adminOnly(req, res)) return;
    const evidence = z.object({ reviewNote: z.string().trim().min(30).max(4000) }).safeParse(req.body);
    if (!evidence.success) return res.status(400).json({ error: 'A detailed review note is required.' });
    try {
      const product = await prisma.dropshipProductCandidate.findUnique({
        where: { id: req.params.id }, include: { supplier: true },
      });
      if (!product) return res.status(404).json({ error: 'Product candidate not found.' });
      if (product.supplier.verificationStatus !== 'VERIFIED' || product.supplier.resaleRightsStatus !== 'CONFIRMED') {
        return res.status(409).json({ error: 'Supplier identity and resale/dropshipping rights must both be verified first.' });
      }
      if (!product.demandEvidenceUrl) return res.status(409).json({ error: 'Add a demand evidence URL before approval.' });
      const updated = await prisma.dropshipProductCandidate.update({
        where: { id: product.id },
        data: { reviewStatus: 'APPROVED_FOR_MANUAL_LISTING', rightsStatus: 'CONFIRMED', notes: [product.notes, evidence.data.reviewNote].filter(Boolean).join('\n\n') },
      });
      return res.json({ product: updated, note: 'Approved for a separate manual listing step only. No storefront listing, customer charge, supplier order, or payment was created.' });
    } catch (error) {
      console.error('Dropshipping product approval failed', error);
      return res.status(500).json({ error: 'Unable to approve product candidate.' });
    }
  });

  return router;
}
