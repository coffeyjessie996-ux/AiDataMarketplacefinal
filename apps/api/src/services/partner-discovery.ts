export type CapabilityTag =
  | 'AI & machine learning' | 'Data engineering & analytics' | 'Software & cloud'
  | 'Geospatial & remote sensing' | 'Research & surveys' | 'Engineering & infrastructure'
  | 'Cybersecurity & assurance' | 'Healthcare systems' | 'Climate & environment'
  | 'Finance & modelling' | 'Telecom & connectivity' | 'Construction & asset management';

const capabilityRules: Array<[CapabilityTag, RegExp]> = [
  ['AI & machine learning', /\b(ai|artificial intelligence|machine learning|ml|computer vision|nlp)\b/i],
  ['Data engineering & analytics', /\b(data engineering|data analytics|business intelligence|bi|database|etl|data platform|statistics)\b/i],
  ['Software & cloud', /\b(software|cloud|application development|systems integration|api|digital platform|technology)\b/i],
  ['Geospatial & remote sensing', /\b(gis|geospatial|remote sensing|satellite|mapping|drone|earth observation)\b/i],
  ['Research & surveys', /\b(research|survey|enumerator|evaluation|baseline|fieldwork|monitoring and evaluation|\bmel\b)\b/i],
  ['Engineering & infrastructure', /\b(engineering|infrastructure|civil works|water resources|hydrology|energy systems)\b/i],
  ['Cybersecurity & assurance', /\b(cybersecurity|cyber security|information security|penetration testing|security assessment|ai assurance)\b/i],
  ['Healthcare systems', /\b(healthcare|health systems|public health|hospital|nursing|medical)\b/i],
  ['Climate & environment', /\b(climate|environment|environmental|methane|emissions|flood|weather|biodiversity)\b/i],
  ['Finance & modelling', /\b(financial model|financial modelling|investment banking|project finance|economic analysis|valuation)\b/i],
  ['Telecom & connectivity', /\b(telecom|telecommunications|broadband|fiber|fibre|connectivity|network planning)\b/i],
  ['Construction & asset management', /\b(construction|roadway|sidewalk|asset management|pavement|transportation|public works)\b/i],
];

export function normalizeCompanyName(name: string): string {
  return name.toLowerCase().replace(/&/g, ' and ').replace(/\b(incorporated|inc|llc|ltd|limited|corp|corporation|company|co)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

export function inferPartnerCapabilities(text: string): CapabilityTag[] {
  return capabilityRules.filter(([, pattern]) => pattern.test(text)).map(([tag]) => tag);
}

export function scorePartnerOpportunityFit(capabilities: string[], opportunityText: string): { score: number; matched: string[]; reason: string } {
  const matched = capabilities.filter((capability) => {
    const words = capability.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2 || word === 'ai');
    const haystack = opportunityText.toLowerCase();
    return words.some((word) => haystack.includes(word) || (word === 'surveys' && haystack.includes('survey')));
  });
  const score = Math.min(95, matched.length * 22);
  return { score, matched, reason: matched.length ? `Capability overlap: ${matched.join(', ')}.` : 'No direct capability overlap detected; human review required.' };
}

export function isProcurementOpportunity(item: { source?: string; title?: string; description?: string; category?: string; sourceUrl?: string }): boolean {
  const text = [item.source, item.title, item.description, item.category, item.sourceUrl].filter(Boolean).join(' ');
  // Grants.gov listings are grant assistance, not procurement contracts; never match them as buyer-issued contract demand.
  const detailText = [item.title, item.description, item.category].filter(Boolean).join(' ');
  if (/grants\.gov/i.test(text) || /\b(grant|grant funding|funding opportunity|notice of funding opportunity|nofo)\b/i.test(detailText)) return false;
  return /world bank|sam\.gov|procurement|request for proposal|\brfp\b|\brfq\b|tender|expression of interest|\beoi\b|consultancy|contract opportunity/i.test(text);
}

export function capabilityEvidenceText(payload: unknown): string {
  if (typeof payload === 'string') return payload.slice(0, 12000);
  try { return JSON.stringify(payload ?? {}).slice(0, 12000); } catch { return ''; }
}
