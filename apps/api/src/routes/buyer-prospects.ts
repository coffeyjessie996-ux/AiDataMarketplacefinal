import express from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthReq = express.Request & { user?: User };

const prospectInput = z.object({
  organizationName: z.string().trim().min(2).max(160),
  website: z.string().url().max(500),
  channel: z.enum(['DIRECT_BUYER', 'MICRO1_REFERRAL', 'HANDSHAKE_REFERRAL']),
  sourceUrl: z.string().url().max(1000),
  evidenceSummary: z.string().trim().min(40).max(5000),
  employeeCount: z.number().int().min(0).max(10000000).nullable().optional(),
  yearsOperating: z.number().int().min(0).max(500).nullable().optional(),
  hasRelevantData: z.boolean().default(false),
  buyerIntentEvidenceUrl: z.string().url().max(1000).nullable().optional(),
});
const reviewInput = z.object({
  reviewType: z.enum(['BUYER_INTENT', 'CONSENT']),
  decision: z.enum(['VERIFIED', 'REJECTED']),
  evidenceUrl: z.string().url().max(1000),
  note: z.string().trim().max(2000).default(''),
});

function parseNotes(notes: string | null | undefined): Record<string, any> {
  try {
    const value = JSON.parse(notes || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

function calculateFit(input: z.infer<typeof prospectInput>) {
  let score = 0;
  const reasons: string[] = [];
  if (input.channel === 'MICRO1_REFERRAL') {
    if ((input.employeeCount ?? -1) >= 30) { score += 35; reasons.push('Public evidence indicates 30+ employees'); }
    if (input.hasRelevantData) { score += 35; reasons.push('Relevant operational data assets indicated'); }
    if (input.evidenceSummary.length >= 80) { score += 15; reasons.push('Detailed public evidence supplied'); }
    if (input.sourceUrl) { score += 15; reasons.push('Source URL supplied'); }
  } else if (input.channel === 'HANDSHAKE_REFERRAL') {
    if ((input.employeeCount ?? -1) >= 20) { score += 30; reasons.push('Public evidence indicates 20+ employees'); }
    if ((input.yearsOperating ?? -1) >= 3) { score += 20; reasons.push('Public evidence indicates 3+ years operating'); }
    if (input.hasRelevantData) { score += 30; reasons.push('Relevant operational data assets indicated'); }
    if (input.evidenceSummary.length >= 80) { score += 10; reasons.push('Detailed public evidence supplied'); }
    if (input.sourceUrl) { score += 10; reasons.push('Source URL supplied'); }
  } else {
    if (input.buyerIntentEvidenceUrl) { score += 50; reasons.push('Buyer-demand evidence URL supplied; human verification still required'); }
    if (input.hasRelevantData) { score += 20; reasons.push('Potential data/service fit indicated'); }
    if (input.evidenceSummary.length >= 80) { score += 15; reasons.push('Detailed public evidence supplied'); }
    if (input.sourceUrl) { score += 15; reasons.push('Source URL supplied'); }
  }
  const qualificationStatus = score >= 75 ? 'STRONG_RESEARCH_MATCH' : score >= 45 ? 'POSSIBLE_MATCH' : 'INSUFFICIENT_EVIDENCE';
  return { score: Math.min(100, score), qualificationStatus, reasons };
}

export function createBuyerProspectsRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();
  router.use(auth);
  router.use((req, res, next) => {
    const user = (req as AuthReq).user;
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
    return next();
  });

  router.get('/', async (_req, res) => {
    try {
      const leads = await prisma.lead.findMany({
        where: { source: 'buyer_prospect_research' },
        orderBy: [{ score: 'desc' }, { updatedAt: 'desc' }],
        take: 250,
      });
      const prospects: Array<Record<string, any>> = leads.map(lead => ({
        id: lead.id,
        organizationName: lead.companyName,
        website: lead.website,
        sourceUrl: parseNotes(lead.notes).sourceUrl || lead.website,
        evidenceSummary: lead.description || '',
        score: lead.score,
        stage: lead.stage,
        createdAt: lead.createdAt,
        updatedAt: lead.updatedAt,
        ...parseNotes(lead.notes),
      }));
      return res.json({
        source: 'live_database',
        prospects,
        counts: {
          total: prospects.length,
          strongResearchMatches: prospects.filter(item => item.qualificationStatus === 'STRONG_RESEARCH_MATCH').length,
          buyerIntentVerified: prospects.filter(item => item.buyerIntentStatus === 'VERIFIED').length,
          consentVerified: prospects.filter(item => item.consentStatus === 'VERIFIED').length,
          contactable: prospects.filter(item => item.buyerIntentStatus === 'VERIFIED' && item.consentStatus === 'VERIFIED').length,
        },
        policy: 'Research match is not buyer intent. Buyer intent is not consent. No contact, outreach, work order, proposal submission, or revenue is created by this queue.',
      });
    } catch (error) {
      console.error('Buyer prospect list failed', error);
      return res.status(500).json({ error: 'Unable to load buyer prospects.' });
    }
  });

  router.post('/', async (req, res) => {
    const parsed = prospectInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid prospect evidence.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    const input = parsed.data;
    const fit = calculateFit(input);
    const sourceKey = 'buyer-prospect:' + createHash('sha256').update(input.sourceUrl.trim().toLowerCase()).digest('hex');
    const notes = {
      channel: input.channel,
      sourceUrl: input.sourceUrl,
      employeeCount: input.employeeCount ?? null,
      yearsOperating: input.yearsOperating ?? null,
      hasRelevantData: input.hasRelevantData,
      qualificationStatus: fit.qualificationStatus,
      qualificationReasons: fit.reasons,
      buyerIntentStatus: input.buyerIntentEvidenceUrl ? 'EVIDENCE_REVIEW_REQUIRED' : 'NOT_VERIFIED',
      buyerIntentEvidenceUrl: input.buyerIntentEvidenceUrl || null,
      consentStatus: 'NOT_GRANTED',
      consentEvidenceUrl: null,
      lastEvidenceReviewAt: new Date().toISOString(),
      externalContactAllowed: false,
    };
    try {
      const lead = await prisma.lead.upsert({
        where: { sourceKey },
        create: {
          ownerId: user.id, source: 'buyer_prospect_research', sourceRecordId: sourceKey, sourceKey,
          companyName: input.organizationName, website: input.website, description: input.evidenceSummary,
          score: fit.score, stage: 'NEW', notes: JSON.stringify(notes),
        },
        update: {
          companyName: input.organizationName, website: input.website, description: input.evidenceSummary,
          score: fit.score, notes: JSON.stringify(notes),
        },
      });
      return res.status(201).json({ prospect: { id: lead.id, organizationName: lead.companyName, score: lead.score, ...notes }, fit });
    } catch (error) {
      console.error('Buyer prospect save failed', error);
      return res.status(500).json({ error: 'Unable to save buyer prospect.' });
    }
  });

  router.post('/:id/review', async (req, res) => {
    const parsed = reviewInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid review evidence.', details: parsed.error.flatten() });
    const user = (req as AuthReq).user!;
    try {
      const lead = await prisma.lead.findFirst({ where: { id: req.params.id, source: 'buyer_prospect_research' } });
      if (!lead) return res.status(404).json({ error: 'Buyer prospect not found.' });
      const notes = parseNotes(lead.notes);
      if (parsed.data.reviewType === 'BUYER_INTENT') {
        notes.buyerIntentStatus = parsed.data.decision;
        notes.buyerIntentEvidenceUrl = parsed.data.evidenceUrl;
        notes.buyerIntentReviewedBy = user.id;
        notes.buyerIntentReviewedAt = new Date().toISOString();
      } else {
        notes.consentStatus = parsed.data.decision;
        notes.consentEvidenceUrl = parsed.data.evidenceUrl;
        notes.consentReviewedBy = user.id;
        notes.consentReviewedAt = new Date().toISOString();
        notes.externalContactAllowed = parsed.data.decision === 'VERIFIED' && notes.buyerIntentStatus === 'VERIFIED';
      }
      notes.externalContactAllowed = notes.buyerIntentStatus === 'VERIFIED' && notes.consentStatus === 'VERIFIED';
      notes.lastReviewNote = parsed.data.note;
      const updated = await prisma.lead.update({ where: { id: lead.id }, data: { notes: JSON.stringify(notes) } });
      return res.json({ prospect: { id: updated.id, organizationName: updated.companyName, ...notes } });
    } catch (error) {
      console.error('Buyer prospect review failed', error);
      return res.status(500).json({ error: 'Unable to save prospect review.' });
    }
  });

  return router;
}
