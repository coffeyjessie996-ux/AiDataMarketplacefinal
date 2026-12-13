import type { PrismaClient } from '@prisma/client';

type MemoryPayload = {
  version: 1;
  visibility: 'shared';
  summary: string;
  lessons: string[];
  decisions: string[];
  openItems: string[];
  confidence: 'verified' | 'evidence_based' | 'unverified';
  freshness: 'current_at_completion';
  evidenceRefs: string[];
  completedAt: string;
};

export type AgentMemoryContext = {
  sourceTaskId: string;
  agentName: string;
  taskName: string;
  completedAt: string;
  relevance: number;
  memory: MemoryPayload;
};

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function asStringList(value: unknown, max = 8): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string').slice(0, max).map(item => item.slice(0, 1000))
    : [];
}

function asHttpsUrlList(value: unknown, max = 12): string[] {
  return asStringList(value, max).filter(item => {
    try { return new URL(item).protocol === 'https:'; } catch { return false; }
  });
}

function tokens(value: string): Set<string> {
  return new Set(value.toLowerCase().split(/[^a-z0-9]+/).filter(token => token.length > 2));
}

function relevanceScore(query: string, candidate: string): number {
  const wanted = tokens(query);
  if (!wanted.size) return 0;
  const available = tokens(candidate);
  let score = 0;
  for (const token of wanted) if (available.has(token)) score += 1;
  return score / wanted.size;
}

/**
 * Retrieves compact, shared, completed-work memories using inexpensive PostgreSQL
 * reads and local keyword scoring. No embeddings or paid vector service required.
 */
export async function getAgentMemoryContext(
  prisma: PrismaClient,
  agentName: string,
  taskName: string,
  limit = 5,
): Promise<AgentMemoryContext[]> {
  const rows = await prisma.agentTaskRun.findMany({
    where: {
      status: { in: ['COMPLETED', 'FAILED'] },
            NOT: { taskName: { contains: 'memory maintenance', mode: 'insensitive' } },
    },
    orderBy: { completedAt: 'desc' },
    take: 150,
    select: {
      id: true, agentName: true, taskName: true, message: true, resultSummary: true,
      output: true, evidenceRefs: true, completedAt: true,
    },
  });

  const query = `${agentName} ${taskName}`;
  const hasQuery = tokens(query).size > 0;
  const ranked = rows.map(row => {
    const output = asObject(row.output);
    const rawMemory = asObject(output.memory);
    const summary = typeof rawMemory.summary === 'string'
      ? rawMemory.summary
      : row.resultSummary ?? row.message ?? '';
    const memory: MemoryPayload = {
      version: 1,
      visibility: 'shared',
      summary: summary.slice(0, 1200),
      lessons: asStringList(rawMemory.lessons),
      decisions: asStringList(rawMemory.decisions),
      openItems: asStringList(rawMemory.openItems),
      confidence: rawMemory.confidence === 'verified' || rawMemory.confidence === 'evidence_based'
        ? rawMemory.confidence : 'unverified',
      freshness: 'current_at_completion',
      evidenceRefs: asHttpsUrlList(rawMemory.evidenceRefs ?? row.evidenceRefs, 12),
      completedAt: row.completedAt?.toISOString() ?? '',
    };
    const searchable = [row.agentName, row.taskName, memory.summary, ...memory.lessons, ...memory.decisions, ...memory.openItems].join(' ');
    return {
      sourceTaskId: row.id,
      agentName: row.agentName,
      taskName: row.taskName,
      completedAt: row.completedAt?.toISOString() ?? '',
      relevance: relevanceScore(query, searchable),
      memory,
    };
  })
    .filter(item => item.memory.summary.length > 0 && (!hasQuery || item.relevance > 0))
    .sort((a, b) => b.relevance - a.relevance || b.completedAt.localeCompare(a.completedAt))
    .slice(0, Math.max(1, Math.min(10, limit)));

  // Repeated scheduled runs often produce identical summaries. Keep the newest
  // copy of each same-agent/same-task/same-summary memory so the context window
  // preserves more distinct lessons and decisions instead of five duplicates.
  const seen = new Set<string>();
  return ranked.filter(item => {
    const key = [item.agentName, item.taskName, item.memory.summary.trim().toLowerCase()].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, Math.max(1, Math.min(10, limit)));
}

export function buildAgentMemory(
  outcome: {
    message: string;
    lessons?: string[];
    decisions?: string[];
    openItems?: string[];
    evidenceRefs?: string[];
    confidence?: 'verified' | 'evidence_based' | 'unverified';
  },
  completedAt = new Date(),
): MemoryPayload {
  return {
    version: 1,
    visibility: 'shared',
    summary: outcome.message.trim().slice(0, 1200),
    lessons: asStringList(outcome.lessons),
    decisions: asStringList(outcome.decisions),
    openItems: asStringList(outcome.openItems),
    confidence: outcome.confidence ?? 'unverified',
    freshness: 'current_at_completion',
    evidenceRefs: asHttpsUrlList(outcome.evidenceRefs, 12),
    completedAt: completedAt.toISOString(),
  };
}
