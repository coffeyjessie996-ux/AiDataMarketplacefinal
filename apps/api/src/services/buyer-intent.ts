export type BuyerIntentInput = {
  interest?: string | null;
  message?: string | null;
  budgetRange?: string | null;
};

export type BuyerIntentAssessment = {
  score: number;
  tier: 'HIGH' | 'MEDIUM' | 'LOW';
  status: 'HIGH_INTENT_REVIEW_REQUIRED' | 'POTENTIAL_INTENT_REVIEW_REQUIRED' | 'LOW_SIGNAL';
  signals: string[];
  scoredAt: string;
};

export function scoreBuyerIntent(input: BuyerIntentInput, now = new Date()): BuyerIntentAssessment {
  const message = (input.message || '').trim();
  const normalized = message.toLowerCase();
  const signals: string[] = [];
  let score = 0;

  if (input.interest?.trim()) {
    score += 10;
    signals.push('Selected a specific service or product interest');
  }
  if (/\\b(looking to buy|want to buy|purchase|procure|need a vendor|request(?:ing)? (?:a )?quote|quote for|hire a provider|seeking (?:a )?(?:vendor|provider|supplier)|budget approved|ready to start)\\b/i.test(message)) {
    score += 25;
    signals.push('Explicit buying, procurement, quote, or vendor-seeking language');
  }
  if (message.length >= 100) {
    score += 20;
    signals.push('Detailed project scope supplied');
  } else if (message.length >= 45) {
    score += 10;
    signals.push('Some project detail supplied');
  }
  if (/\\b(asap|immediately|urgent|this week|next week|within \\d+ days|by (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|deadline|due date|q[1-4])\\b/i.test(message)) {
    score += 15;
    signals.push('Timing or deadline mentioned');
  }
  const budget = (input.budgetRange || '').toLowerCase();
  if (budget && budget !== 'not-sure') {
    score += 15;
    signals.push('Budget range supplied');
  } else if (/\\b(\\$\\s?\\d[\\d,.]*|budget of|budget is|spend up to|allocated budget)\\b/i.test(message)) {
    score += 15;
    signals.push('Budget amount or allocation mentioned');
  }
  if (/\\b(records?|rows?|hours?|locations?|facilities|sites|files?|datasets?|monthly|per month|weekly|volume|quantity|api|csv|json|dashboard|report)\\b/i.test(message)) {
    score += 10;
    signals.push('Deliverable, format, quantity, or recurring volume described');
  }
  if (/\\b(rfp|rfq|solicitation|statement of work|sow|purchase order|contract|procurement)\\b/i.test(message)) {
    score += 5;
    signals.push('Procurement document or contracting process referenced');
  }

  score = Math.min(100, score);
  const tier = score >= 65 ? 'HIGH' : score >= 40 ? 'MEDIUM' : 'LOW';
  const status = score >= 65 ? 'HIGH_INTENT_REVIEW_REQUIRED'
    : score >= 40 ? 'POTENTIAL_INTENT_REVIEW_REQUIRED'
      : 'LOW_SIGNAL';

  if (signals.length === 0) signals.push('No explicit purchase or project signals beyond the selected interest');
  return { score, tier, status, signals, scoredAt: now.toISOString() };
}
