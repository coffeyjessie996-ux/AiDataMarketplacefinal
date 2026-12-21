import type { PrismaClient } from '@prisma/client';

export const BUYER_RELEASE_GATE_KEYS = ['IDENTIFIED_PAYER', 'SIGNED_SCOPE', 'AGREED_FEE', 'ACCEPTANCE_CRITERIA', 'PAYMENT_STATUS'] as const;

type GateCheck = { gateKey: string; status: string; note: string; evidenceReference: string | null; checkedAt: Date };

export function getBuyerReleaseGateBlockers(deal: { deliveryAuthorizedAt: Date | null; gates: GateCheck[] }): string[] {
  const latest = new Map<string, GateCheck>();
  for (const check of [...deal.gates].sort((a, b) => a.checkedAt.getTime() - b.checkedAt.getTime())) latest.set(check.gateKey, check);
  const blockers: string[] = BUYER_RELEASE_GATE_KEYS.filter(key => {
    const check = latest.get(key);
    return !check || check.status !== 'PASS' || check.note.trim().length < 12 || (check.evidenceReference || '').trim().length < 6;
  });
  if (!deal.deliveryAuthorizedAt) blockers.push('DELIVERY_NOT_AUTHORIZED');
  return [...blockers];
}

export async function getOrderBuyerReleaseGate(prisma: PrismaClient, orderId: string) {
  const deal = await prisma.dealControlRecord.findUnique({ where: { orderId }, include: { order: { select: { status: true } }, gates: { orderBy: { checkedAt: 'asc' } } } });
  if (!deal) return null; // Existing legacy orders remain governed by their existing paid-order protections.
  const blockedGates = getBuyerReleaseGateBlockers(deal);
  if (!deal.order) blockedGates.push('ORDER_LINK_MISSING');
  else if (deal.order.status !== 'PAID') blockedGates.push('PAYMENT_NOT_CONFIRMED');
  return { dealId: deal.id, blockedGates };
}

export async function getDatasetBuyerReleaseGate(prisma: PrismaClient, buyerId: string, datasetId: string) {
  const linkedOrders = await prisma.order.findMany({
    where: { buyerId, datasetId, dealControlRecord: { isNot: null } },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  for (const order of linkedOrders) {
    const result = await getOrderBuyerReleaseGate(prisma, order.id);
    if (result && result.blockedGates.length) return { ...result, orderId: order.id };
  }
  return null;
}
