import { and, asc, count, eq, gte, ilike, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type { CancelTaskInput, CreateTaskInput, TaskListQuery, UpdateTaskInput } from '@pon/shared';
import { customers, db, leads, opportunities, tasks, users } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function notDeleted() {
  return isNull(tasks.deletedAt);
}

/** The related record's own name, whichever of the three link columns is set — resolved once, for display. */
const relatedLabel = sql<string>`coalesce(${leads.leadName}, ${opportunities.opportunityName}, ${customers.customerName})`;

function selectTasks() {
  return db
    .select({
      task: tasks,
      relatedLabel,
      assigneeFirstName: users.firstName,
      assigneeLastName: users.lastName,
    })
    .from(tasks)
    .leftJoin(leads, eq(leads.id, tasks.leadId))
    .leftJoin(opportunities, eq(opportunities.id, tasks.opportunityId))
    .leftJoin(customers, eq(customers.id, tasks.customerId))
    .leftJoin(users, eq(users.id, tasks.assignedTo));
}

function flatten(rows: Awaited<ReturnType<ReturnType<typeof selectTasks>['where']>>) {
  return rows.map(({ task, relatedLabel: label, assigneeFirstName, assigneeLastName }) => ({
    ...task,
    relatedLabel: label,
    assigneeName: assigneeFirstName ? `${assigneeFirstName} ${assigneeLastName}` : null,
  }));
}

/** Rejects a related id that belongs to another tenant or does not exist. */
async function assertRelationBelongsToTenant(tenantId: string, input: { leadId?: string; opportunityId?: string; customerId?: string }) {
  if (input.leadId) {
    const row = await db.query.leads.findFirst({ where: and(eq(leads.id, input.leadId), eq(leads.tenantId, tenantId), isNull(leads.deletedAt)) });
    if (!row) throw new ConflictError('That lead does not exist');
  }
  if (input.opportunityId) {
    const row = await db.query.opportunities.findFirst({
      where: and(eq(opportunities.id, input.opportunityId), eq(opportunities.tenantId, tenantId), isNull(opportunities.deletedAt)),
    });
    if (!row) throw new ConflictError('That opportunity does not exist');
  }
  if (input.customerId) {
    const row = await db.query.customers.findFirst({
      where: and(eq(customers.id, input.customerId), eq(customers.tenantId, tenantId), isNull(customers.deletedAt)),
    });
    if (!row) throw new ConflictError('That customer does not exist');
  }
}

function buildConditions(tenantId: string, query: Partial<TaskListQuery>): SQL[] {
  const conditions: SQL[] = [eq(tasks.tenantId, tenantId), notDeleted()];
  const todayStr = today();

  if (query.filter === 'today') {
    conditions.push(eq(tasks.dueDate, todayStr), eq(tasks.status, 'PENDING'));
  } else if (query.filter === 'overdue') {
    conditions.push(lte(tasks.dueDate, todayStr), eq(tasks.status, 'PENDING'));
  } else if (query.filter === 'upcoming') {
    conditions.push(gte(tasks.dueDate, todayStr), eq(tasks.status, 'PENDING'));
  }

  if (query.status) conditions.push(eq(tasks.status, query.status));
  if (query.priority) conditions.push(eq(tasks.priority, query.priority));
  if (query.assignedTo) conditions.push(eq(tasks.assignedTo, query.assignedTo));
  if (query.leadId) conditions.push(eq(tasks.leadId, query.leadId));
  if (query.opportunityId) conditions.push(eq(tasks.opportunityId, query.opportunityId));
  if (query.customerId) conditions.push(eq(tasks.customerId, query.customerId));
  if (query.search) conditions.push(or(ilike(tasks.title, `%${query.search}%`), ilike(tasks.description, `%${query.search}%`))!);

  return conditions;
}

export async function listTasks(tenantId: string, query: TaskListQuery) {
  const where = and(...buildConditions(tenantId, query));

  const [rows, totalRows] = await Promise.all([
    selectTasks()
      .where(where)
      // Overdue-first, then by priority, then soonest due — the order a
      // worklist actually wants, not just insertion order.
      .orderBy(
        sql`case when ${tasks.dueDate} < ${today()} and ${tasks.status} = 'PENDING' then 0 else 1 end`,
        sql`case ${tasks.priority} when 'URGENT' then 0 when 'HIGH' then 1 when 'MEDIUM' then 2 else 3 end`,
        asc(tasks.dueDate),
      )
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(tasks).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items: flatten(rows), page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getTaskById(tenantId: string, id: string) {
  const rows = await selectTasks().where(and(eq(tasks.id, id), eq(tasks.tenantId, tenantId), notDeleted())).limit(1);
  const row = flatten(rows)[0];
  if (!row) throw new NotFoundError('Task');
  return row;
}

export async function createTask(tenantId: string, input: CreateTaskInput, createdBy: string) {
  await assertRelationBelongsToTenant(tenantId, input);

  const [task] = await db
    .insert(tasks)
    .values({
      tenantId,
      title: input.title,
      description: input.description,
      dueDate: input.dueDate,
      dueTime: input.dueTime,
      priority: input.priority,
      leadId: input.leadId,
      opportunityId: input.opportunityId,
      customerId: input.customerId,
      assignedTo: input.assignedTo ?? createdBy,
      createdBy,
    })
    .returning();
  if (!task) throw new ConflictError('Failed to create task');
  return getTaskById(tenantId, task.id);
}

export async function updateTask(tenantId: string, id: string, input: UpdateTaskInput, updatedBy: string) {
  const existing = await getTaskById(tenantId, id);
  if (existing.status === 'COMPLETED' || existing.status === 'CANCELLED') {
    throw new ConflictError(`A ${existing.status.toLowerCase()} task can no longer be edited`);
  }
  await assertRelationBelongsToTenant(tenantId, input);

  await db
    .update(tasks)
    .set({ ...input, updatedBy, updatedAt: new Date() })
    .where(and(eq(tasks.id, id), eq(tasks.tenantId, tenantId)));

  return { before: existing, after: await getTaskById(tenantId, id) };
}

export async function completeTask(tenantId: string, id: string, updatedBy: string) {
  const existing = await getTaskById(tenantId, id);
  if (existing.status === 'COMPLETED' || existing.status === 'CANCELLED') {
    throw new ConflictError(`This task is already ${existing.status.toLowerCase()}`);
  }
  await db
    .update(tasks)
    .set({ status: 'COMPLETED', completedAt: new Date(), updatedBy, updatedAt: new Date() })
    .where(and(eq(tasks.id, id), eq(tasks.tenantId, tenantId)));
  return { before: existing, after: await getTaskById(tenantId, id) };
}

export async function cancelTask(tenantId: string, id: string, input: CancelTaskInput, updatedBy: string) {
  const existing = await getTaskById(tenantId, id);
  if (existing.status === 'COMPLETED' || existing.status === 'CANCELLED') {
    throw new ConflictError(`This task is already ${existing.status.toLowerCase()}`);
  }
  await db
    .update(tasks)
    .set({ status: 'CANCELLED', cancelledReason: input.cancelledReason, updatedBy, updatedAt: new Date() })
    .where(and(eq(tasks.id, id), eq(tasks.tenantId, tenantId)));
  return { before: existing, after: await getTaskById(tenantId, id) };
}

/** Soft delete — a task that was created in error, not a status transition. */
export async function deleteTask(tenantId: string, id: string, updatedBy: string) {
  const existing = await getTaskById(tenantId, id);
  await db
    .update(tasks)
    .set({ deletedAt: new Date(), updatedBy, updatedAt: new Date() })
    .where(and(eq(tasks.id, id), eq(tasks.tenantId, tenantId)));
  return existing;
}

/** Due today or overdue, still pending — used to synthesize task reminder notifications live. */
export async function getDueTasks(tenantId: string) {
  const rows = await selectTasks().where(and(eq(tasks.tenantId, tenantId), notDeleted(), eq(tasks.status, 'PENDING'), lte(tasks.dueDate, today())));
  return flatten(rows);
}
