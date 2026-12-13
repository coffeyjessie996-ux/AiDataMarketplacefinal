import type { PrismaClient } from '@prisma/client';
import { buildAgentMemory, getAgentMemoryContext } from './agent-memory';

export type AgentTaskOutcome = {
  message: string;
  recordsFetched?: number;
  recordsSaved?: number;
  recordsFailed?: number;
  lessons?: string[];
  decisions?: string[];
  openItems?: string[];
  evidenceRefs?: string[];
  confidence?: 'verified' | 'evidence_based' | 'unverified';
};

export async function startAgentTask(
  prisma: PrismaClient,
  agentName: string,
  taskName: string,
  agentType: 'automation' | 'ai_agent' = 'automation',
): Promise<string | null> {
  try {
    const memoryContext = await getAgentMemoryContext(prisma, agentName, taskName, 5).catch(error => {
      console.warn('Could not retrieve shared agent memory; continuing without it.', error);
      return [];
    });
    const task = await prisma.agentTaskRun.create({
      data: {
        agentName,
        agentType,
        taskName,
        status: 'RUNNING',
        message: 'Task started.',
        input: { memoryContext: memoryContext.map(item => ({
          sourceTaskId: item.sourceTaskId,
          agentName: item.agentName,
          taskName: item.taskName,
          completedAt: item.completedAt,
          relevance: item.relevance,
          memory: item.memory,
        })) } as any,
      },
      select: { id: true },
    });
    if (memoryContext.length) {
      await prisma.agentTaskEvent.create({
        data: {
          taskId: task.id,
          actorRole: agentName,
          eventType: 'MEMORY_RETRIEVED',
          note: `Loaded ${memoryContext.length} relevant shared work memories before execution.`,
          payload: { sourceTaskIds: memoryContext.map(item => item.sourceTaskId), relevanceScores: memoryContext.map(item => item.relevance) } as any,
        },
      }).catch(error => console.warn('Could not record memory retrieval event', error));
    }
    return task.id;
  } catch (error) {
    // Activity logging must never stop a real collector from doing its work.
    console.warn('Could not record agent task start', error);
    return null;
  }
}

export async function finishAgentTask(
  prisma: PrismaClient,
  taskId: string | null,
  status: 'COMPLETED' | 'FAILED',
  outcome: AgentTaskOutcome,
): Promise<void> {
  if (!taskId) return;
  try {
    const completedAt = new Date();
    const memory = buildAgentMemory(outcome, completedAt);
    await prisma.$transaction(async tx => {
      await tx.agentTaskRun.update({
        where: { id: taskId },
        data: {
          status,
          message: outcome.message.slice(0, 500),
          recordsFetched: Math.max(0, Math.trunc(outcome.recordsFetched ?? 0)),
          recordsSaved: Math.max(0, Math.trunc(outcome.recordsSaved ?? 0)),
          recordsFailed: Math.max(0, Math.trunc(outcome.recordsFailed ?? 0)),
          completedAt,
          resultSummary: memory.summary,
          output: { memory, outcome: {
            recordsFetched: memory ? Math.max(0, Math.trunc(outcome.recordsFetched ?? 0)) : 0,
            recordsSaved: Math.max(0, Math.trunc(outcome.recordsSaved ?? 0)),
            recordsFailed: Math.max(0, Math.trunc(outcome.recordsFailed ?? 0)),
          } } as any,
          ...(outcome.evidenceRefs?.length ? { evidenceRefs: outcome.evidenceRefs.slice(0, 12) as any } : {}),
        },
      });
      await tx.agentTaskEvent.create({
        data: {
          taskId,
          actorRole: 'agent_memory',
          eventType: status === 'COMPLETED' ? 'MEMORY_SAVED' : 'MEMORY_SAVED_AFTER_FAILURE',
          note: status === 'COMPLETED'
            ? 'Structured task summary saved to shared workforce memory.'
            : 'Failure summary saved for future recovery and avoidance.',
          payload: { memory } as any,
        },
      });
    });
  } catch (error) {
    console.warn('Could not record agent task completion and shared memory', error);
  }
}
