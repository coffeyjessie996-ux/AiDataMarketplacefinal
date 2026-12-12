import type { PrismaClient } from '@prisma/client';

export type DatasetProductGate = {
  allowed: boolean;
  reasons: string[];
  ownerAssigned: boolean;
  reviewRecorded: boolean;
  completenessMet: boolean | null;
  qualityMet: boolean | null;
  freshnessMet: boolean | null;
};

export async function getDatasetProductGate(prisma: PrismaClient, datasetId: string): Promise<DatasetProductGate> {
  const [profile, latestReview, governanceDecision] = await Promise.all([
    prisma.datasetProductProfile.findUnique({ where: { datasetId }, include: { owner: { select: { id: true, status: true } } } }),
    prisma.datasetProductEvent.findFirst({
      where: { datasetId, eventType: 'QUALITY_SLA_REVIEW' },
      orderBy: { createdAt: 'desc' },
      select: { evidence: true, createdAt: true },
    }),
    prisma.datasetGovernanceDecision.findFirst({ where: { datasetId }, orderBy: { createdAt: 'desc' }, select: { decision: true, scope: true, createdAt: true } }),
  ]);
  const reasons: string[] = [];
  if (!profile) reasons.push('Product ownership and SLA profile is missing.');
  if (profile && (!profile.owner || profile.owner.status !== 'ACTIVE')) reasons.push('An active product owner is not assigned.');
  if (!latestReview) reasons.push('No evidence-backed quality review is recorded.');
  if (!governanceDecision || governanceDecision.decision !== 'APPROVED' || governanceDecision.scope !== 'PUBLISH_AND_DELIVERY') reasons.push('No current governance approval explicitly covering publication and buyer delivery is recorded.');
  if (governanceDecision?.decision === 'APPROVED' && latestReview && governanceDecision.createdAt < latestReview.createdAt) {
    reasons.push('Governance approval predates the latest quality review and must be renewed.');
  }
  if (governanceDecision?.decision === 'APPROVED' && profile && governanceDecision.createdAt < profile.updatedAt) {
    reasons.push('Governance approval predates the latest product-profile change and must be renewed.');
  }
  const evidence = latestReview?.evidence && typeof latestReview.evidence === 'object' && !Array.isArray(latestReview.evidence)
    ? latestReview.evidence as Record<string, unknown> : {};
  const evidenceRefs = Array.isArray(evidence.evidenceRefs) ? evidence.evidenceRefs : [];
  const hasEvidenceRefs = evidenceRefs.length > 0 && evidenceRefs.every(ref => typeof ref === 'string' && ref.startsWith('https://'));
  if (latestReview && !hasEvidenceRefs) reasons.push('Latest quality review is missing verifiable HTTPS evidence references.');
  const completeness = typeof evidence.completenessPct === 'number' ? evidence.completenessPct : null;
  const quality = typeof evidence.qualityScore === 'number' ? evidence.qualityScore : null;
  const freshnessDate = typeof evidence.freshnessCheckedAt === 'string' ? new Date(evidence.freshnessCheckedAt) : null;
  const completenessMet = profile && completeness !== null ? completeness >= profile.completenessTargetPct : null;
  const qualityMet = profile && quality !== null ? quality >= profile.qualityTargetScore : null;
  const freshnessMet = profile && freshnessDate && !Number.isNaN(freshnessDate.getTime())
    ? Date.now() - freshnessDate.getTime() <= profile.freshnessSlaHours * 3600000 : null;
  if (profile && completenessMet === false) reasons.push('Latest completeness review is below its target.');
  if (profile && qualityMet === false) reasons.push('Latest quality review is below its target.');
  if (profile && freshnessMet === false) reasons.push('Latest freshness evidence is outside the configured SLA.');
  if (profile && latestReview && completenessMet === null) reasons.push('Latest review is missing a valid completeness measurement.');
  if (profile && latestReview && qualityMet === null) reasons.push('Latest review is missing a valid quality measurement.');
  if (profile && latestReview && freshnessMet === null) reasons.push('Latest review is missing valid freshness evidence.');
  return {
    allowed: reasons.length === 0,
    reasons,
    ownerAssigned: Boolean(profile?.owner && profile.owner.status === 'ACTIVE'),
    reviewRecorded: Boolean(latestReview),
    completenessMet,
    qualityMet,
    freshnessMet,
  };
}
