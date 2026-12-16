export type ScoutInput = {
  id: string; source: string; title: string; company: string; description: string;
  url: string; postedAt: string | null; compensation: string; type: string;
};
const themes: Array<{ category: string; terms: string[]; route: string; effort: 'low' | 'medium' | 'high' }> = [
  { category: 'Data labeling & AI evaluation', terms: ['data labeling', 'data annotation', 'ai trainer', 'llm', 'model evaluator', 'human feedback'], route: 'Apply for paid task work or qualify as a subcontractor', effort: 'medium' },
  { category: 'Research & business intelligence', terms: ['market research', 'web researcher', 'business intelligence', 'research analyst'], route: 'Sell a scoped research service or apply to the listing', effort: 'medium' },
  { category: 'Spreadsheet & operations support', terms: ['spreadsheet', 'excel', 'data entry', 'sap', 'inventory', 'scheduling'], route: 'Offer a fixed-scope spreadsheet / operations service', effort: 'low' },
  { category: 'Data engineering & analytics', terms: ['data analyst', 'data engineer', 'sql', 'etl', 'analytics'], route: 'Apply for a specialist contract', effort: 'high' },
  { category: 'Administrative support', terms: ['virtual assistant', 'transcription', 'administrative'], route: 'Apply for remote service work', effort: 'low' },
  { category: 'Government contracting', terms: ['solicitation', 'request for proposal', 'rfp', 'naics'], route: 'Check eligibility, registrations, set-aside and bid requirements', effort: 'high' },
  { category: 'Grant funding opportunities', terms: ['grant opportunity', 'grants.gov', 'grant funding', 'assistance listing'], route: 'Check applicant eligibility, matching requirements, deadlines and allowable costs', effort: 'high' },
  { category: 'Construction & infrastructure', terms: ['construction', 'infrastructure', 'civil works', 'road', 'bridge', 'building', 'facility upgrade'], route: 'Check tender scope, local licensing, bonding, delivery partners and bid eligibility', effort: 'high' },
  { category: 'Energy & utilities', terms: ['solar', 'renewable energy', 'electricity', 'power grid', 'battery storage', 'water utility', 'wastewater'], route: 'Check technical specifications, supplier eligibility and local delivery requirements', effort: 'high' },
  { category: 'Agriculture & food systems', terms: ['agriculture', 'farming', 'irrigation', 'food security', 'livestock', 'crop', 'agri'], route: 'Check geographic delivery, supplier capacity, product standards and buyer requirements', effort: 'high' },
  { category: 'Healthcare & life sciences', terms: ['healthcare', 'hospital', 'medical', 'health system', 'pharmaceutical', 'laboratory', 'public health'], route: 'Check regulated-service boundaries, privacy, certifications and procurement eligibility', effort: 'high' },
  { category: 'Transport & logistics', terms: ['transport', 'logistics', 'port', 'airport', 'warehouse', 'freight', 'railway', 'supply chain'], route: 'Check operating geography, capacity, insurance and subcontracting requirements', effort: 'high' },
  { category: 'Digital, data & technology', terms: ['software', 'information technology', 'data platform', 'cybersecurity', 'digital transformation', 'database', 'analytics', 'mapping'], route: 'Check technical deliverables, data rights, security requirements and capability fit', effort: 'medium' },
  { category: 'Education & workforce', terms: ['education', 'school', 'university', 'training', 'workforce development', 'skills development'], route: 'Check required qualifications, delivery format, local partners and eligibility', effort: 'medium' },
  { category: 'Manufacturing & industrial supply', terms: ['manufacturing', 'industrial equipment', 'machinery', 'factory', 'production line', 'industrial supply'], route: 'Check specifications, supplier authorizations, lead times and delivery geography', effort: 'high' },
];
export function classifyScoutItem(item: ScoutInput) {
  const text = `${item.title} ${item.description} ${item.company}`.toLowerCase();
  const matches = themes.filter(theme => theme.terms.some(term => text.includes(term)));
  const primary = matches[0];
  const score = Math.min(100, (primary ? 35 : 0) + (item.compensation !== 'Not disclosed' && item.compensation !== 'Contract value varies; see solicitation' ? 15 : 0) + (item.postedAt ? 10 : 0) + Math.min(30, Math.max(0, matches.length - 1) * 10));
  return {
    ...item, category: primary?.category ?? 'Other paid opportunities',
    monetizationRoute: primary?.route ?? 'Review source and define a service before pursuing',
    acquisitionEffort: primary?.effort ?? 'medium',
    signalScore: score,
    scoreLabel: 'heuristic opportunity-priority score; not a probability or profit forecast',
    evidence: { sourceUrl: item.url, source: item.source, postedAt: item.postedAt, compensation: item.compensation },
    economics: { status: 'not_established', note: 'No verified buyer price, delivery cost, fees, taxes, or supplier quote are available; profit and margin cannot be estimated yet.' },
  };
}
export function summarizeScoutItems(items: ScoutInput[]) {
  const classified = items.map(classifyScoutItem);
  const groups = new Map<string, typeof classified>();
  for (const item of classified) groups.set(item.category, [...(groups.get(item.category) ?? []), item]);
  return [...groups.entries()].map(([category, rows]) => ({
    category, listingCount: rows.length,
    repeatSignal: rows.length > 1 ? 'multiple listings in this scan; persistence over time not yet established' : 'single listing in this scan',
    acquisitionEffort: rows[0].acquisitionEffort,
    averagePriorityScore: Math.round(rows.reduce((sum, row) => sum + row.signalScore, 0) / rows.length),
    listings: rows.sort((a, b) => b.signalScore - a.signalScore).slice(0, 8),
  })).sort((a, b) => b.averagePriorityScore - a.averagePriorityScore);
}

import type { PrismaClient } from '@prisma/client';

export async function persistOpportunityScoutScan(
  prisma: PrismaClient,
  inputs: ScoutInput[],
  sourceCount: number,
) {
  const uniqueInputs = [...new Map(inputs.map((item) => [`${item.source.toLowerCase()}:${item.id}`, item])).values()];
  const now = new Date();
  const scanDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const existing = await prisma.opportunityScoutScan.findUnique({ where: { scanDay }, select: { id: true, status: true, recordsSaved: true } });
  if (existing?.status === 'COMPLETED') {
    return { scanId: existing.id, fetched: inputs.length, saved: existing.recordsSaved, sourceCount, alreadyCompleted: true };
  }
  const scan = existing
    ? await prisma.opportunityScoutScan.update({
        where: { id: existing.id },
        data: { status: 'RUNNING', sourceCount, recordsFetched: inputs.length, recordsSaved: 0, errorNote: null, startedAt: now, completedAt: null },
        select: { id: true },
      })
    : await prisma.opportunityScoutScan.create({
        data: { scanDay, status: 'RUNNING', sourceCount, recordsFetched: inputs.length },
        select: { id: true },
      });
  try {
    let saved = 0;
    await prisma.$transaction(async (tx) => {
      for (const input of uniqueInputs) {
        const classified = classifyScoutItem(input);
        const postedDate = input.postedAt ? new Date(input.postedAt) : null;
        const postedAt = postedDate && !Number.isNaN(postedDate.getTime()) ? postedDate : null;
        const sourceKey = `${input.source.toLowerCase()}:${input.id}`;
        const item = await tx.opportunityScoutItem.upsert({
          where: { sourceKey },
          create: {
            sourceKey, source: input.source, title: input.title.slice(0, 220),
            company: input.company.slice(0, 160), description: input.description.slice(0, 1200),
            sourceUrl: input.url, postedAt, compensation: input.compensation.slice(0, 160),
            category: classified.category, monetizationRoute: classified.monetizationRoute,
            acquisitionEffort: classified.acquisitionEffort, signalScore: classified.signalScore,
            rightsStatus: 'INTERNAL_RESEARCH_ONLY', firstSeenAt: new Date(), lastSeenAt: new Date(),
            observationCount: 1,
          },
          update: {
            title: input.title.slice(0, 220), company: input.company.slice(0, 160),
            description: input.description.slice(0, 1200), sourceUrl: input.url, postedAt,
            compensation: input.compensation.slice(0, 160), category: classified.category,
            monetizationRoute: classified.monetizationRoute, acquisitionEffort: classified.acquisitionEffort,
            signalScore: classified.signalScore, lastSeenAt: new Date(), observationCount: { increment: 1 },
          },
          select: { id: true },
        });
        await tx.opportunityScoutScanItem.create({
          data: { scanId: scan.id, itemId: item.id },
        });
        saved += 1;
      }
      await tx.opportunityScoutScan.update({
        where: { id: scan.id },
        data: { status: 'COMPLETED', recordsSaved: saved, completedAt: new Date() },
      });
    }, { maxWait: 10_000, timeout: 30_000 });
    return { scanId: scan.id, fetched: inputs.length, saved, sourceCount, alreadyCompleted: false };
  } catch (error) {
    await prisma.opportunityScoutScan.update({
      where: { id: scan.id },
      data: { status: 'FAILED', errorNote: 'Persistence failed; see server logs.', completedAt: new Date() },
    }).catch(() => undefined);
    throw error;
  }
}
