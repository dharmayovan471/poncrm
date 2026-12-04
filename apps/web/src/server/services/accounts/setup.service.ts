import { and, eq, isNull, sql } from 'drizzle-orm';
import type { AccNature, UpdateAccSettingsInput } from '@pon/shared';
import { accGroups, accLedgers, accSettings, customers, db, numberSeries, suppliers, tenants } from '../../db';
import type { DbLike } from '../number-series.service';
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/http';

/**
 * Standard Tally-style groups. `parent` refers to another entry's code.
 * Seeded once per tenant, the first time Accounts is touched.
 */
const DEFAULT_GROUPS: Array<{ code: string; name: string; nature: AccNature; parent?: string; isDirect?: boolean }> = [
  { code: 'CAPITAL', name: 'Capital Account', nature: 'EQUITY' },
  { code: 'RESERVES', name: 'Reserves & Surplus', nature: 'EQUITY', parent: 'CAPITAL' },
  { code: 'FIXED_ASSETS', name: 'Fixed Assets', nature: 'ASSET' },
  { code: 'INVESTMENTS', name: 'Investments', nature: 'ASSET' },
  { code: 'CURRENT_ASSETS', name: 'Current Assets', nature: 'ASSET' },
  { code: 'BANK_ACCOUNTS', name: 'Bank Accounts', nature: 'ASSET', parent: 'CURRENT_ASSETS' },
  { code: 'CASH_IN_HAND', name: 'Cash-in-Hand', nature: 'ASSET', parent: 'CURRENT_ASSETS' },
  { code: 'SUNDRY_DEBTORS', name: 'Sundry Debtors', nature: 'ASSET', parent: 'CURRENT_ASSETS' },
  { code: 'DEPOSITS', name: 'Deposits (Asset)', nature: 'ASSET', parent: 'CURRENT_ASSETS' },
  { code: 'LOANS_ADVANCES', name: 'Loans & Advances (Asset)', nature: 'ASSET', parent: 'CURRENT_ASSETS' },
  { code: 'CURRENT_LIABILITIES', name: 'Current Liabilities', nature: 'LIABILITY' },
  { code: 'SUNDRY_CREDITORS', name: 'Sundry Creditors', nature: 'LIABILITY', parent: 'CURRENT_LIABILITIES' },
  { code: 'DUTIES_TAXES', name: 'Duties & Taxes', nature: 'LIABILITY', parent: 'CURRENT_LIABILITIES' },
  { code: 'PROVISIONS', name: 'Provisions', nature: 'LIABILITY', parent: 'CURRENT_LIABILITIES' },
  { code: 'LOANS', name: 'Loans (Liability)', nature: 'LIABILITY' },
  { code: 'SECURED_LOANS', name: 'Secured Loans', nature: 'LIABILITY', parent: 'LOANS' },
  { code: 'UNSECURED_LOANS', name: 'Unsecured Loans', nature: 'LIABILITY', parent: 'LOANS' },
  { code: 'BANK_OD', name: 'Bank OD Accounts', nature: 'LIABILITY', parent: 'LOANS' },
  { code: 'SUSPENSE', name: 'Suspense Account', nature: 'LIABILITY' },
  { code: 'SALES_ACCOUNTS', name: 'Sales Accounts', nature: 'INCOME', isDirect: true },
  { code: 'DIRECT_INCOMES', name: 'Direct Incomes', nature: 'INCOME', isDirect: true },
  { code: 'INDIRECT_INCOMES', name: 'Indirect Incomes', nature: 'INCOME' },
  { code: 'PURCHASE_ACCOUNTS', name: 'Purchase Accounts', nature: 'EXPENSE', isDirect: true },
  { code: 'DIRECT_EXPENSES', name: 'Direct Expenses', nature: 'EXPENSE', isDirect: true },
  { code: 'INDIRECT_EXPENSES', name: 'Indirect Expenses', nature: 'EXPENSE' },
];

/** Ledgers the posting engine needs (systemKey) plus the usual daily expense heads. */
const DEFAULT_LEDGERS: Array<{ code: string; name: string; group: string; systemKey?: string; kind?: 'CASH' }> = [
  { code: 'CASH', name: 'Cash', group: 'CASH_IN_HAND', systemKey: 'CASH', kind: 'CASH' },
  { code: 'PETTY_CASH', name: 'Petty Cash', group: 'CASH_IN_HAND', systemKey: 'PETTY_CASH', kind: 'CASH' },
  { code: 'CAPITAL', name: 'Capital', group: 'CAPITAL', systemKey: 'CAPITAL' },
  { code: 'PURCHASE', name: 'Purchase', group: 'PURCHASE_ACCOUNTS', systemKey: 'PURCHASE' },
  { code: 'PURCHASE_RETURN', name: 'Purchase Returns', group: 'PURCHASE_ACCOUNTS', systemKey: 'PURCHASE_RETURN' },
  { code: 'SALES', name: 'Sales', group: 'SALES_ACCOUNTS', systemKey: 'SALES' },
  { code: 'SALES_RETURN', name: 'Sales Returns', group: 'SALES_ACCOUNTS', systemKey: 'SALES_RETURN' },
  { code: 'INPUT_CGST', name: 'Input CGST', group: 'DUTIES_TAXES', systemKey: 'INPUT_CGST' },
  { code: 'INPUT_SGST', name: 'Input SGST', group: 'DUTIES_TAXES', systemKey: 'INPUT_SGST' },
  { code: 'INPUT_IGST', name: 'Input IGST', group: 'DUTIES_TAXES', systemKey: 'INPUT_IGST' },
  { code: 'INPUT_CESS', name: 'Input Cess', group: 'DUTIES_TAXES', systemKey: 'INPUT_CESS' },
  { code: 'OUTPUT_CGST', name: 'Output CGST', group: 'DUTIES_TAXES', systemKey: 'OUTPUT_CGST' },
  { code: 'OUTPUT_SGST', name: 'Output SGST', group: 'DUTIES_TAXES', systemKey: 'OUTPUT_SGST' },
  { code: 'OUTPUT_IGST', name: 'Output IGST', group: 'DUTIES_TAXES', systemKey: 'OUTPUT_IGST' },
  { code: 'FREIGHT_INWARD', name: 'Freight Inward', group: 'DIRECT_EXPENSES', systemKey: 'FREIGHT_INWARD' },
  { code: 'PURCHASE_CHARGES', name: 'Purchase Other Charges', group: 'DIRECT_EXPENSES', systemKey: 'PURCHASE_CHARGES' },
  { code: 'SHIPPING_COLLECTED', name: 'Freight & Shipping Collected', group: 'INDIRECT_INCOMES', systemKey: 'SHIPPING_COLLECTED' },
  { code: 'SALES_CHARGES', name: 'Other Charges Collected', group: 'INDIRECT_INCOMES', systemKey: 'SALES_CHARGES' },
  { code: 'DISCOUNT_ALLOWED', name: 'Discount Allowed', group: 'INDIRECT_EXPENSES', systemKey: 'DISCOUNT_ALLOWED' },
  { code: 'DISCOUNT_RECEIVED', name: 'Discount Received', group: 'INDIRECT_INCOMES', systemKey: 'DISCOUNT_RECEIVED' },
  { code: 'ROUND_OFF', name: 'Round Off', group: 'INDIRECT_EXPENSES', systemKey: 'ROUND_OFF' },
  { code: 'TDS_PAYABLE', name: 'TDS Payable', group: 'DUTIES_TAXES', systemKey: 'TDS_PAYABLE' },
  { code: 'TDS_RECEIVABLE', name: 'TDS Receivable', group: 'LOANS_ADVANCES', systemKey: 'TDS_RECEIVABLE' },
  { code: 'SALARY_PAYABLE', name: 'Salary Payable', group: 'CURRENT_LIABILITIES', systemKey: 'SALARY_PAYABLE' },
  // Daily expense heads — ordinary ledgers the tenant can rename or deactivate.
  { code: 'EXP_ELECTRICITY', name: 'Electricity Charges (EB)', group: 'INDIRECT_EXPENSES' },
  { code: 'EXP_RENT', name: 'Rent', group: 'INDIRECT_EXPENSES' },
  { code: 'EXP_SALARY', name: 'Salary & Wages', group: 'INDIRECT_EXPENSES' },
  { code: 'EXP_TRANSPORT', name: 'Transport Charges', group: 'INDIRECT_EXPENSES' },
  { code: 'EXP_FUEL', name: 'Diesel & Fuel', group: 'INDIRECT_EXPENSES' },
  { code: 'EXP_TELEPHONE', name: 'Telephone & Internet', group: 'INDIRECT_EXPENSES' },
  { code: 'EXP_STATIONERY', name: 'Printing & Stationery', group: 'INDIRECT_EXPENSES' },
  { code: 'EXP_TEA', name: 'Tea & Refreshment', group: 'INDIRECT_EXPENSES' },
  { code: 'EXP_REPAIRS', name: 'Repairs & Maintenance', group: 'INDIRECT_EXPENSES' },
  { code: 'EXP_BANK_CHARGES', name: 'Bank Charges', group: 'INDIRECT_EXPENSES' },
  { code: 'EXP_TRAVEL', name: 'Travelling Expenses', group: 'INDIRECT_EXPENSES' },
  { code: 'EXP_OFFICE', name: 'Office Expenses', group: 'INDIRECT_EXPENSES' },
  { code: 'EXP_PROFESSIONAL', name: 'Professional Fees', group: 'INDIRECT_EXPENSES' },
];

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Creates the tenant's settings row, groups and default ledgers if missing.
 * Idempotent and safe to call on every request: once seeded it is one
 * primary-key lookup.
 */
export async function ensureAccountsSetup(tenantId: string) {
  const existing = await db.query.accSettings.findFirst({ where: eq(accSettings.tenantId, tenantId) });
  if (existing) return existing;

  await db.transaction(async (tx) => {
    // Serialise concurrent first-use for the same tenant.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'acc_setup:' + tenantId}))`);
    const again = await tx.query.accSettings.findFirst({ where: eq(accSettings.tenantId, tenantId) });
    if (again) return;

    const groupIds = new Map<string, string>();
    for (const [index, g] of DEFAULT_GROUPS.entries()) {
      const parent = g.parent ? DEFAULT_GROUPS.find((p) => p.code === g.parent) : undefined;
      const [row] = await tx
        .insert(accGroups)
        .values({
          tenantId,
          code: g.code,
          name: g.name,
          nature: g.nature,
          isDirect: g.isDirect ?? parent?.isDirect ?? false,
          parentId: g.parent ? groupIds.get(g.parent) : undefined,
          isSystem: true,
          sortOrder: index,
        })
        .onConflictDoNothing()
        .returning({ id: accGroups.id });
      const id = row?.id ?? (await tx.query.accGroups.findFirst({ where: and(eq(accGroups.tenantId, tenantId), eq(accGroups.code, g.code)) }))?.id;
      if (id) groupIds.set(g.code, id);
    }

    for (const l of DEFAULT_LEDGERS) {
      await tx
        .insert(accLedgers)
        .values({
          tenantId,
          code: l.code,
          name: l.name,
          groupId: groupIds.get(l.group)!,
          kind: l.kind ?? 'GENERAL',
          systemKey: l.systemKey,
          isSystem: Boolean(l.systemKey),
        })
        .onConflictDoNothing();
    }

    await tx.insert(accSettings).values({ tenantId, booksStartDate: today() }).onConflictDoNothing();
  });

  await syncPartyLedgers(tenantId);
  return (await db.query.accSettings.findFirst({ where: eq(accSettings.tenantId, tenantId) }))!;
}

export async function getAccountsSettings(tenantId: string) {
  const settings = await ensureAccountsSetup(tenantId);
  const bank = settings.defaultBankLedgerId
    ? await db.query.accLedgers.findFirst({ where: eq(accLedgers.id, settings.defaultBankLedgerId) })
    : undefined;
  return { ...settings, defaultBankLedgerName: bank?.name ?? null };
}

export async function updateAccountsSettings(tenantId: string, input: UpdateAccSettingsInput, userId: string) {
  await ensureAccountsSetup(tenantId);
  if (input.defaultBankLedgerId) {
    const bank = await db.query.accLedgers.findFirst({
      where: and(eq(accLedgers.id, input.defaultBankLedgerId), eq(accLedgers.tenantId, tenantId), isNull(accLedgers.deletedAt)),
    });
    if (!bank || bank.kind !== 'BANK') throw new ConflictError('Default bank must be a bank ledger');
  }
  await db
    .update(accSettings)
    .set({
      booksStartDate: input.booksStartDate,
      ...(input.defaultBankLedgerId !== undefined ? { defaultBankLedgerId: input.defaultBankLedgerId } : {}),
      updatedBy: userId,
      updatedAt: new Date(),
    })
    .where(eq(accSettings.tenantId, tenantId));
  return getAccountsSettings(tenantId);
}

/** Every supplier gets a Sundry Creditors ledger and every customer a Sundry Debtors one. */
export async function syncPartyLedgers(tenantId: string, conn: DbLike = db) {
  const groups = await conn
    .select({ id: accGroups.id, code: accGroups.code })
    .from(accGroups)
    .where(and(eq(accGroups.tenantId, tenantId), sql`${accGroups.code} in ('SUNDRY_CREDITORS', 'SUNDRY_DEBTORS')`));
  const creditors = groups.find((g) => g.code === 'SUNDRY_CREDITORS')?.id;
  const debtors = groups.find((g) => g.code === 'SUNDRY_DEBTORS')?.id;
  if (!creditors || !debtors) return;

  await conn.execute(sql`
    insert into acc_ledgers (tenant_id, code, name, group_id, kind, party_id, gstin)
    select s.tenant_id, left('S-' || s.supplier_code, 40), left(s.supplier_name, 200), ${creditors}, 'SUPPLIER', s.id, left(s.gst_number, 20)
    from ${suppliers} s
    where s.tenant_id = ${tenantId} and s.deleted_at is null
      and not exists (select 1 from acc_ledgers l where l.tenant_id = s.tenant_id and l.kind = 'SUPPLIER' and l.party_id = s.id and l.deleted_at is null)
    on conflict do nothing`);
  await conn.execute(sql`
    insert into acc_ledgers (tenant_id, code, name, group_id, kind, party_id)
    select c.tenant_id, left('C-' || c.customer_code, 40), left(c.customer_name, 200), ${debtors}, 'CUSTOMER', c.id
    from ${customers} c
    where c.tenant_id = ${tenantId} and c.deleted_at is null
      and not exists (select 1 from acc_ledgers l where l.tenant_id = c.tenant_id and l.kind = 'CUSTOMER' and l.party_id = c.id and l.deleted_at is null)
    on conflict do nothing`);
}

/** True when the super admin enabled Accounts for this tenant. Nothing posts otherwise. */
export async function isAccountsEnabled(tenantId: string): Promise<boolean> {
  const [row] = await db.select({ modules: tenants.enabledModules }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  return Array.isArray(row?.modules) && row.modules.includes('ACCOUNTS');
}

/** Gapless per-tenant counter for accounting numbers (EXP-00001, PMT-00001...), on the shared number_series table. */
export async function nextAccNumber(tx: DbLike, tenantId: string, key: string, prefix: string): Promise<string> {
  const docType = `ACC_${key}`;
  await tx
    .insert(numberSeries)
    .values({ tenantId, docType, prefix, nextNumber: 1, padding: 5 })
    .onConflictDoNothing({ target: [numberSeries.tenantId, numberSeries.docType], where: sql`financial_year_id is null` });
  const [row] = await tx
    .update(numberSeries)
    .set({ nextNumber: sql`${numberSeries.nextNumber} + 1`, updatedAt: new Date() })
    .where(and(eq(numberSeries.tenantId, tenantId), eq(numberSeries.docType, docType), sql`${numberSeries.financialYearId} is null`))
    .returning({ nextNumber: numberSeries.nextNumber, prefix: numberSeries.prefix, padding: numberSeries.padding });
  if (!row) throw new Error(`Failed to allocate ${docType} number`);
  return `${row.prefix}-${String(row.nextNumber - 1).padStart(row.padding, '0')}`;
}

/** The ledger the posting engine uses for a fixed role. */
export async function systemLedger(conn: DbLike, tenantId: string, systemKey: string) {
  const [row] = await conn
    .select({ id: accLedgers.id })
    .from(accLedgers)
    .where(and(eq(accLedgers.tenantId, tenantId), eq(accLedgers.systemKey, systemKey), isNull(accLedgers.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError(`System ledger ${systemKey}`);
  return row.id;
}

/** For Accounts API routes: the tenant must have the Accounts module enabled by the super admin. */
export async function requireAccountsModule(tenantId: string) {
  if (!(await isAccountsEnabled(tenantId))) throw new ForbiddenError('ACCOUNTS_MODULE');
}

/** Entries dated before the books start belong in opening balances, not vouchers. */
export async function assertNotBeforeBooks(tenantId: string, date: string) {
  const s = await db.query.accSettings.findFirst({ where: eq(accSettings.tenantId, tenantId) });
  if (s && date < s.booksStartDate) {
    throw new ConflictError(`Date is before the books start date (${s.booksStartDate}). Enter it in opening balances instead.`);
  }
}

/**
 * A ledger the posting engine needs but the tenant may not have yet (one per
 * payroll component, for instance). Looked up by system key, then by code;
 * created under the given group if neither exists.
 */
export async function ensureLedger(
  conn: DbLike,
  tenantId: string,
  spec: { systemKey: string; code: string; name: string; groupCode: string },
): Promise<string> {
  const find = async () => {
    const [byKey] = await conn
      .select({ id: accLedgers.id })
      .from(accLedgers)
      .where(and(eq(accLedgers.tenantId, tenantId), eq(accLedgers.systemKey, spec.systemKey), isNull(accLedgers.deletedAt)))
      .limit(1);
    if (byKey) return byKey.id;
    const [byCode] = await conn
      .select({ id: accLedgers.id })
      .from(accLedgers)
      .where(and(eq(accLedgers.tenantId, tenantId), eq(accLedgers.code, spec.code), isNull(accLedgers.deletedAt)))
      .limit(1);
    return byCode?.id;
  };
  const existing = await find();
  if (existing) return existing;
  const [group] = await conn
    .select({ id: accGroups.id })
    .from(accGroups)
    .where(and(eq(accGroups.tenantId, tenantId), eq(accGroups.code, spec.groupCode)))
    .limit(1);
  if (!group) throw new NotFoundError(`Account group ${spec.groupCode}`);
  await conn
    .insert(accLedgers)
    .values({ tenantId, code: spec.code.slice(0, 40), name: spec.name.slice(0, 200), groupId: group.id, systemKey: spec.systemKey.slice(0, 40), isSystem: true })
    .onConflictDoNothing();
  const created = await find();
  if (!created) throw new ConflictError(`Could not create ledger ${spec.name}`);
  return created;
}
