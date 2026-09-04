import { and, count, desc, eq, gte, isNotNull, lte, sql } from 'drizzle-orm';
import { db, loginActivity, subscriptionPlans, tenants, users } from '../db';

export async function getDashboardSummary() {
  const [[totalRow], [activeRow], [suspendedRow], [trialRow], [activeUsersRow], [revenueRow]] = await Promise.all([
    db.select({ value: count() }).from(tenants),
    db.select({ value: count() }).from(tenants).where(eq(tenants.status, 'ACTIVE')),
    db.select({ value: count() }).from(tenants).where(eq(tenants.status, 'SUSPENDED')),
    db.select({ value: count() }).from(tenants).where(eq(tenants.status, 'TRIAL')),
    db.select({ value: count() }).from(users).where(eq(users.isActive, true)),
    db
      .select({ value: sql<string>`coalesce(sum(${subscriptionPlans.priceMonthly}), 0)` })
      .from(tenants)
      .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, tenants.subscriptionPlanId))
      .where(eq(tenants.status, 'ACTIVE')),
  ]);

  return {
    totalTenants: totalRow?.value ?? 0,
    activeTenants: activeRow?.value ?? 0,
    suspendedTenants: suspendedRow?.value ?? 0,
    trialTenants: trialRow?.value ?? 0,
    activeUsers: activeUsersRow?.value ?? 0,
    subscriptionRevenueMonthly: Number(revenueRow?.value ?? 0),
  };
}

export async function getRecentTenants(limit = 10) {
  return db.select().from(tenants).orderBy(desc(tenants.createdAt)).limit(limit);
}

export async function getRecentLoginActivity(limit = 20) {
  return db.select().from(loginActivity).orderBy(desc(loginActivity.createdAt)).limit(limit);
}

export async function getSystemAlerts() {
  const thirtyDaysFromNow = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);

  const expiringSoon = await db
    .select({ id: tenants.id, companyName: tenants.companyName, subscriptionExpiryDate: tenants.subscriptionExpiryDate })
    .from(tenants)
    .where(
      and(
        eq(tenants.status, 'ACTIVE'),
        isNotNull(tenants.subscriptionExpiryDate),
        gte(tenants.subscriptionExpiryDate, today),
        lte(tenants.subscriptionExpiryDate, thirtyDaysFromNow),
      ),
    );

  return expiringSoon.map((t) => ({
    type: 'SUBSCRIPTION_EXPIRING' as const,
    tenantId: t.id,
    message: `${t.companyName}'s subscription expires on ${t.subscriptionExpiryDate}`,
  }));
}
