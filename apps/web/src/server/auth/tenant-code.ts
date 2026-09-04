import { eq } from 'drizzle-orm';
import { db, tenants } from '../db';

function randomSegment(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

/** Generates a unique tenant code, e.g. TCP-482913. Retries on rare collision. */
export async function generateTenantCode(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = `TCP-${randomSegment()}`;
    const existing = await db.query.tenants.findFirst({ where: eq(tenants.tenantCode, candidate) });
    if (!existing) return candidate;
  }
  throw new Error('Failed to generate a unique tenant code after multiple attempts');
}
