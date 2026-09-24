import { eq } from 'drizzle-orm';
import type { UpdateCompanyProfileInput } from '@pon/shared';
import { customers, db, tenants } from '../db';

/**
 * The seller's own company header for a printable document — name, address,
 * GSTIN, logo. purchase-invoice.service.ts queries this same shape inline;
 * pulled into one shared helper here since four Sales services need it
 * rather than duplicating the select a fourth and fifth time.
 */
export async function getCompanyHeader(tenantId: string) {
  const [company] = await db
    .select({
      companyName: tenants.companyName,
      legalName: tenants.legalName,
      email: tenants.email,
      mobile: tenants.mobile,
      addressLine1: tenants.addressLine1,
      addressLine2: tenants.addressLine2,
      city: tenants.city,
      state: tenants.state,
      country: tenants.country,
      postalCode: tenants.postalCode,
      taxGstNumber: tenants.taxGstNumber,
      logoUrl: tenants.logoUrl,
      // Printed on outgoing documents beside the GST number.
      panNumber: tenants.panNumber,
      hsnCode: tenants.hsnCode,
      gemSellerId: tenants.gemSellerId,
      landline: tenants.landline,
      tagline: tenants.tagline,
    })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  return company ?? null;
}

/**
 * Tenant-admin self-service update of the letterhead `getCompanyHeader`
 * reads — distinct from the platform-admin `updateTenant`, which also
 * covers billing status, plan and limits this route must never touch.
 * A blank string is treated the same as "leave unchanged", matching the
 * convention `updateCustomer`/`updateLead` already use elsewhere, so a
 * disabled or untouched form field can never silently wipe a saved value.
 */
export async function updateCompanyProfile(tenantId: string, input: UpdateCompanyProfileInput, updatedBy: string) {
  const set: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    const trimmed = value?.trim();
    if (trimmed) set[key] = trimmed;
  }

  const [updated] = await db
    .update(tenants)
    .set({ ...set, updatedBy, updatedAt: new Date() })
    .where(eq(tenants.id, tenantId))
    .returning();
  return updated ?? null;
}

/** The buyer-side header for a printable document — same reasoning as getCompanyHeader above. */
export async function getPrintCustomer(customerId: string) {
  const [customer] = await db
    .select({
      customerName: customers.customerName,
      addressLine1: customers.addressLine1,
      addressLine2: customers.addressLine2,
      city: customers.city,
      state: customers.state,
      country: customers.country,
      postalCode: customers.postalCode,
      gstNumber: customers.gstNumber,
      mobile: customers.mobile,
      email: customers.email,
    })
    .from(customers)
    .where(eq(customers.id, customerId))
    .limit(1);
  return customer ?? null;
}
