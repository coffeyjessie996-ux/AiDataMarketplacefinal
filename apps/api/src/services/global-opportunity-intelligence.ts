export type WorldBankNotice = {
  id: string;
  title: string;
  country: string;
  buyer: string;
  description: string;
  noticeType: string;
  publishedAt: string | null;
  deadline: string | null;
  deadlineTime: string | null;
  url: string;
};

function asText(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  return '';
}

function normalizedDate(value: unknown): string | null {
  const text = asText(value);
  if (!text) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function findRows(payload: unknown): Record<string, unknown>[] {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return [];
  const root = payload as Record<string, unknown>;
  const candidates = [root.procnotices, root.notices, root.results, root.docs, root.data];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object' && !Array.isArray(row));
    if (candidate && typeof candidate === 'object') {
      const nested = candidate as Record<string, unknown>;
      for (const key of ['docs', 'results', 'items', 'data']) {
        if (Array.isArray(nested[key])) return (nested[key] as unknown[]).filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object' && !Array.isArray(row));
      }
    }
  }
  return [];
}

export function normalizeWorldBankNotices(payload: unknown): WorldBankNotice[] {
  return findRows(payload).flatMap((row) => {
    const id = asText(row.id ?? row.notice_id ?? row.noticeId);
    if (!id) return [];
    const title = asText(row.bid_description ?? row.title ?? row.notice_title ?? row.description) || 'World Bank-financed procurement notice';
    const country = asText(row.project_ctry_name ?? row.country_name ?? row.country) || 'Country not supplied';
    const buyer = asText(row.buyer_name ?? row.implementing_agency_name ?? row.project_implementing_agency ?? row.agency_name ?? row.borrower_name ?? row.borrower) || 'Implementing agency not supplied';
    const noticeType = asText(row.notice_type ?? row.noticeType ?? row.type) || 'Procurement notice';
    const publishedAt = normalizedDate(row.noticedate ?? row.publication_date ?? row.notice_date ?? row.published_date);
    const isAwardNotice = /contract award|award notice/i.test(noticeType);
    const deadline = isAwardNotice ? null : normalizedDate(row.submission_deadline_date ?? row.deadline_date ?? row.submission_deadline);
    const deadlineTime = isAwardNotice ? null : (asText(row.submission_deadline_time) || null);
    const rawUrl = asText(row.url ?? row.notice_url ?? row.uiLink);
    const url = /^https:\/\//i.test(rawUrl)
      ? rawUrl
      : `https://projects.worldbank.org/en/projects-operations/procurement-detail/${encodeURIComponent(id)}`;
    const project = asText(row.project_name ?? row.projectName);
    const sector = asText(row.procurement_category ?? row.sector ?? row.procurement_group);
    const description = [
      `Country: ${country}`, `Buyer/implementing agency: ${buyer}`,
      `Notice type: ${noticeType}`, project ? `Project: ${project}` : '',
      sector ? `Sector/category: ${sector}` : '',
      deadline ? `Submission deadline: ${deadline}${deadlineTime ? ` at ${deadlineTime}` : ''}` : '',
      asText(row.procurement_method_name ?? row.procurement_method ?? row.procurement_method_code) ? `Method: ${asText(row.procurement_method_name ?? row.procurement_method ?? row.procurement_method_code)}` : '',
    ].filter(Boolean).join('. ').slice(0, 1200);
    return [{ id, title: title.slice(0, 220), country, buyer, description, noticeType, publishedAt, deadline, deadlineTime, url }];
  });
}
