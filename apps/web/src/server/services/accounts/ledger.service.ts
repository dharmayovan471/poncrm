import { and, asc, eq, ilike, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type {
  AccLedgerListQuery,
  CreateAccGroupInput,
  CreateAccLedgerInput,
  SaveOpeningBalancesInput,
  UpdateAccGroupInput,
  UpdateAccLedgerInput,
} from '@pon/shared';
import { accExpenses, accGroups, accLedgers, accVoucherLines, db } from '../../db';
import { ConflictError, isUniqueViolation, NotFoundError } from '@/lib/http';
import { ensureAccountsSetup, nextAccNumber, syncPartyLedgers } from './setup.service';

/** Current balance, signed: positive = Dr. Opening balance plus every posted line. */
export const ledgerBalanceSql = sql<string>`(
  (case when ${accLedgers.openingType} = 'DR' then ${accLedgers.openingBalance} else -${accLedgers.openingBalance} end)
  + coalesce((
    select sum(l.debit - l.credit) from acc_voucher_lines l
    join acc_vouchers v on v.id = l.voucher_id
    where l.ledger_id = ${accLedgers.id} and v.status = 'POSTED'
  ), 0)
)`;

// ------------------------------------------------------------------ groups

export async function listGroups(tenantId: string) {
  await ensureAccountsSetup(tenantId);
  return db
    .select({
      id: accGroups.id,
      code: accGroups.code,
      name: accGroups.name,
      parentId: accGroups.parentId,
      nature: accGroups.nature,
      isDirect: accGroups.isDirect,
      isSystem: accGroups.isSystem,
      sortOrder: accGroups.sortOrder,
      ledgerCount: sql<number>`(select count(*)::int from acc_ledgers l where l.group_id = ${accGroups.id} and l.deleted_at is null)`,
    })
    .from(accGroups)
    .where(eq(accGroups.tenantId, tenantId))
    .orderBy(asc(accGroups.sortOrder), asc(accGroups.name));
}

/** A new group always sits under an existing one and inherits its nature (and Trading/P&L placement). */
export async function createGroup(tenantId: string, input: CreateAccGroupInput, userId: string) {
  await ensureAccountsSetup(tenantId);
  const parent = await db.query.accGroups.findFirst({ where: and(eq(accGroups.id, input.parentId), eq(accGroups.tenantId, tenantId)) });
  if (!parent) throw new NotFoundError('Parent group');
  const code = `G_${input.name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 30)}_${Date.now().toString(36).slice(-4).toUpperCase()}`;
  try {
    const [row] = await db
      .insert(accGroups)
      .values({
        tenantId,
        code,
        name: input.name,
        parentId: parent.id,
        nature: parent.nature,
        isDirect: parent.isDirect,
        sortOrder: parent.sortOrder,
        createdBy: userId,
      })
      .returning();
    return row!;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError('A group with this name already exists');
    throw error;
  }
}

export async function updateGroup(tenantId: string, id: string, input: UpdateAccGroupInput) {
  const group = await db.query.accGroups.findFirst({ where: and(eq(accGroups.id, id), eq(accGroups.tenantId, tenantId)) });
  if (!group) throw new NotFoundError('Group');
  if (group.isSystem) throw new ConflictError('Standard groups cannot be renamed');
  try {
    const [row] = await db.update(accGroups).set({ name: input.name, updatedAt: new Date() }).where(eq(accGroups.id, id)).returning();
    return row!;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError('A group with this name already exists');
    throw error;
  }
}

export async function deleteGroup(tenantId: string, id: string) {
  const group = await db.query.accGroups.findFirst({ where: and(eq(accGroups.id, id), eq(accGroups.tenantId, tenantId)) });
  if (!group) throw new NotFoundError('Group');
  if (group.isSystem) throw new ConflictError('Standard groups cannot be deleted');
  const [used] = await db.execute<{ n: number }>(sql`
    select (select count(*) from acc_ledgers where group_id = ${id} and deleted_at is null)
         + (select count(*) from acc_groups where parent_id = ${id}) as n`).then((r) => r.rows);
  if (Number(used?.n ?? 0) > 0) throw new ConflictError('Move or delete the ledgers and sub-groups under this group first');
  await db.delete(accGroups).where(eq(accGroups.id, id));
}

// ----------------------------------------------------------------- ledgers

export async function listLedgers(tenantId: string, query: AccLedgerListQuery) {
  await ensureAccountsSetup(tenantId);
  await syncPartyLedgers(tenantId);

  const conditions: SQL[] = [eq(accLedgers.tenantId, tenantId), isNull(accLedgers.deletedAt)];
  if (!query.includeInactive) conditions.push(eq(accLedgers.isActive, true));
  if (query.groupId) conditions.push(eq(accLedgers.groupId, query.groupId));
  if (query.kind) conditions.push(eq(accLedgers.kind, query.kind));
  if (query.kinds) {
    const kinds = query.kinds.split(',').map((k) => k.trim()).filter(Boolean);
    if (kinds.length) conditions.push(inArray(accLedgers.kind, kinds as Array<'CASH'>));
  }
  if (query.search) conditions.push(or(ilike(accLedgers.name, `%${query.search}%`), ilike(accLedgers.code, `%${query.search}%`))!);

  return db
    .select({
      id: accLedgers.id,
      code: accLedgers.code,
      name: accLedgers.name,
      groupId: accLedgers.groupId,
      groupName: accGroups.name,
      groupCode: accGroups.code,
      nature: accGroups.nature,
      kind: accLedgers.kind,
      systemKey: accLedgers.systemKey,
      partyId: accLedgers.partyId,
      gstin: accLedgers.gstin,
      bankName: accLedgers.bankName,
      accountNumber: accLedgers.accountNumber,
      ifsc: accLedgers.ifsc,
      branch: accLedgers.branch,
      openingBalance: accLedgers.openingBalance,
      openingType: accLedgers.openingType,
      isActive: accLedgers.isActive,
      isSystem: accLedgers.isSystem,
      notes: accLedgers.notes,
      balance: ledgerBalanceSql,
    })
    .from(accLedgers)
    .innerJoin(accGroups, eq(accGroups.id, accLedgers.groupId))
    .where(and(...conditions))
    .orderBy(asc(accGroups.sortOrder), asc(accLedgers.name))
    .limit(2000);
}

async function loadLedger(tenantId: string, id: string) {
  const ledger = await db.query.accLedgers.findFirst({
    where: and(eq(accLedgers.id, id), eq(accLedgers.tenantId, tenantId), isNull(accLedgers.deletedAt)),
  });
  if (!ledger) throw new NotFoundError('Ledger');
  return ledger;
}

async function assertGroup(tenantId: string, groupId: string) {
  const group = await db.query.accGroups.findFirst({ where: and(eq(accGroups.id, groupId), eq(accGroups.tenantId, tenantId)) });
  if (!group) throw new NotFoundError('Group');
  return group;
}

export async function createLedger(tenantId: string, input: CreateAccLedgerInput, userId: string) {
  await ensureAccountsSetup(tenantId);
  await assertGroup(tenantId, input.groupId);
  const code = await nextAccNumber(db, tenantId, 'LEDGER', 'L');
  const [row] = await db
    .insert(accLedgers)
    .values({
      tenantId,
      code,
      name: input.name,
      groupId: input.groupId,
      kind: input.kind,
      gstin: input.gstin,
      bankName: input.bankName,
      accountNumber: input.accountNumber,
      ifsc: input.ifsc,
      branch: input.branch,
      openingBalance: input.openingBalance.toFixed(2),
      openingType: input.openingType,
      notes: input.notes,
      createdBy: userId,
      updatedBy: userId,
    })
    .returning();
  return row!;
}

/**
 * System and party ledgers keep their group and type: the posting engine and
 * the supplier/customer link depend on them. Their opening balance, notes and
 * (for system ledgers) display name can still change.
 */
export async function updateLedger(tenantId: string, id: string, input: UpdateAccLedgerInput, userId: string) {
  const ledger = await loadLedger(tenantId, id);
  const locked = ledger.isSystem || ledger.kind === 'SUPPLIER' || ledger.kind === 'CUSTOMER';
  if (locked && ((input.groupId && input.groupId !== ledger.groupId) || (input.kind && input.kind !== ledger.kind))) {
    throw new ConflictError('The group and type of system and party ledgers cannot be changed');
  }
  if (input.groupId) await assertGroup(tenantId, input.groupId);
  if (ledger.isSystem && input.isActive === false) throw new ConflictError('System ledgers cannot be deactivated');

  const [row] = await db
    .update(accLedgers)
    .set({
      ...(input.name !== undefined && ledger.kind !== 'SUPPLIER' && ledger.kind !== 'CUSTOMER' ? { name: input.name } : {}),
      ...(input.groupId !== undefined && !locked ? { groupId: input.groupId } : {}),
      ...(input.kind !== undefined && !locked ? { kind: input.kind } : {}),
      ...(input.gstin !== undefined ? { gstin: input.gstin ?? null } : {}),
      ...(input.bankName !== undefined ? { bankName: input.bankName ?? null } : {}),
      ...(input.accountNumber !== undefined ? { accountNumber: input.accountNumber ?? null } : {}),
      ...(input.ifsc !== undefined ? { ifsc: input.ifsc ?? null } : {}),
      ...(input.branch !== undefined ? { branch: input.branch ?? null } : {}),
      ...(input.openingBalance !== undefined ? { openingBalance: input.openingBalance.toFixed(2) } : {}),
      ...(input.openingType !== undefined ? { openingType: input.openingType } : {}),
      ...(input.notes !== undefined ? { notes: input.notes ?? null } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      updatedBy: userId,
      updatedAt: new Date(),
    })
    .where(eq(accLedgers.id, id))
    .returning();
  return row!;
}

/** Only an unused, hand-made ledger can be deleted; anything with entries should be deactivated instead. */
export async function deleteLedger(tenantId: string, id: string, userId: string) {
  const ledger = await loadLedger(tenantId, id);
  if (ledger.isSystem || ledger.kind === 'SUPPLIER' || ledger.kind === 'CUSTOMER') {
    throw new ConflictError('System and party ledgers cannot be deleted');
  }
  const [[lines], [expenses]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(accVoucherLines).where(eq(accVoucherLines.ledgerId, id)),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(accExpenses)
      .where(or(eq(accExpenses.expenseLedgerId, id), eq(accExpenses.paidFromLedgerId, id), eq(accExpenses.creditorLedgerId, id))),
  ]);
  if ((lines?.n ?? 0) > 0 || (expenses?.n ?? 0) > 0) throw new ConflictError('This ledger has entries. Deactivate it instead.');
  await db.update(accLedgers).set({ deletedAt: new Date(), updatedBy: userId, updatedAt: new Date() }).where(eq(accLedgers.id, id));
}

// --------------------------------------------------------- opening balances

/** Balance-sheet ledgers only: income and expense ledgers always start a year at zero. */
export async function listOpeningBalances(tenantId: string) {
  const ledgers = await listLedgers(tenantId, {});
  const rows = ledgers.filter((l) => l.nature === 'ASSET' || l.nature === 'LIABILITY' || l.nature === 'EQUITY');
  const totalDr = rows.filter((r) => r.openingType === 'DR').reduce((s, r) => s + Number(r.openingBalance), 0);
  const totalCr = rows.filter((r) => r.openingType === 'CR').reduce((s, r) => s + Number(r.openingBalance), 0);
  return { rows, totalDr: totalDr.toFixed(2), totalCr: totalCr.toFixed(2), difference: (totalDr - totalCr).toFixed(2) };
}

export async function saveOpeningBalances(tenantId: string, input: SaveOpeningBalancesInput, userId: string) {
  await db.transaction(async (tx) => {
    for (const row of input.rows) {
      await tx
        .update(accLedgers)
        .set({ openingBalance: row.openingBalance.toFixed(2), openingType: row.openingType, updatedBy: userId, updatedAt: new Date() })
        .where(and(eq(accLedgers.id, row.ledgerId), eq(accLedgers.tenantId, tenantId), isNull(accLedgers.deletedAt)));
    }
  });
  return listOpeningBalances(tenantId);
}
