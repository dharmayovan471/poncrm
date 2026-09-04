import { and, asc, count, eq, ilike, isNull, ne, or } from 'drizzle-orm';
import type {
  CreateApprovalWorkflowRuleInput,
  CreateBankAccountInput,
  CreateBankInput,
  CreateChartOfAccountInput,
  CreateDriverInput,
  CreateHolidayInput,
  CreateSalaryComponentInput,
  CreateTdsRateInput,
  CreateTemplateInput,
  CreateTransporterInput,
  CreateVehicleInput,
  SetupMasterListQuery,
  UpdateApprovalWorkflowRuleInput,
  UpdateBankAccountInput,
  UpdateBankInput,
  UpdateChartOfAccountInput,
  UpdateDriverInput,
  UpdateHolidayInput,
  UpdateSalaryComponentInput,
  UpdateTdsRateInput,
  UpdateTemplateInput,
  UpdateTransporterInput,
  UpdateVehicleInput,
} from '@pon/shared';
import {
  accountGroups,
  approvalWorkflowRules,
  bankAccounts,
  banks,
  chartOfAccounts,
  db,
  drivers,
  holidays,
  roles,
  salaryComponents,
  tdsRates,
  templates,
  transporters,
  vehicles,
  vehicleTypes,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';

function paginate(query: SetupMasterListQuery) {
  return { limit: query.pageSize, offset: (query.page - 1) * query.pageSize };
}
function totalPages(total: number, pageSize: number) {
  return Math.max(1, Math.ceil(total / pageSize));
}

/* ------------------------------------------------------------------ */
/* Drivers                                                             */
/* ------------------------------------------------------------------ */

export async function listDrivers(tenantId: string, query: SetupMasterListQuery) {
  const conditions = [eq(drivers.tenantId, tenantId), isNull(drivers.deletedAt)];
  if (query.search) conditions.push(ilike(drivers.name, `%${query.search}%`));
  if (query.isActive !== undefined) conditions.push(eq(drivers.isActive, query.isActive));
  const where = and(...conditions);
  const { limit, offset } = paginate(query);

  const [items, totalRows] = await Promise.all([
    db.select().from(drivers).where(where).orderBy(asc(drivers.name)).limit(limit).offset(offset),
    db.select({ total: count() }).from(drivers).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: totalPages(total, query.pageSize) };
}

export async function getDriverById(tenantId: string, id: string) {
  const [row] = await db.select().from(drivers).where(and(eq(drivers.id, id), eq(drivers.tenantId, tenantId), isNull(drivers.deletedAt)));
  if (!row) throw new NotFoundError('Driver');
  return row;
}

export async function createDriver(tenantId: string, input: CreateDriverInput, createdBy: string) {
  const [row] = await db.insert(drivers).values({ ...input, tenantId, createdBy }).returning();
  return row!;
}

export async function updateDriver(tenantId: string, id: string, input: UpdateDriverInput, updatedBy: string) {
  const existing = await getDriverById(tenantId, id);
  const [updated] = await db
    .update(drivers)
    .set({ ...input, updatedBy, updatedAt: new Date() })
    .where(and(eq(drivers.id, id), eq(drivers.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}

export async function deleteDriver(tenantId: string, id: string, deletedBy: string) {
  const existing = await getDriverById(tenantId, id);
  const [inUse] = await db.select({ id: vehicles.id }).from(vehicles).where(and(eq(vehicles.driverId, id), eq(vehicles.tenantId, tenantId), isNull(vehicles.deletedAt))).limit(1);
  if (inUse) throw new ConflictError(`Driver "${existing.name}" is still assigned to a vehicle — deactivate instead of deleting`);
  await db.update(drivers).set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() }).where(and(eq(drivers.id, id), eq(drivers.tenantId, tenantId)));
  return existing;
}

/* ------------------------------------------------------------------ */
/* Vehicles                                                            */
/* ------------------------------------------------------------------ */

export async function listVehicles(tenantId: string, query: SetupMasterListQuery) {
  const conditions = [eq(vehicles.tenantId, tenantId), isNull(vehicles.deletedAt)];
  if (query.search) conditions.push(ilike(vehicles.vehicleNumber, `%${query.search}%`));
  if (query.isActive !== undefined) conditions.push(eq(vehicles.isActive, query.isActive));
  const where = and(...conditions);
  const { limit, offset } = paginate(query);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: vehicles.id,
        vehicleNumber: vehicles.vehicleNumber,
        vehicleTypeId: vehicles.vehicleTypeId,
        vehicleTypeName: vehicleTypes.name,
        capacity: vehicles.capacity,
        driverId: vehicles.driverId,
        driverName: drivers.name,
        isActive: vehicles.isActive,
        createdAt: vehicles.createdAt,
      })
      .from(vehicles)
      .leftJoin(vehicleTypes, eq(vehicleTypes.id, vehicles.vehicleTypeId))
      .leftJoin(drivers, eq(drivers.id, vehicles.driverId))
      .where(where)
      .orderBy(asc(vehicles.vehicleNumber))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(vehicles).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: totalPages(total, query.pageSize) };
}

export async function getVehicleById(tenantId: string, id: string) {
  const [row] = await db.select().from(vehicles).where(and(eq(vehicles.id, id), eq(vehicles.tenantId, tenantId), isNull(vehicles.deletedAt)));
  if (!row) throw new NotFoundError('Vehicle');
  return row;
}

export async function createVehicle(tenantId: string, input: CreateVehicleInput, createdBy: string) {
  const { capacity, ...rest } = input;
  const [row] = await db
    .insert(vehicles)
    .values({ ...rest, capacity: capacity !== undefined ? capacity.toString() : undefined, tenantId, createdBy })
    .returning();
  return row!;
}

export async function updateVehicle(tenantId: string, id: string, input: UpdateVehicleInput, updatedBy: string) {
  const existing = await getVehicleById(tenantId, id);
  const { capacity, ...rest } = input;
  const [updated] = await db
    .update(vehicles)
    .set({ ...rest, capacity: capacity !== undefined ? capacity.toString() : undefined, updatedBy, updatedAt: new Date() })
    .where(and(eq(vehicles.id, id), eq(vehicles.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}

export async function deleteVehicle(tenantId: string, id: string, deletedBy: string) {
  const existing = await getVehicleById(tenantId, id);
  await db.update(vehicles).set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() }).where(and(eq(vehicles.id, id), eq(vehicles.tenantId, tenantId)));
  return existing;
}

/* ------------------------------------------------------------------ */
/* Transporters                                                        */
/* ------------------------------------------------------------------ */

async function assertTransporterCodeAvailable(tenantId: string, code: string, excludeId?: string) {
  const conditions = [eq(transporters.tenantId, tenantId), eq(transporters.code, code), isNull(transporters.deletedAt)];
  if (excludeId) conditions.push(ne(transporters.id, excludeId));
  const [existing] = await db.select({ id: transporters.id }).from(transporters).where(and(...conditions)).limit(1);
  if (existing) throw new ConflictError(`Transporter code "${code}" is already in use`);
}

export async function listTransporters(tenantId: string, query: SetupMasterListQuery) {
  const conditions = [eq(transporters.tenantId, tenantId), isNull(transporters.deletedAt)];
  if (query.search) conditions.push(or(ilike(transporters.name, `%${query.search}%`), ilike(transporters.code, `%${query.search}%`))!);
  if (query.isActive !== undefined) conditions.push(eq(transporters.isActive, query.isActive));
  const where = and(...conditions);
  const { limit, offset } = paginate(query);

  const [items, totalRows] = await Promise.all([
    db.select().from(transporters).where(where).orderBy(asc(transporters.name)).limit(limit).offset(offset),
    db.select({ total: count() }).from(transporters).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: totalPages(total, query.pageSize) };
}

export async function getTransporterById(tenantId: string, id: string) {
  const [row] = await db.select().from(transporters).where(and(eq(transporters.id, id), eq(transporters.tenantId, tenantId), isNull(transporters.deletedAt)));
  if (!row) throw new NotFoundError('Transporter');
  return row;
}

export async function createTransporter(tenantId: string, input: CreateTransporterInput, createdBy: string) {
  await assertTransporterCodeAvailable(tenantId, input.code);
  const [row] = await db.insert(transporters).values({ ...input, tenantId, createdBy }).returning();
  return row!;
}

export async function updateTransporter(tenantId: string, id: string, input: UpdateTransporterInput, updatedBy: string) {
  const existing = await getTransporterById(tenantId, id);
  if (input.code && input.code !== existing.code) await assertTransporterCodeAvailable(tenantId, input.code, id);
  const [updated] = await db
    .update(transporters)
    .set({ ...input, updatedBy, updatedAt: new Date() })
    .where(and(eq(transporters.id, id), eq(transporters.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}

export async function deleteTransporter(tenantId: string, id: string, deletedBy: string) {
  const existing = await getTransporterById(tenantId, id);
  await db.update(transporters).set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() }).where(and(eq(transporters.id, id), eq(transporters.tenantId, tenantId)));
  return existing;
}

/* ------------------------------------------------------------------ */
/* Holidays                                                             */
/* ------------------------------------------------------------------ */

export async function listHolidays(tenantId: string, query: SetupMasterListQuery) {
  const conditions = [eq(holidays.tenantId, tenantId), isNull(holidays.deletedAt)];
  if (query.search) conditions.push(ilike(holidays.name, `%${query.search}%`));
  if (query.isActive !== undefined) conditions.push(eq(holidays.isActive, query.isActive));
  const where = and(...conditions);
  const { limit, offset } = paginate(query);

  const [items, totalRows] = await Promise.all([
    db.select().from(holidays).where(where).orderBy(asc(holidays.holidayDate)).limit(limit).offset(offset),
    db.select({ total: count() }).from(holidays).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: totalPages(total, query.pageSize) };
}

export async function getHolidayById(tenantId: string, id: string) {
  const [row] = await db.select().from(holidays).where(and(eq(holidays.id, id), eq(holidays.tenantId, tenantId), isNull(holidays.deletedAt)));
  if (!row) throw new NotFoundError('Holiday');
  return row;
}

export async function createHoliday(tenantId: string, input: CreateHolidayInput, createdBy: string) {
  const [row] = await db.insert(holidays).values({ ...input, tenantId, createdBy }).returning();
  return row!;
}

export async function updateHoliday(tenantId: string, id: string, input: UpdateHolidayInput, updatedBy: string) {
  const existing = await getHolidayById(tenantId, id);
  const [updated] = await db
    .update(holidays)
    .set({ ...input, updatedBy, updatedAt: new Date() })
    .where(and(eq(holidays.id, id), eq(holidays.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}

export async function deleteHoliday(tenantId: string, id: string, deletedBy: string) {
  const existing = await getHolidayById(tenantId, id);
  await db.update(holidays).set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() }).where(and(eq(holidays.id, id), eq(holidays.tenantId, tenantId)));
  return existing;
}

/* ------------------------------------------------------------------ */
/* Salary Components                                                   */
/* ------------------------------------------------------------------ */

async function assertSalaryComponentCodeAvailable(tenantId: string, code: string, excludeId?: string) {
  const conditions = [eq(salaryComponents.tenantId, tenantId), eq(salaryComponents.code, code), isNull(salaryComponents.deletedAt)];
  if (excludeId) conditions.push(ne(salaryComponents.id, excludeId));
  const [existing] = await db.select({ id: salaryComponents.id }).from(salaryComponents).where(and(...conditions)).limit(1);
  if (existing) throw new ConflictError(`Salary component code "${code}" is already in use`);
}

export async function listSalaryComponents(tenantId: string, query: SetupMasterListQuery) {
  const conditions = [eq(salaryComponents.tenantId, tenantId), isNull(salaryComponents.deletedAt)];
  if (query.search) conditions.push(or(ilike(salaryComponents.name, `%${query.search}%`), ilike(salaryComponents.code, `%${query.search}%`))!);
  if (query.isActive !== undefined) conditions.push(eq(salaryComponents.isActive, query.isActive));
  const where = and(...conditions);
  const { limit, offset } = paginate(query);

  const [items, totalRows] = await Promise.all([
    db.select().from(salaryComponents).where(where).orderBy(asc(salaryComponents.name)).limit(limit).offset(offset),
    db.select({ total: count() }).from(salaryComponents).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: totalPages(total, query.pageSize) };
}

export async function getSalaryComponentById(tenantId: string, id: string) {
  const [row] = await db.select().from(salaryComponents).where(and(eq(salaryComponents.id, id), eq(salaryComponents.tenantId, tenantId), isNull(salaryComponents.deletedAt)));
  if (!row) throw new NotFoundError('Salary component');
  return row;
}

export async function createSalaryComponent(tenantId: string, input: CreateSalaryComponentInput, createdBy: string) {
  await assertSalaryComponentCodeAvailable(tenantId, input.code);
  const [row] = await db.insert(salaryComponents).values({ ...input, tenantId, createdBy }).returning();
  return row!;
}

export async function updateSalaryComponent(tenantId: string, id: string, input: UpdateSalaryComponentInput, updatedBy: string) {
  const existing = await getSalaryComponentById(tenantId, id);
  if (input.code && input.code !== existing.code) await assertSalaryComponentCodeAvailable(tenantId, input.code, id);
  const [updated] = await db
    .update(salaryComponents)
    .set({ ...input, updatedBy, updatedAt: new Date() })
    .where(and(eq(salaryComponents.id, id), eq(salaryComponents.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}

export async function deleteSalaryComponent(tenantId: string, id: string, deletedBy: string) {
  const existing = await getSalaryComponentById(tenantId, id);
  await db.update(salaryComponents).set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() }).where(and(eq(salaryComponents.id, id), eq(salaryComponents.tenantId, tenantId)));
  return existing;
}

/* ------------------------------------------------------------------ */
/* Chart of Accounts                                                    */
/* ------------------------------------------------------------------ */

async function assertAccountCodeAvailable(tenantId: string, code: string, excludeId?: string) {
  const conditions = [eq(chartOfAccounts.tenantId, tenantId), eq(chartOfAccounts.code, code), isNull(chartOfAccounts.deletedAt)];
  if (excludeId) conditions.push(ne(chartOfAccounts.id, excludeId));
  const [existing] = await db.select({ id: chartOfAccounts.id }).from(chartOfAccounts).where(and(...conditions)).limit(1);
  if (existing) throw new ConflictError(`Account code "${code}" is already in use`);
}

export async function listChartOfAccounts(tenantId: string, query: SetupMasterListQuery) {
  const conditions = [eq(chartOfAccounts.tenantId, tenantId), isNull(chartOfAccounts.deletedAt)];
  if (query.search) conditions.push(or(ilike(chartOfAccounts.name, `%${query.search}%`), ilike(chartOfAccounts.code, `%${query.search}%`))!);
  if (query.isActive !== undefined) conditions.push(eq(chartOfAccounts.isActive, query.isActive));
  const where = and(...conditions);
  const { limit, offset } = paginate(query);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: chartOfAccounts.id,
        code: chartOfAccounts.code,
        name: chartOfAccounts.name,
        accountGroupId: chartOfAccounts.accountGroupId,
        accountGroupName: accountGroups.name,
        parentId: chartOfAccounts.parentId,
        accountType: chartOfAccounts.accountType,
        isActive: chartOfAccounts.isActive,
        createdAt: chartOfAccounts.createdAt,
      })
      .from(chartOfAccounts)
      .leftJoin(accountGroups, eq(accountGroups.id, chartOfAccounts.accountGroupId))
      .where(where)
      .orderBy(asc(chartOfAccounts.code))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(chartOfAccounts).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: totalPages(total, query.pageSize) };
}

export async function getChartOfAccountById(tenantId: string, id: string) {
  const [row] = await db.select().from(chartOfAccounts).where(and(eq(chartOfAccounts.id, id), eq(chartOfAccounts.tenantId, tenantId), isNull(chartOfAccounts.deletedAt)));
  if (!row) throw new NotFoundError('Account');
  return row;
}

export async function createChartOfAccount(tenantId: string, input: CreateChartOfAccountInput, createdBy: string) {
  await assertAccountCodeAvailable(tenantId, input.code);
  const [row] = await db.insert(chartOfAccounts).values({ ...input, tenantId, createdBy }).returning();
  return row!;
}

export async function updateChartOfAccount(tenantId: string, id: string, input: UpdateChartOfAccountInput, updatedBy: string) {
  const existing = await getChartOfAccountById(tenantId, id);
  if (input.code && input.code !== existing.code) await assertAccountCodeAvailable(tenantId, input.code, id);
  if (input.parentId === id) throw new ConflictError('An account cannot be its own parent');
  const [updated] = await db
    .update(chartOfAccounts)
    .set({ ...input, updatedBy, updatedAt: new Date() })
    .where(and(eq(chartOfAccounts.id, id), eq(chartOfAccounts.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}

export async function deleteChartOfAccount(tenantId: string, id: string, deletedBy: string) {
  const existing = await getChartOfAccountById(tenantId, id);
  const [hasChildren] = await db.select({ id: chartOfAccounts.id }).from(chartOfAccounts).where(and(eq(chartOfAccounts.parentId, id), eq(chartOfAccounts.tenantId, tenantId), isNull(chartOfAccounts.deletedAt))).limit(1);
  if (hasChildren) throw new ConflictError(`Account "${existing.code}" still has child accounts — remove or reassign them first`);
  await db.update(chartOfAccounts).set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() }).where(and(eq(chartOfAccounts.id, id), eq(chartOfAccounts.tenantId, tenantId)));
  return existing;
}

/* ------------------------------------------------------------------ */
/* TDS Rates                                                            */
/* ------------------------------------------------------------------ */

async function assertTdsCodeAvailable(tenantId: string, code: string, excludeId?: string) {
  const conditions = [eq(tdsRates.tenantId, tenantId), eq(tdsRates.code, code), isNull(tdsRates.deletedAt)];
  if (excludeId) conditions.push(ne(tdsRates.id, excludeId));
  const [existing] = await db.select({ id: tdsRates.id }).from(tdsRates).where(and(...conditions)).limit(1);
  if (existing) throw new ConflictError(`TDS rate code "${code}" is already in use`);
}

export async function listTdsRates(tenantId: string, query: SetupMasterListQuery) {
  const conditions = [eq(tdsRates.tenantId, tenantId), isNull(tdsRates.deletedAt)];
  if (query.search) conditions.push(or(ilike(tdsRates.name, `%${query.search}%`), ilike(tdsRates.code, `%${query.search}%`))!);
  if (query.isActive !== undefined) conditions.push(eq(tdsRates.isActive, query.isActive));
  const where = and(...conditions);
  const { limit, offset } = paginate(query);

  const [items, totalRows] = await Promise.all([
    db.select().from(tdsRates).where(where).orderBy(asc(tdsRates.name)).limit(limit).offset(offset),
    db.select({ total: count() }).from(tdsRates).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: totalPages(total, query.pageSize) };
}

export async function getTdsRateById(tenantId: string, id: string) {
  const [row] = await db.select().from(tdsRates).where(and(eq(tdsRates.id, id), eq(tdsRates.tenantId, tenantId), isNull(tdsRates.deletedAt)));
  if (!row) throw new NotFoundError('TDS rate');
  return row;
}

export async function createTdsRate(tenantId: string, input: CreateTdsRateInput, createdBy: string) {
  await assertTdsCodeAvailable(tenantId, input.code);
  const [row] = await db.insert(tdsRates).values({ ...input, ratePercent: input.ratePercent.toString(), tenantId, createdBy }).returning();
  return row!;
}

export async function updateTdsRate(tenantId: string, id: string, input: UpdateTdsRateInput, updatedBy: string) {
  const existing = await getTdsRateById(tenantId, id);
  if (input.code && input.code !== existing.code) await assertTdsCodeAvailable(tenantId, input.code, id);
  const { ratePercent, ...rest } = input;
  const [updated] = await db
    .update(tdsRates)
    .set({ ...rest, ...(ratePercent !== undefined ? { ratePercent: ratePercent.toString() } : {}), updatedBy, updatedAt: new Date() })
    .where(and(eq(tdsRates.id, id), eq(tdsRates.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}

export async function deleteTdsRate(tenantId: string, id: string, deletedBy: string) {
  const existing = await getTdsRateById(tenantId, id);
  await db.update(tdsRates).set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() }).where(and(eq(tdsRates.id, id), eq(tdsRates.tenantId, tenantId)));
  return existing;
}

/* ------------------------------------------------------------------ */
/* Banks / Bank Accounts                                                */
/* ------------------------------------------------------------------ */

async function assertBankCodeAvailable(tenantId: string, code: string, excludeId?: string) {
  const conditions = [eq(banks.tenantId, tenantId), eq(banks.code, code), isNull(banks.deletedAt)];
  if (excludeId) conditions.push(ne(banks.id, excludeId));
  const [existing] = await db.select({ id: banks.id }).from(banks).where(and(...conditions)).limit(1);
  if (existing) throw new ConflictError(`Bank code "${code}" is already in use`);
}

export async function listBanks(tenantId: string, query: SetupMasterListQuery) {
  const conditions = [eq(banks.tenantId, tenantId), isNull(banks.deletedAt)];
  if (query.search) conditions.push(or(ilike(banks.name, `%${query.search}%`), ilike(banks.code, `%${query.search}%`))!);
  if (query.isActive !== undefined) conditions.push(eq(banks.isActive, query.isActive));
  const where = and(...conditions);
  const { limit, offset } = paginate(query);

  const [items, totalRows] = await Promise.all([
    db.select().from(banks).where(where).orderBy(asc(banks.name)).limit(limit).offset(offset),
    db.select({ total: count() }).from(banks).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: totalPages(total, query.pageSize) };
}

export async function getBankById(tenantId: string, id: string) {
  const [row] = await db.select().from(banks).where(and(eq(banks.id, id), eq(banks.tenantId, tenantId), isNull(banks.deletedAt)));
  if (!row) throw new NotFoundError('Bank');
  return row;
}

export async function createBank(tenantId: string, input: CreateBankInput, createdBy: string) {
  await assertBankCodeAvailable(tenantId, input.code);
  const [row] = await db.insert(banks).values({ ...input, tenantId, createdBy }).returning();
  return row!;
}

export async function updateBank(tenantId: string, id: string, input: UpdateBankInput, updatedBy: string) {
  const existing = await getBankById(tenantId, id);
  if (input.code && input.code !== existing.code) await assertBankCodeAvailable(tenantId, input.code, id);
  const [updated] = await db
    .update(banks)
    .set({ ...input, updatedBy, updatedAt: new Date() })
    .where(and(eq(banks.id, id), eq(banks.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}

export async function deleteBank(tenantId: string, id: string, deletedBy: string) {
  const existing = await getBankById(tenantId, id);
  const [inUse] = await db.select({ id: bankAccounts.id }).from(bankAccounts).where(and(eq(bankAccounts.bankId, id), eq(bankAccounts.tenantId, tenantId), isNull(bankAccounts.deletedAt))).limit(1);
  if (inUse) throw new ConflictError(`Bank "${existing.name}" still has accounts under it — remove them first`);
  await db.update(banks).set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() }).where(and(eq(banks.id, id), eq(banks.tenantId, tenantId)));
  return existing;
}

export async function listBankAccounts(tenantId: string, query: SetupMasterListQuery) {
  const conditions = [eq(bankAccounts.tenantId, tenantId), isNull(bankAccounts.deletedAt)];
  if (query.search) conditions.push(ilike(bankAccounts.accountNumber, `%${query.search}%`));
  if (query.isActive !== undefined) conditions.push(eq(bankAccounts.isActive, query.isActive));
  const where = and(...conditions);
  const { limit, offset } = paginate(query);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: bankAccounts.id,
        bankId: bankAccounts.bankId,
        bankName: banks.name,
        accountNumber: bankAccounts.accountNumber,
        ifsc: bankAccounts.ifsc,
        branch: bankAccounts.branch,
        isActive: bankAccounts.isActive,
        createdAt: bankAccounts.createdAt,
      })
      .from(bankAccounts)
      .innerJoin(banks, eq(banks.id, bankAccounts.bankId))
      .where(where)
      .orderBy(asc(bankAccounts.accountNumber))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(bankAccounts).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: totalPages(total, query.pageSize) };
}

export async function getBankAccountById(tenantId: string, id: string) {
  const [row] = await db.select().from(bankAccounts).where(and(eq(bankAccounts.id, id), eq(bankAccounts.tenantId, tenantId), isNull(bankAccounts.deletedAt)));
  if (!row) throw new NotFoundError('Bank account');
  return row;
}

export async function createBankAccount(tenantId: string, input: CreateBankAccountInput, createdBy: string) {
  await getBankById(tenantId, input.bankId);
  const [row] = await db.insert(bankAccounts).values({ ...input, tenantId, createdBy }).returning();
  return row!;
}

export async function updateBankAccount(tenantId: string, id: string, input: UpdateBankAccountInput, updatedBy: string) {
  const existing = await getBankAccountById(tenantId, id);
  if (input.bankId) await getBankById(tenantId, input.bankId);
  const [updated] = await db
    .update(bankAccounts)
    .set({ ...input, updatedBy, updatedAt: new Date() })
    .where(and(eq(bankAccounts.id, id), eq(bankAccounts.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}

export async function deleteBankAccount(tenantId: string, id: string, deletedBy: string) {
  const existing = await getBankAccountById(tenantId, id);
  await db.update(bankAccounts).set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() }).where(and(eq(bankAccounts.id, id), eq(bankAccounts.tenantId, tenantId)));
  return existing;
}

/* ------------------------------------------------------------------ */
/* Approval Workflow Rules — pure config, not wired into any existing  */
/* module's approval logic (see decision in the plan).                 */
/* ------------------------------------------------------------------ */

export async function listApprovalWorkflowRules(tenantId: string, query: SetupMasterListQuery) {
  const conditions = [eq(approvalWorkflowRules.tenantId, tenantId), isNull(approvalWorkflowRules.deletedAt)];
  if (query.search) conditions.push(or(ilike(approvalWorkflowRules.module, `%${query.search}%`), ilike(approvalWorkflowRules.documentType, `%${query.search}%`))!);
  if (query.isActive !== undefined) conditions.push(eq(approvalWorkflowRules.isActive, query.isActive));
  const where = and(...conditions);
  const { limit, offset } = paginate(query);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: approvalWorkflowRules.id,
        module: approvalWorkflowRules.module,
        documentType: approvalWorkflowRules.documentType,
        level: approvalWorkflowRules.level,
        approverRoleId: approvalWorkflowRules.approverRoleId,
        approverRoleName: roles.name,
        minAmount: approvalWorkflowRules.minAmount,
        maxAmount: approvalWorkflowRules.maxAmount,
        condition: approvalWorkflowRules.condition,
        isActive: approvalWorkflowRules.isActive,
        createdAt: approvalWorkflowRules.createdAt,
      })
      .from(approvalWorkflowRules)
      .leftJoin(roles, eq(roles.id, approvalWorkflowRules.approverRoleId))
      .where(where)
      .orderBy(asc(approvalWorkflowRules.module), asc(approvalWorkflowRules.level))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(approvalWorkflowRules).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: totalPages(total, query.pageSize) };
}

export async function getApprovalWorkflowRuleById(tenantId: string, id: string) {
  const [row] = await db.select().from(approvalWorkflowRules).where(and(eq(approvalWorkflowRules.id, id), eq(approvalWorkflowRules.tenantId, tenantId), isNull(approvalWorkflowRules.deletedAt)));
  if (!row) throw new NotFoundError('Approval workflow rule');
  return row;
}

export async function createApprovalWorkflowRule(tenantId: string, input: CreateApprovalWorkflowRuleInput, createdBy: string) {
  if (input.minAmount !== undefined && input.maxAmount !== undefined && input.minAmount > input.maxAmount) {
    throw new ConflictError('Minimum amount cannot exceed maximum amount');
  }
  const { minAmount, maxAmount, ...rest } = input;
  const [row] = await db
    .insert(approvalWorkflowRules)
    .values({ ...rest, minAmount: minAmount?.toString(), maxAmount: maxAmount?.toString(), tenantId, createdBy })
    .returning();
  return row!;
}

export async function updateApprovalWorkflowRule(tenantId: string, id: string, input: UpdateApprovalWorkflowRuleInput, updatedBy: string) {
  const existing = await getApprovalWorkflowRuleById(tenantId, id);
  const min = input.minAmount ?? Number(existing.minAmount ?? 0);
  const max = input.maxAmount ?? (existing.maxAmount ? Number(existing.maxAmount) : undefined);
  if (max !== undefined && min > max) throw new ConflictError('Minimum amount cannot exceed maximum amount');

  const { minAmount, maxAmount, ...rest } = input;
  const [updated] = await db
    .update(approvalWorkflowRules)
    .set({
      ...rest,
      ...(minAmount !== undefined ? { minAmount: minAmount.toString() } : {}),
      ...(maxAmount !== undefined ? { maxAmount: maxAmount.toString() } : {}),
      updatedBy,
      updatedAt: new Date(),
    })
    .where(and(eq(approvalWorkflowRules.id, id), eq(approvalWorkflowRules.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}

export async function deleteApprovalWorkflowRule(tenantId: string, id: string, deletedBy: string) {
  const existing = await getApprovalWorkflowRuleById(tenantId, id);
  await db.update(approvalWorkflowRules).set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() }).where(and(eq(approvalWorkflowRules.id, id), eq(approvalWorkflowRules.tenantId, tenantId)));
  return existing;
}

/* ------------------------------------------------------------------ */
/* Templates — a message master only, no send engine behind it.        */
/* ------------------------------------------------------------------ */

export async function listTemplates(tenantId: string, query: SetupMasterListQuery) {
  const conditions = [eq(templates.tenantId, tenantId), isNull(templates.deletedAt)];
  if (query.search) conditions.push(ilike(templates.name, `%${query.search}%`));
  if (query.isActive !== undefined) conditions.push(eq(templates.isActive, query.isActive));
  const where = and(...conditions);
  const { limit, offset } = paginate(query);

  const [items, totalRows] = await Promise.all([
    db.select().from(templates).where(where).orderBy(asc(templates.name)).limit(limit).offset(offset),
    db.select({ total: count() }).from(templates).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: totalPages(total, query.pageSize) };
}

export async function getTemplateById(tenantId: string, id: string) {
  const [row] = await db.select().from(templates).where(and(eq(templates.id, id), eq(templates.tenantId, tenantId), isNull(templates.deletedAt)));
  if (!row) throw new NotFoundError('Template');
  return row;
}

export async function createTemplate(tenantId: string, input: CreateTemplateInput, createdBy: string) {
  const [row] = await db.insert(templates).values({ ...input, tenantId, createdBy }).returning();
  return row!;
}

export async function updateTemplate(tenantId: string, id: string, input: UpdateTemplateInput, updatedBy: string) {
  const existing = await getTemplateById(tenantId, id);
  const [updated] = await db
    .update(templates)
    .set({ ...input, updatedBy, updatedAt: new Date() })
    .where(and(eq(templates.id, id), eq(templates.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}

export async function deleteTemplate(tenantId: string, id: string, deletedBy: string) {
  const existing = await getTemplateById(tenantId, id);
  await db.update(templates).set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() }).where(and(eq(templates.id, id), eq(templates.tenantId, tenantId)));
  return existing;
}
