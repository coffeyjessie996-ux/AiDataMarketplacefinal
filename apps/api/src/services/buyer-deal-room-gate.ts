import type { PrismaClient } from '@prisma/client';

type ReleaseOrder = {
  id: string;
  buyerId: string;
  datasetId: string;
  totalCents: number;
  currency: string;
  vendorId: string;
};

/**
 * Legacy orders without a BuyerDealRoom retain their existing entitlement rules.
 * Once a room exists, every commercial check is fail-closed and evaluated server-side.
 * An administrator payment override satisfies only the payment check; it cannot waive
 * payer identity, signed scope, agreed fee, or acceptance criteria.
 */
export async function checkBuyerDealRoomRelease(
  prisma: Pick<PrismaClient, 'buyerDealRoom'>,
  order: ReleaseOrder,
): Promise<{ allowed: boolean; required: boolean; blockers: string[]; dealRoomId?: string }> {
  const room = await prisma.buyerDealRoom.findUnique({
    where: { orderId: order.id },
    select: {
      id: true, buyerId: true, datasetId: true, vendorId: true,
      payerStatus: true, payerName: true, payerEmail: true,
      scopeStatus: true, signedScopeReference: true, signedScopeVersion: true,
      signedScopeSignerName: true, signedScopeSignedAt: true,
      agreedFeeCents: true, currency: true,
      acceptanceStatus: true, acceptanceCriteria: true,
      paymentStatus: true, paymentVerifiedAt: true,
      adminOverrideReason: true, adminOverrideEvidenceRef: true,
    },
  });

  if (!room) return { allowed: true, required: false, blockers: [] };

  const blockers: string[] = [];
  if (room.buyerId !== order.buyerId || room.datasetId !== order.datasetId || room.vendorId !== order.vendorId) {
    blockers.push('Deal room parties or dataset do not match the order.');
  }
  if (!['IDENTIFIED', 'VERIFIED'].includes(room.payerStatus) ||
      !room.payerName?.trim() || !room.payerEmail?.trim()) {
    blockers.push('Identified payer is incomplete.');
  }
  if (room.scopeStatus !== 'SIGNED' || !room.signedScopeReference?.trim() ||
      !room.signedScopeVersion || !room.signedScopeSignerName?.trim() || !room.signedScopeSignedAt) {
    blockers.push('Signed scope is missing or incomplete.');
  }
  if (room.agreedFeeCents !== order.totalCents ||
      room.currency.toLowerCase() !== order.currency.toLowerCase()) {
    blockers.push('Agreed fee does not match the order amount and currency.');
  }
  if (room.acceptanceStatus !== 'APPROVED' || !room.acceptanceCriteria?.trim()) {
    blockers.push('Acceptance criteria have not been approved.');
  }
  const paid = room.paymentStatus === 'PAID' && Boolean(room.paymentVerifiedAt);
  const overridden = room.paymentStatus === 'OVERRIDDEN' &&
    Boolean(room.adminOverrideReason?.trim()) && Boolean(room.adminOverrideEvidenceRef?.trim());
  if (!paid && !overridden) blockers.push('Payment is not verified or supported by a documented administrator override.');

  return { allowed: blockers.length === 0, required: true, blockers, dealRoomId: room.id };
}
