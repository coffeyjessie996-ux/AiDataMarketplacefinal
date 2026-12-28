import express from 'express';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { User } from '../types';

type AuthRequest = express.Request & { user?: User };
const BUYER_RELEASE_GATE_KEYS = [
  'IDENTIFIED_PAYER', 'SIGNED_SCOPE', 'AGREED_FEE', 'ACCEPTANCE_CRITERIA', 'PAYMENT_STATUS',
] as const;
const GATE_KEYS = [
  'OPPORTUNITY_VERIFICATION', 'BUYER_DELIVERY_QUALIFICATION', 'COMMERCIAL_APPROVAL',
  'CONTRACT_PAYMENT_READINESS', 'DELIVERY_PLAN', 'DELIVERY_ACCEPTANCE',
  'INVOICE_COLLECTION', 'CLOSEOUT_PROFITABILITY', ...BUYER_RELEASE_GATE_KEYS,
] as const;
const PRE_DELIVERY_GATES = BUYER_RELEASE_GATE_KEYS;
const GATE_STATUSES = ['PASS', 'FAIL', 'CONDITIONAL'] as const;
const EVENT_TYPES = ['INVOICE_ISSUED', 'PAYMENT_RECEIVED', 'COST_INCURRED', 'REFUND'] as const;

function latestGateMap(gates: Array<{ gateKey: string; status: string; ownerName: string; note: string; evidenceReference: string | null; checkedAt: Date }>) {
  const result: Record<string, { status: string; ownerName: string; note: string; evidenceReference: string | null; checkedAt: string }> = {};
  for (const gate of [...gates].sort((a, b) => a.checkedAt.getTime() - b.checkedAt.getTime())) {
    result[gate.gateKey] = { status: gate.status, ownerName: gate.ownerName, note: gate.note, evidenceReference: gate.evidenceReference, checkedAt: gate.checkedAt.toISOString() };
  }
  return result;
}

export function createDealControlRouter(prisma: PrismaClient, auth: express.RequestHandler) {
  const router = express.Router();
  router.use(auth);
  router.use((req, res, next) => {
    if ((req as AuthRequest).user?.role !== 'admin') return res.status(403).json({ error: 'Administrator access required.' });
    next();
  });

  router.get('/deals', async (_req, res) => {
    try {
      const deals = await prisma.dealControlRecord.findMany({
        orderBy: { updatedAt: 'desc' }, take: 250,
        include: { order: { select: { id: true, status: true, totalCents: true, currency: true } }, gates: { orderBy: { checkedAt: 'desc' } }, financialEvents: { orderBy: { occurredAt: 'desc' } } },
      });
      const rows = deals.map(deal => ({ ...deal, latestGates: latestGateMap(deal.gates) }));
      const verifiedPayments = deals.flatMap(d => d.financialEvents).filter(e => e.eventType === 'PAYMENT_RECEIVED' && e.status === 'VERIFIED');
      const pendingPayments = deals.flatMap(d => d.financialEvents).filter(e => e.eventType === 'PAYMENT_RECEIVED' && e.status === 'PENDING_VERIFICATION');
      return res.json({
        ok: true, deals: rows,
        summary: {
          totalDeals: deals.length,
          deliveryAuthorized: deals.filter(d => d.deliveryAuthorizedAt).length,
          invoicesIssued: deals.flatMap(d => d.financialEvents).filter(e => e.eventType === 'INVOICE_ISSUED').length,
          clearedRevenueCents: verifiedPayments.reduce((sum, e) => sum + e.amountCents, 0),
          pendingPaymentCents: pendingPayments.reduce((sum, e) => sum + e.amountCents, 0),
        },
        gateKeys: GATE_KEYS,
        buyerReleaseGateKeys: BUYER_RELEASE_GATE_KEYS,
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Deal Control list failed', error);
      return res.status(500).json({ error: 'Unable to load Deal Control records.' });
    }
  });

  router.post('/deals', async (req, res) => {
    const user = (req as AuthRequest).user!;
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 240) : '';
    const buyerName = typeof req.body?.buyerName === 'string' ? req.body.buyerName.trim().slice(0, 160) : '';
    const buyerCompany = typeof req.body?.buyerCompany === 'string' ? req.body.buyerCompany.trim().slice(0, 180) : null;
    const buyerContactEmail = typeof req.body?.buyerContactEmail === 'string' ? req.body.buyerContactEmail.trim().slice(0, 254) : null;
    const source = typeof req.body?.source === 'string' ? req.body.source.trim().slice(0, 80) : 'MANUAL';
    const ownerName = typeof req.body?.ownerName === 'string' && req.body.ownerName.trim() ? req.body.ownerName.trim().slice(0, 120) : user.name;
    const orderId = typeof req.body?.orderId === 'string' && req.body.orderId.trim() ? req.body.orderId.trim().slice(0, 120) : null;
    const contractValueCents = req.body?.contractValueCents == null || req.body.contractValueCents === '' ? null : Number(req.body.contractValueCents);
    if (title.length < 4 || (!orderId && buyerName.length < 2)) return res.status(400).json({ error: 'Opportunity title and either a linked order or buyer name are required.' });
    if (contractValueCents !== null && (!Number.isSafeInteger(contractValueCents) || contractValueCents < 100)) return res.status(400).json({ error: 'Quote amount must be at least $1.00.' });
    if (buyerContactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerContactEmail)) return res.status(400).json({ error: 'Enter a valid buyer contact email.' });
    try {
      const linkedOrder = orderId ? await prisma.order.findUnique({ where: { id: orderId }, include: { buyer: { select: { name: true, email: true } } } }) : null;
      if (orderId && !linkedOrder) return res.status(404).json({ error: 'Linked buyer order not found.' });
      if (linkedOrder && ((buyerName && buyerName.trim().toLowerCase() !== linkedOrder.buyer.name.trim().toLowerCase()) || (buyerContactEmail && buyerContactEmail.trim().toLowerCase() !== linkedOrder.buyer.email.trim().toLowerCase()))) return res.status(409).json({ error: 'Deal buyer name and email must match the linked order account.' });
      if (orderId && await prisma.dealControlRecord.findUnique({ where: { orderId }, select: { id: true } })) return res.status(409).json({ error: 'This order is already linked to a Deal Control record.' });
      const deal = await prisma.dealControlRecord.create({
        data: {
          dealCode: 'PE-' + new Date().getUTCFullYear() + '-' + randomUUID().slice(0, 8).toUpperCase(),
          title, buyerName: linkedOrder?.buyer.name ?? buyerName, buyerCompany,
          buyerContactEmail: linkedOrder?.buyer.email ?? buyerContactEmail,
          orderId, contractValueCents: linkedOrder?.totalCents ?? contractValueCents, currency: linkedOrder?.currency ?? 'USD',
          source, ownerName,
          createdByUserId: user.id,
          notes: typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 2000) : '',
        },
        include: { gates: true, financialEvents: true },
      });
      return res.status(201).json({ ok: true, deal, note: 'Deal record created. All approval gates start unpassed.' });
    } catch (error) {
      console.error('Deal Control create failed', error);
      return res.status(500).json({ error: 'Unable to create the deal record.' });
    }
  });

  // Convert only an explicitly opted-in external buyer inquiry into the commercial deal desk.
  // Public awards, anonymous searches, researched prospects, and internal test records are excluded.
  router.post('/deals/import-buyer-lead/:leadId', async (req, res) => {
    const user = (req as AuthRequest).user!;
    try {
      const lead = await prisma.lead.findFirst({
        where: { id: req.params.leadId, source: 'buyer_inquiry' },
      });
      if (!lead || !lead.sourceRecordId) return res.status(404).json({ error: 'Opted-in buyer inquiry lead not found.' });
      const event = await prisma.buyerDemandEvent.findFirst({
        where: { id: lead.sourceRecordId, contactConsentAt: { not: null } },
      });
      if (!event || !event.contactConsentAt || !event.buyerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(event.buyerEmail)) {
        return res.status(409).json({ error: 'Buyer contact permission and a valid buyer email must be recorded before import.' });
      }
      const company = (event.companyName || lead.companyName).toLowerCase().replace(/[^a-z0-9]/g, '');
      if (['aidatamarketplace', 'aidatamarketplacefinal'].includes(company)) {
        return res.status(409).json({ error: 'Internal/test inquiries cannot be imported as external commercial deals.' });
      }
      const existing = await prisma.dealControlRecord.findUnique({ where: { leadId: lead.id } });
      if (existing) return res.status(409).json({ error: 'This buyer lead is already linked to deal ' + existing.dealCode + '.', deal: existing });
      const deal = await prisma.dealControlRecord.create({
        data: {
          dealCode: 'PE-' + new Date().getUTCFullYear() + '-' + randomUUID().slice(0, 8).toUpperCase(),
          leadId: lead.id,
          title: 'Buyer inquiry — ' + (event.interest || event.query || lead.companyName).slice(0, 180),
          buyerName: event.buyerName || lead.contactName || lead.companyName,
          buyerCompany: event.companyName || lead.companyName,
          buyerContactEmail: event.buyerEmail,
          source: 'OPTED_IN_BUYER_INQUIRY',
          ownerName: user.name,
          createdByUserId: user.id,
          notes: [
            'Imported from existing buyer inquiry lead ' + lead.id + '.',
            'Contact consent recorded: ' + event.contactConsentAt.toISOString(),
            event.message ? 'Buyer message: ' + event.message.slice(0, 1500) : '',
            lead.description ? 'Lead description: ' + lead.description.slice(0, 1000) : '',
            lead.notes ? 'Lead notes: ' + lead.notes.slice(0, 1000) : '',
          ].filter(Boolean).join('\n'),
        },
        include: { gates: true, financialEvents: true },
      });
      return res.status(201).json({ ok: true, deal, note: 'Opted-in buyer inquiry imported. No contract, sale, or delivery is implied; all deal gates remain unpassed.' });
    } catch (error) {
      console.error('Deal Control buyer lead import failed', error);
      return res.status(500).json({ error: 'Unable to import buyer inquiry.' });
    }
  });

  router.post('/deals/:dealId/gates/:gateKey', async (req, res) => {
    const user = (req as AuthRequest).user!;
    const dealId = req.params.dealId;
    const gateKey = req.params.gateKey;
    const status = typeof req.body?.status === 'string' ? req.body.status.toUpperCase() : '';
    const ownerName = typeof req.body?.ownerName === 'string' && req.body.ownerName.trim() ? req.body.ownerName.trim().slice(0, 120) : user.name;
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 2000) : '';
    const evidenceReference = typeof req.body?.evidenceReference === 'string' ? req.body.evidenceReference.trim().slice(0, 1000) : '';
    if (!GATE_KEYS.includes(gateKey as typeof GATE_KEYS[number])) return res.status(400).json({ error: 'Unknown gate.' });
    if (!GATE_STATUSES.includes(status as typeof GATE_STATUSES[number])) return res.status(400).json({ error: 'Status must be Pass, Fail, or Conditional.' });
    if (status === 'PASS' && (note.length < 12 || evidenceReference.length < 6)) return res.status(400).json({ error: 'A Pass requires a meaningful note and an evidence reference.' });
    try {
      const deal = await prisma.dealControlRecord.findUnique({ where: { id: dealId }, select: { id: true } });
      if (!deal) return res.status(404).json({ error: 'Deal not found.' });
      if (status === 'PASS' && PRE_DELIVERY_GATES.includes(gateKey as typeof PRE_DELIVERY_GATES[number])) {
        const releaseDeal = await prisma.dealControlRecord.findUnique({ where: { id: dealId }, include: { order: { include: { buyer: { select: { name: true, email: true } } } } } });
        if (releaseDeal?.source === 'SERVICE_PILOT') {
          if (gateKey === 'IDENTIFIED_PAYER' && (!releaseDeal.buyerName.trim() || !releaseDeal.buyerContactEmail || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(releaseDeal.buyerContactEmail))) return res.status(409).json({ error: 'Identified payer requires a named buyer and valid business email.' });
          if (gateKey === 'AGREED_FEE' && (!releaseDeal.contractValueCents || releaseDeal.contractValueCents < 100)) return res.status(409).json({ error: 'Set a valid quote amount before passing the agreed-fee gate.' });
          if (gateKey === 'PAYMENT_STATUS') {
            const verified = await prisma.dealControlFinancialEvent.findFirst({ where: { dealId, eventType: 'PAYMENT_RECEIVED', status: 'VERIFIED', amountCents: releaseDeal.contractValueCents ?? -1, currency: releaseDeal.currency } });
            if (!verified) return res.status(409).json({ error: 'Payment Status cannot pass until a receipt matching the agreed quote is independently verified.' });
          }
        } else {
          if (!releaseDeal?.order) return res.status(409).json({ error: 'Link this deal to its buyer order before passing release gates.' });
          if (gateKey === 'IDENTIFIED_PAYER' && (releaseDeal.buyerName.trim().toLowerCase() !== releaseDeal.order.buyer.name.trim().toLowerCase() || (releaseDeal.buyerContactEmail || '').trim().toLowerCase() !== releaseDeal.order.buyer.email.trim().toLowerCase())) return res.status(409).json({ error: 'Identified payer must match the buyer account attached to the order.' });
          if (gateKey === 'AGREED_FEE' && (releaseDeal.contractValueCents !== releaseDeal.order.totalCents || releaseDeal.currency.toUpperCase() !== releaseDeal.order.currency.toUpperCase())) return res.status(409).json({ error: 'Agreed fee and currency must exactly match the linked order.' });
          if (gateKey === 'PAYMENT_STATUS' && releaseDeal.order.status !== 'PAID') return res.status(409).json({ error: 'Payment Status cannot pass until the linked order is confirmed PAID by the payment workflow.' });
        }
      }
      const check = await prisma.dealControlGateCheck.create({
        data: { dealId, gateKey, status, ownerName, note, evidenceReference: evidenceReference || null, checkedByUserId: user.id },
      });
      const parentDeal = await prisma.dealControlRecord.findUnique({ where: { id: dealId }, select: { deliveryAuthorizedAt: true } });
      const authorizationRevoked = Boolean(parentDeal?.deliveryAuthorizedAt) && PRE_DELIVERY_GATES.includes(gateKey as typeof PRE_DELIVERY_GATES[number]) && status !== 'PASS';
      if (authorizationRevoked) {
        await prisma.dealControlRecord.update({ where: { id: dealId }, data: { deliveryAuthorizedAt: null, stage: 'DELIVERY_HOLD', overallStatus: 'BLOCKED' } });
      }
      return res.status(201).json({ ok: true, check, authorizationRevoked, note: authorizationRevoked ? 'Gate failure/condition recorded; prior delivery authorization was revoked and the deal is on hold.' : 'Timestamped gate result recorded.' });
    } catch (error) {
      console.error('Deal Control gate update failed', error);
      return res.status(500).json({ error: 'Unable to record gate result.' });
    }
  });

  router.post('/deals/:dealId/authorize-delivery', async (req, res) => {
    const user = (req as AuthRequest).user!;
    try {
      const deal = await prisma.dealControlRecord.findUnique({ where: { id: req.params.dealId }, include: { order: true, gates: { orderBy: { checkedAt: 'desc' } } } });
      if (!deal) return res.status(404).json({ error: 'Deal not found.' });
      const latest = latestGateMap(deal.gates);
      const missing: string[] = PRE_DELIVERY_GATES.filter(key => latest[key]?.status !== 'PASS' || (latest[key]?.note || '').trim().length < 12 || (latest[key]?.evidenceReference || '').trim().length < 6);
      if (deal.source === 'SERVICE_PILOT') {
        const verified = await prisma.dealControlFinancialEvent.findFirst({ where: { dealId: deal.id, eventType: 'PAYMENT_RECEIVED', status: 'VERIFIED', amountCents: deal.contractValueCents ?? -1, currency: deal.currency } });
        if (!deal.contractValueCents || deal.contractValueCents < 100) missing.push('VALID_QUOTE_REQUIRED');
        if (!verified) missing.push('PAYMENT_NOT_CONFIRMED');
      } else if (!deal.order) missing.push('ORDER_LINK_REQUIRED');
      else {
        if (deal.order.status !== 'PAID') missing.push('PAYMENT_NOT_CONFIRMED');
        if (deal.contractValueCents !== deal.order.totalCents || deal.currency.toUpperCase() !== deal.order.currency.toUpperCase()) missing.push('ORDER_FEE_MISMATCH');
      }
      if (missing.length) return res.status(409).json({ error: 'Delivery is blocked. All five buyer release gates, linked order, exact fee, and cleared payment are required.', blockedGates: missing });
      const updated = await prisma.dealControlRecord.update({ where: { id: deal.id }, data: { deliveryAuthorizedAt: new Date(), stage: 'DELIVERY_AUTHORIZED', overallStatus: 'DELIVERY_AUTHORIZED' } });
      return res.json({ ok: true, deal: updated, authorizedBy: user.name, note: 'Delivery authorization recorded after all five pre-delivery gates passed.' });
    } catch (error) {
      console.error('Deal Control authorization failed', error);
      return res.status(500).json({ error: 'Unable to authorize delivery.' });
    }
  });

  router.post('/deals/:dealId/financial-events', async (req, res) => {
    const dealId = req.params.dealId;
    const eventType = typeof req.body?.eventType === 'string' ? req.body.eventType.toUpperCase() : '';
    const amountCents = Number(req.body?.amountCents);
    const currency = typeof req.body?.currency === 'string' ? req.body.currency.toUpperCase().slice(0, 3) : 'USD';
    const invoiceNumber = typeof req.body?.invoiceNumber === 'string' ? req.body.invoiceNumber.trim().slice(0, 100) : null;
    const externalReference = typeof req.body?.externalReference === 'string' ? req.body.externalReference.trim().slice(0, 200) : null;
    const evidenceReference = typeof req.body?.evidenceReference === 'string' ? req.body.evidenceReference.trim().slice(0, 1000) : null;
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 1000) : '';
    const dueAt = req.body?.dueAt ? new Date(req.body.dueAt) : null;
    if (!EVENT_TYPES.includes(eventType as typeof EVENT_TYPES[number]) || !Number.isSafeInteger(amountCents) || amountCents <= 0) return res.status(400).json({ error: 'Choose a valid event type and positive amount in cents.' });
    if (!/^[A-Z]{3}$/.test(currency)) return res.status(400).json({ error: 'Currency must be a three-letter code.' });
    if (eventType === 'INVOICE_ISSUED' && (!invoiceNumber || !dueAt || Number.isNaN(dueAt.getTime()) || !evidenceReference)) return res.status(400).json({ error: 'An invoice number, due date, and invoice evidence reference are required.' });
    if (eventType === 'PAYMENT_RECEIVED' && (!externalReference || !evidenceReference)) return res.status(400).json({ error: 'Payment reference and evidence are required before payment can be verified.' });
    try {
      const deal = await prisma.dealControlRecord.findUnique({ where: { id: dealId }, include: { gates: true, financialEvents: true } });
      if (!deal) return res.status(404).json({ error: 'Deal not found.' });
      if (deal.source === 'SERVICE_PILOT') {
        if (eventType === 'INVOICE_ISSUED') {
          const latest = latestGateMap(deal.gates);
          if (latest.SIGNED_SCOPE?.status !== 'PASS' || latest.AGREED_FEE?.status !== 'PASS') return res.status(409).json({ error: 'Record customer-approved scope and agreed fee before recording an invoice.' });
          if (amountCents !== deal.contractValueCents || currency !== deal.currency.toUpperCase()) return res.status(409).json({ error: 'Invoice amount and currency must match the accepted quote.' });
        }
        if (eventType === 'PAYMENT_RECEIVED') {
          const invoice = deal.financialEvents.find(e => e.eventType === 'INVOICE_ISSUED');
          if (!invoice) return res.status(409).json({ error: 'Record the invoice after customer scope and fee acceptance before recording payment.' });
          if (amountCents !== invoice.amountCents || currency !== invoice.currency.toUpperCase()) return res.status(409).json({ error: 'Payment amount and currency must match the recorded invoice.' });
        }
      }
      const event = await prisma.dealControlFinancialEvent.create({
        data: {
          dealId, eventType, amountCents, currency,
          status: eventType === 'PAYMENT_RECEIVED' ? 'PENDING_VERIFICATION' : 'RECORDED',
          invoiceNumber, externalReference, evidenceReference, note, dueAt: dueAt || undefined,
        },
      });
      return res.status(201).json({ ok: true, event, note: eventType === 'PAYMENT_RECEIVED' ? 'Payment recorded as pending verification; it is not yet cleared revenue.' : 'Financial event recorded.' });
    } catch (error) {
      console.error('Deal Control financial event failed', error);
      return res.status(500).json({ error: 'Unable to record financial event. Check that external references are unique.' });
    }
  });

  // Attach a previously recorded on-chain observation as supporting evidence only.
  // This never changes the payment status, clears revenue, or passes the Payment Status gate.
  router.post('/deals/:dealId/financial-events/:eventId/blockchain-evidence', async (req, res) => {
    const recordId = typeof req.body?.blockchainEvidenceRecordId === 'string' ? req.body.blockchainEvidenceRecordId.trim() : '';
    if (!recordId || recordId.length > 128) return res.status(400).json({ error: 'A valid blockchain evidence record ID is required.' });
    try {
      const event = await prisma.dealControlFinancialEvent.findFirst({ where: { id: req.params.eventId, dealId: req.params.dealId } });
      if (!event || event.eventType !== 'PAYMENT_RECEIVED') return res.status(404).json({ error: 'Payment record not found.' });
      if (event.status !== 'PENDING_VERIFICATION') return res.status(409).json({ error: 'Blockchain evidence can only be attached to a payment that remains pending verification.' });
      const evidence = await prisma.blockchainVerification.findUnique({ where: { id: recordId } });
      if (!evidence) return res.status(404).json({ error: 'Blockchain evidence record not found.' });
      const acceptedStates: Record<string, string[]> = {
        bitcoin: ['included'],
        ethereum: ['included_success'],
        solana: ['finalized'],
      };
      const payload = evidence.evidencePayload && typeof evidence.evidencePayload === 'object' ? evidence.evidencePayload as Record<string, any> : {};
      const corroborationStatus = payload.corroboration?.status ?? evidence.verificationLevel;
      if (!acceptedStates[evidence.chain]?.includes(evidence.state) || corroborationStatus === 'provider_mismatch') {
        return res.status(409).json({ error: 'This blockchain observation is pending, failed, or disputed and cannot be attached as a successful inclusion observation.' });
      }
      const reference = 'BLOCKCHAIN_EVIDENCE:' + evidence.id + ':SHA256:' + evidence.evidenceDigest;
      if ((event.evidenceReference || '').includes(reference)) {
        return res.json({ ok: true, event, attached: true, paymentStatusUnchanged: true, note: 'This blockchain evidence record is already attached. Payment remains pending verification.' });
      }
      const combinedEvidence = [event.evidenceReference, reference].filter(Boolean).join(' | ');
      if (combinedEvidence.length > 1000) return res.status(409).json({ error: 'The payment evidence field is full. Shorten the existing reference before attaching another record.' });
      const updated = await prisma.dealControlFinancialEvent.update({
        where: { id: event.id },
        data: { evidenceReference: combinedEvidence },
      });
      return res.json({
        ok: true,
        attached: true,
        event: updated,
        blockchainEvidence: { id: evidence.id, chain: evidence.chain, transactionHash: evidence.transactionHash, state: evidence.state, providerCount: evidence.providerCount, verificationLevel: evidence.verificationLevel, evidenceDigest: evidence.evidenceDigest, observedAt: evidence.observedAt },
        paymentStatusUnchanged: true,
        note: 'On-chain evidence attached for human review only. Payment remains pending verification and is not cleared revenue. Confirm the actual funds were received and settled through the payment provider or bank before marking the payment verified.',
      });
    } catch (error) {
      console.error('Deal Control blockchain evidence attachment failed', error);
      return res.status(500).json({ error: 'Unable to attach blockchain evidence to this payment.' });
    }
  });

  router.patch('/deals/:dealId/financial-events/:eventId/verify', async (req, res) => {
    const user = (req as AuthRequest).user!;
    const externalReference = typeof req.body?.externalReference === 'string' ? req.body.externalReference.trim().slice(0, 200) : '';
    const evidenceReference = typeof req.body?.evidenceReference === 'string' ? req.body.evidenceReference.trim().slice(0, 1000) : '';
    if (externalReference.length < 4 || evidenceReference.length < 6) return res.status(400).json({ error: 'Independent payment reference and evidence are required.' });
    try {
      const event = await prisma.dealControlFinancialEvent.findFirst({ where: { id: req.params.eventId, dealId: req.params.dealId } });
      if (!event || event.eventType !== 'PAYMENT_RECEIVED') return res.status(404).json({ error: 'Payment record not found.' });
      if (event.status !== 'PENDING_VERIFICATION') return res.status(409).json({ error: 'Only payments explicitly recorded as pending verification can be verified.' });
      const updated = await prisma.dealControlFinancialEvent.update({
        where: { id: event.id },
        data: { status: 'VERIFIED', externalReference, evidenceReference, verifiedAt: new Date(), verifiedByUserId: user.id },
      });
      return res.json({ ok: true, event: updated, note: 'Payment marked verified and included in cleared revenue.' });
    } catch (error) {
      console.error('Deal Control payment verification failed', error);
      return res.status(500).json({ error: 'Unable to verify payment. Confirm the external reference is unique.' });
    }
  });

  return router;
}
