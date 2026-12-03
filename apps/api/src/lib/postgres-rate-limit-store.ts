import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { Options, Store } from 'express-rate-limit';

type RateLimitRow = {
  totalHits: number;
  resetTime: Date;
};

/**
 * Shared PostgreSQL store for express-rate-limit.
 * Client identifiers are hashed before persistence; the atomic upsert keeps
 * counters consistent across serverless instances.
 */
export class PostgresRateLimitStore implements Store {
  readonly localKeys = false;
  private windowMs = 60_000;
  private cleanupCounter = 0;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly scope: string,
  ) {}

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private hashKey(key: string): string {
    return createHash('sha256').update(this.scope + ':' + key).digest('hex');
  }

  async increment(key: string): Promise<RateLimitRow> {
    const query = [
      'INSERT INTO "ApiRateLimitBucket" ("key", "hits", "resetAt", "updatedAt")',
      'VALUES ($1, 1, NOW() + ($2 * INTERVAL \'1 millisecond\'), NOW())',
      'ON CONFLICT ("key") DO UPDATE SET',
      '"hits" = CASE WHEN "ApiRateLimitBucket"."resetAt" <= NOW() THEN 1 ELSE "ApiRateLimitBucket"."hits" + 1 END,',
      '"resetAt" = CASE WHEN "ApiRateLimitBucket"."resetAt" <= NOW() THEN NOW() + ($2 * INTERVAL \'1 millisecond\') ELSE "ApiRateLimitBucket"."resetAt" END,',
      '"updatedAt" = NOW()',
      'RETURNING "hits" AS "totalHits", "resetAt" AS "resetTime"',
    ].join(' ');
    const rows = await this.prisma.$queryRawUnsafe<RateLimitRow[]>(query, this.hashKey(key), this.windowMs);
    const row = rows[0];
    if (!row) throw new Error('PostgreSQL rate-limit store returned no counter row.');

    this.cleanupCounter += 1;
    if (this.cleanupCounter % 250 === 0) {
      try {
        await this.prisma.$executeRawUnsafe(
          'DELETE FROM "ApiRateLimitBucket" WHERE "resetAt" <= NOW()',
        );
      } catch {
        // Cleanup is best-effort; the active counter is already enforced.
      }
    }

    return { totalHits: Number(row.totalHits), resetTime: new Date(row.resetTime) };
  }

  async decrement(key: string): Promise<void> {
    await this.prisma.$executeRawUnsafe(
      'UPDATE "ApiRateLimitBucket" SET "hits" = GREATEST("hits" - 1, 0), "updatedAt" = NOW() WHERE "key" = $1 AND "resetAt" > NOW()',
      this.hashKey(key),
    );
  }

  async resetKey(key: string): Promise<void> {
    await this.prisma.$executeRawUnsafe(
      'DELETE FROM "ApiRateLimitBucket" WHERE "key" = $1',
      this.hashKey(key),
    );
  }

  async get(key: string): Promise<RateLimitRow | undefined> {
    const rows = await this.prisma.$queryRawUnsafe<RateLimitRow[]>(
      'SELECT "hits" AS "totalHits", "resetAt" AS "resetTime" FROM "ApiRateLimitBucket" WHERE "key" = $1 AND "resetAt" > NOW() LIMIT 1',
      this.hashKey(key),
    );
    const row = rows[0];
    return row ? { totalHits: Number(row.totalHits), resetTime: new Date(row.resetTime) } : undefined;
  }
}
