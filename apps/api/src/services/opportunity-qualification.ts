export type OpportunityQualificationInput = {
  source: string;
  title: string;
  description: string;
  company: string;
  url: string;
  postedAt: string | null;
  compensation: string;
  type?: string;
};

export function classifyCommercialQualification(item: OpportunityQualificationInput) {
  const source = (item.source || '').toLowerCase();
  const text = `${item.title} ${item.description} ${item.company} ${item.type || ''}`.toLowerCase();
  const blockers: string[] = [];
  const checks = [
    'Confirm the official notice is current and still open.',
    'Confirm the buyer will contract with this organization or an authorized vendor.',
    'Verify deliverable, acceptance criteria, deadline, and payment terms.',
    'Verify eligibility, registration, insurance, and required certifications.',
    'Confirm source-data rights, permitted processing, and privacy constraints.',
    'Estimate labor, model/API, infrastructure, taxes, fees, and delivery costs before quoting.',
  ];
  const grant = source.includes('grant') || /grants\.gov|grant opportunity|assistance listing|funding opportunity|notice of funding opportunity|\bnofo\b/.test(text);
  const sam = source.includes('sam.gov') || source.includes('sam gov');
  const worldBank = source.includes('world bank procurement') || source.includes('worldbank');
  const webDiscovery = source.includes('tavily') || source.includes('web discovery') || source.includes('unverified web');
  const remoteJobBoard = source.includes('remote ok') || source.includes('job board');
  const awardNotice = /\b(contract award|award notice|notice of award|awarded to|contract signed|contract signing)\b/.test(text);
  const advanceNotice = /\b(general procurement notice|\bgpn\b|request for information|\brfi\b|sources sought|market research|pre[- ]?solicitation)\b/.test(text);
  const deadlineMatch = text.match(/(?:submission deadline|response deadline|closing date|close date|deadline)\s*[:=]\s*([^\n.;]+)/i);
  const parsedDeadline = deadlineMatch ? Date.parse(deadlineMatch[1].trim()) : Number.NaN;
  const deadlinePassed = Number.isFinite(parsedDeadline) && parsedDeadline < Date.now();
  const closedNotice = deadlinePassed || /\b(cancelled|canceled|withdrawn|closed solicitation|submission deadline passed|expired notice)\b/.test(text);
  const taskVendor = !remoteJobBoard && /subcontract(or|ing)|vendor contract|statement of work|fixed[- ]price deliverable|paid task(s)? platform|annotation vendor|data processing contract|service provider/.test(text);
  const individualContract = !remoteJobBoard && /independent contractor|1099|freelance|contract role|contractor position/.test(text);
  const employment = remoteJobBoard || /full[- ]time|part[- ]time|employee|salary|benefits|director of|analyst position|job opening|we are hiring|apply now/.test(text);
  let kind = 'UNKNOWN_PUBLIC_LISTING';
  let status = 'RESEARCH_ONLY';
  let paymentModel = 'Unknown — no verified buyer payment terms';
  let buyerType = 'Unverified issuer';
  if (webDiscovery) {
    kind = 'UNVERIFIED_WEB_DISCOVERY'; status = 'UNVERIFIED_SOURCE';
    paymentModel = 'Unknown — search result is not confirmed buyer demand'; buyerType = 'Unverified web source';
    blockers.push('A search result is only a discovery lead; verify the original buyer, live requirement, deadline, budget, and vendor route.');
    blockers.push('Do not treat a search snippet, aggregator, or company-domain result as a confirmed procurement notice.');
  } else if (grant) {
    kind = 'GRANT_FUNDING'; status = 'GRANT_NOT_SERVICE_CONTRACT';
    paymentModel = 'Grant/assistance funding; reimbursement and award rules may apply'; buyerType = 'Funding agency';
    blockers.push('A grant notice is an application opportunity, not a purchase order or guaranteed payment for services.');
    blockers.push('Applicant eligibility, match requirements, allowable costs, and award timing are unverified.');
  } else if (awardNotice) {
    kind = 'PROCUREMENT_AWARD_CLOSED'; status = 'EXCLUDED_ALREADY_AWARDED';
    paymentModel = 'Award already announced; no open procurement payment established'; buyerType = 'Awarding agency';
    blockers.push('This notice reports an award already made and is excluded from the active buyer-opportunity pipeline.');
  } else if (advanceNotice) {
    kind = 'PROCUREMENT_PRE_SOLICITATION'; status = 'WATCH_ONLY_NOT_OPEN_SOLICITATION';
    paymentModel = 'No active purchase request established yet'; buyerType = sam || worldBank ? 'Government procurement entity' : 'Unverified issuer';
    blockers.push('This is market research or an advance notice, not necessarily an active request for paid delivery.');
  } else if (closedNotice) {
    kind = 'PROCUREMENT_CLOSED'; status = 'EXCLUDED_CLOSED_OR_CANCELLED';
    paymentModel = 'Closed or cancelled notice; no current payment opportunity'; buyerType = 'Issuing entity';
    blockers.push('The notice appears closed, cancelled, withdrawn, or expired and is excluded from active opportunities.');
  } else if ((sam || worldBank) && !/\b(solicitation|request for proposal|\brfp\b|combined synopsis|request for quotation|\brfq\b|invitation for bids|\bifb\b|request for bids|expression of interest|\beoi\b|tender)\b/.test(text)) {
    kind = 'PROCUREMENT_NOTICE_UNCONFIRMED'; status = 'NEEDS_NOTICE_TYPE_VERIFICATION';
    paymentModel = 'Potential procurement, but active solicitation status is not established'; buyerType = worldBank ? 'World Bank-financed implementing agency / borrower-country procuring entity' : 'Government contracting office';
    blockers.push('The official source is procurement-related, but the available title and description do not establish a live solicitation or request for paid delivery.');
  } else if (sam || worldBank) {
    kind = 'GOVERNMENT_PROCUREMENT'; status = 'HUMAN_VERIFICATION_REQUIRED';
    paymentModel = 'Potential procurement payment; contract value and payment schedule must be verified'; buyerType = worldBank ? 'World Bank-financed implementing agency / borrower-country procuring entity' : 'Government contracting office';
    blockers.push('An official notice alone does not prove the solicitation is open, an award is available, or this organization is eligible.');
  } else if (taskVendor) {
    kind = 'TASK_VENDOR_OR_SUBCONTRACT'; status = 'HUMAN_VERIFICATION_REQUIRED';
    paymentModel = 'Potential task/vendor/subcontract payment; terms not verified'; buyerType = 'Potential business buyer or prime contractor';
    blockers.push('Verify the named contracting party, organization-level eligibility, and that AI-assisted fulfillment is permitted.');
  } else if (individualContract) {
    kind = 'INDIVIDUAL_CONTRACT_ROLE'; status = 'INDIVIDUAL_CONTRACT_NOT_VENDOR_PROOF';
    paymentModel = 'Individual contractor compensation; business purchase order not established'; buyerType = 'Employer or staffing intermediary';
    blockers.push('A contractor label does not establish that the buyer will purchase deliverables from this business.');
  } else if (employment) {
    kind = 'INDIVIDUAL_EMPLOYMENT'; status = 'NOT_AGENT_DELIVERABLE_EMPLOYMENT';
    paymentModel = 'Employee wages/salary; not a business-to-business payment'; buyerType = 'Employer';
    blockers.push('This is an employee/job listing, not paid work the marketplace can assign to its AI workforce.');
  } else {
    blockers.push('The source and listing do not establish a paying buyer, vendor contract, or defined paid deliverable.');
  }
  if (!item.compensation || /not disclosed|varies|see solicitation|unknown/i.test(item.compensation)) blockers.push('No specific buyer payment amount or payment schedule is verified.');
  if (!item.url || !/^https:\/\//i.test(item.url)) blockers.push('A valid official source URL is missing.');
  const specificPayment = Boolean(item.compensation && !/not disclosed|unknown|varies|see solicitation/i.test(item.compensation));
  const commercialFitScore = Math.min(100, (kind === 'GOVERNMENT_PROCUREMENT' ? 25 : kind === 'TASK_VENDOR_OR_SUBCONTRACT' ? 30 : 0)
    + (item.url ? 15 : 0) + (item.postedAt ? 10 : 0) + (specificPayment ? 15 : 0) + (taskVendor ? 20 : 0));
  return {
    kind, status, buyerType, paymentModel, commercialFitScore,
    scoreMeaning: 'Evidence-completeness triage only; not win probability, revenue, or profit.',
    blockers, checks, humanApprovalRequired: true, workOrderEligible: false,
    nextAction: kind === 'GOVERNMENT_PROCUREMENT'
      ? 'Verify the active solicitation and business eligibility; then manually register a scoped work order.'
      : kind === 'GRANT_FUNDING'
        ? 'Route to grant eligibility review; do not create a service work order from this notice.'
        : kind === 'TASK_VENDOR_OR_SUBCONTRACT'
          ? 'Verify buyer and vendor terms; then manually register a scoped work order if approved.'
          : 'Keep in research only; do not create an agent work order from this listing.',
  };
}
