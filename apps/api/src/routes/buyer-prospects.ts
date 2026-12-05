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

const scoutInput = z.object({ limit: z.number().int().min(1).max(3).default(3) });
const httpsUrl = (maxLength = 1000) => z.string().url().max(maxLength).refine(value => {
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}, 'Evidence URLs must use HTTPS.');

const webResearchSchema = z.object({
  organizationName: z.string().trim().min(2).max(160).nullable(),
  website: httpsUrl(500).nullable(),
  employeeCount: z.number(ֻǱ˞