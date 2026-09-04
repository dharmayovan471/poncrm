import { and, asc, count, desc, eq, gte, ilike, isNull, lte, sql, type SQL } from 'drizzle-orm';
import { PERMISSIONS } from '@pon/shared';
import {
  contacts,
  customerDivisions,
  customers,
  customerTypes,
  db,
  industries,
  leadSources,
  leadStages,
  leadStatuses,
  leadTemperatures,
  leads,
  lostReasons,
  opportunities,
  opportunityStageHistory,
  territories,
  users,
} from '../../db';
import type { ReportSpec } from './report-registry';

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const paged = <T>(rows: T[], query: { page: number; pageSize: number }) =>
  rows.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);

function sumColumns(rows: Record<string, unknown>[], keys: string[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const key of keys) totals[key] = Math.round(rows.reduce((s, r) => s + num(r[key]), 0) * 100) / 100;
  return totals;
}

/** Filters shared by every lead-based report. */
function leadConditions(tenantId: string, q: Record<string, string | undefined>): SQL[] {
  const c: SQL[] = [eq(leads.tenantId, tenantId), isNull(leads.deletedAt)];
  if (q['dateFrom']) c.push(gte(leads.createdAt, new Date(q['dateFrom'])));
  if (q['dateTo']) c.push(lte(leads.createdAt, new Date(q['dateTo'])));
  if (q['assignedTo']) c.push(eq(leads.assignedTo, q['assignedTo']));
  if (q['leadStatusId']) c.push(eq(leads.leadStatusId, q['leadStatusId']));
  if (q['leadSourceId']) c.push(eq(leads.leadSourceId, q['leadSourceId']));
  if (q['territoryId']) c.push(eq(leads.territoryId, q['territoryId']));
  if (q['customerId']) c.push(eq(leads.customerId, q['customerId']));
  if (q['divisionId']) c.push(eq(leads.divisionId, q['divisionId']));
  if (q['search']) c.push(ilike(leads.leadName, `%${q['search']}%`));
  if (q['behaviour']) {
    c.push(sql`exists (select 1 from lead_statuses s where s.id = ${leads.leadStatusId} and s.behaviour = ${q['behaviour']})`);
  }
  return c;
}

const leadRegister: ReportSpec = {
  id: 'lead-register',
  name: 'Lead Register',
  group: 'CRM',
  description: 'Every lead with its classification, owner and expected value.',
  permission: PERMISSIONS.LEAD_REPORT_VIEW,
  filters: ['dateFrom', 'dateTo', 'assignedTo', 'leadStatusId', 'leadSourceId', 'territoryId', 'customerId', 'divisionId', 'behaviour', 'search'],
  columns: [
    { key: 'leadNumber', label: 'Lead No' },
    { key: 'leadName', label: 'Lead' },
    { key: 'companyName', label: 'Company' },
    { key: 'customerName', label: 'Customer' },
    { key: 'divisionName', label: 'Division' },
    { key: 'mobile', label: 'Mobile' },
    { key: 'sourceName', label: 'Source' },
    { key: 'statusName', label: 'Status', type: 'status' },
    { key: 'stageName', label: 'Stage', type: 'badge' },
    { key: 'temperatureName', label: 'Temp', type: 'badge' },
    { key: 'ownerName', label: 'Owner' },
    { key: 'expectedValue', label: 'Expected Value', type: 'money', total: true },
    { key: 'createdAt', label: 'Created', type: 'date' },
  ],
  async run(tenantId, q) {
    const rows = await db
      .select({
        leadNumber: leads.leadNumber,
        leadName: leads.leadName,
        companyName: leads.companyName,
        customerName: customers.customerName,
        divisionName: customerDivisions.divisionName,
        mobile: leads.mobile,
        sourceName: leadSources.name,
        statusName: leadStatuses.name,
        stageName: leadStages.name,
        temperatureName: leadTemperatures.name,
        ownerName: sql<string>`coalesce(${users.firstName} || ' ' || ${users.lastName}, 'Unassigned')`,
        expectedValue: leads.expectedValue,
        createdAt: leads.createdAt,
      })
      .from(leads)
      .leftJoin(leadSources, eq(leadSources.id, leads.leadSourceId))
      .leftJoin(leadStatuses, eq(leadStatuses.id, leads.leadStatusId))
      .leftJoin(leadStages, eq(leadStages.id, leads.leadStageId))
      .leftJoin(leadTemperatures, eq(leadTemperatures.id, leads.leadTemperatureId))
      .leftJoin(users, eq(users.id, leads.assignedTo))
      .leftJoin(customers, eq(customers.id, leads.customerId))
      .leftJoin(customerDivisions, eq(customerDivisions.id, leads.divisionId))
      .where(and(...leadConditions(tenantId, q as never)))
      .orderBy(desc(leads.createdAt));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['expectedValue']), total: rows.length };
  },
};

const leadConversion: ReportSpec = {
  id: 'lead-conversion',
  name: 'Lead Conversion Report',
  group: 'CRM',
  description: 'Conversion rate by source, counting only leads that reached a decision.',
  permission: PERMISSIONS.LEAD_REPORT_VIEW,
  filters: ['dateFrom', 'dateTo', 'assignedTo', 'territoryId'],
  columns: [
    { key: 'sourceName', label: 'Source' },
    { key: 'totalLeads', label: 'Leads', type: 'number', total: true },
    { key: 'qualified', label: 'Qualified', type: 'number', total: true },
    { key: 'converted', label: 'Converted', type: 'number', total: true },
    { key: 'lost', label: 'Lost', type: 'number', total: true },
    { key: 'conversionRate', label: 'Conversion %', type: 'number' },
    { key: 'convertedValue', label: 'Converted Value', type: 'money', total: true },
  ],
  note: 'Conversion % is converted ÷ (converted + lost) — open leads have not decided yet and would drag the rate down.',
  async run(tenantId, q) {
    const raw = await db
      .select({
        sourceName: sql<string>`coalesce(${leadSources.name}, 'Unspecified')`,
        behaviour: leadStatuses.behaviour,
        value: leads.expectedValue,
        convertedValue: leads.convertedValue,
      })
      .from(leads)
      .leftJoin(leadSources, eq(leadSources.id, leads.leadSourceId))
      .leftJoin(leadStatuses, eq(leadStatuses.id, leads.leadStatusId))
      .where(and(...leadConditions(tenantId, q as never)));

    const bySource = new Map<string, { totalLeads: number; qualified: number; converted: number; lost: number; convertedValue: number }>();
    for (const r of raw) {
      const key = r.sourceName;
      const entry = bySource.get(key) ?? { totalLeads: 0, qualified: 0, converted: 0, lost: 0, convertedValue: 0 };
      entry.totalLeads += 1;
      if (r.behaviour === 'QUALIFIED') entry.qualified += 1;
      if (r.behaviour === 'CONVERTED') {
        entry.converted += 1;
        entry.convertedValue += num(r.convertedValue);
      }
      if (r.behaviour === 'LOST') entry.lost += 1;
      bySource.set(key, entry);
    }

    const rows = [...bySource.entries()]
      .map(([sourceName, e]) => {
        const decided = e.converted + e.lost;
        return {
          sourceName,
          ...e,
          convertedValue: Math.round(e.convertedValue * 100) / 100,
          conversionRate: decided === 0 ? 0 : Math.round((e.converted / decided) * 10000) / 100,
        };
      })
      .sort((a, b) => b.totalLeads - a.totalLeads);

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['totalLeads', 'qualified', 'converted', 'lost', 'convertedValue']),
      total: rows.length,
    };
  },
};

const salespersonPerformance: ReportSpec = {
  id: 'salesperson-performance',
  name: 'Salesperson Performance',
  group: 'CRM',
  description: 'Leads, conversions and pipeline value by owner.',
  permission: PERMISSIONS.LEAD_REPORT_VIEW,
  filters: ['dateFrom', 'dateTo', 'territoryId'],
  columns: [
    { key: 'ownerName', label: 'Salesperson' },
    { key: 'totalLeads', label: 'Leads', type: 'number', total: true },
    { key: 'converted', label: 'Won', type: 'number', total: true },
    { key: 'lost', label: 'Lost', type: 'number', total: true },
    { key: 'conversionRate', label: 'Win %', type: 'number' },
    { key: 'openValue', label: 'Open Value', type: 'money', total: true },
    { key: 'convertedValue', label: 'Won Value', type: 'money', total: true },
  ],
  async run(tenantId, q) {
    const raw = await db
      .select({
        ownerName: sql<string>`coalesce(${users.firstName} || ' ' || ${users.lastName}, 'Unassigned')`,
        behaviour: leadStatuses.behaviour,
        expectedValue: leads.expectedValue,
        convertedValue: leads.convertedValue,
      })
      .from(leads)
      .leftJoin(users, eq(users.id, leads.assignedTo))
      .leftJoin(leadStatuses, eq(leadStatuses.id, leads.leadStatusId))
      .where(and(...leadConditions(tenantId, q as never)));

    const byOwner = new Map<string, { totalLeads: number; converted: number; lost: number; openValue: number; convertedValue: number }>();
    for (const r of raw) {
      const entry = byOwner.get(r.ownerName) ?? { totalLeads: 0, converted: 0, lost: 0, openValue: 0, convertedValue: 0 };
      entry.totalLeads += 1;
      if (r.behaviour === 'CONVERTED') {
        entry.converted += 1;
        entry.convertedValue += num(r.convertedValue);
      } else if (r.behaviour === 'LOST') {
        entry.lost += 1;
      } else {
        // Only undecided leads count as open pipeline.
        entry.openValue += num(r.expectedValue);
      }
      byOwner.set(r.ownerName, entry);
    }

    const rows = [...byOwner.entries()]
      .map(([ownerName, e]) => {
        const decided = e.converted + e.lost;
        return {
          ownerName,
          ...e,
          openValue: Math.round(e.openValue * 100) / 100,
          convertedValue: Math.round(e.convertedValue * 100) / 100,
          conversionRate: decided === 0 ? 0 : Math.round((e.converted / decided) * 10000) / 100,
        };
      })
      .sort((a, b) => b.convertedValue - a.convertedValue);

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['totalLeads', 'converted', 'lost', 'openValue', 'convertedValue']),
      total: rows.length,
    };
  },
};

const opportunityPipeline: ReportSpec = {
  id: 'opportunity-pipeline',
  name: 'Opportunity Pipeline',
  group: 'CRM',
  description: 'Open deals with their stage, probability and weighted value.',
  permission: PERMISSIONS.OPPORTUNITY_VIEW,
  filters: ['dateFrom', 'dateTo', 'assignedTo', 'leadStageId', 'territoryId', 'customerId', 'divisionId', 'behaviour', 'search'],
  columns: [
    { key: 'opportunityNumber', label: 'Number' },
    { key: 'opportunityName', label: 'Opportunity' },
    { key: 'customerName', label: 'Customer' },
    { key: 'divisionName', label: 'Division' },
    { key: 'stageName', label: 'Stage', type: 'badge' },
    { key: 'ownerName', label: 'Owner' },
    { key: 'expectedValue', label: 'Value', type: 'money', total: true },
    { key: 'probabilityPercent', label: 'Prob %', type: 'number' },
    { key: 'weightedValue', label: 'Weighted', type: 'money', total: true },
    { key: 'expectedClosingDate', label: 'Closing', type: 'date' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(opportunities.tenantId, tenantId), isNull(opportunities.deletedAt)];
    if (q.dateFrom) c.push(gte(opportunities.createdAt, new Date(q.dateFrom)));
    if (q.dateTo) c.push(lte(opportunities.createdAt, new Date(q.dateTo)));
    if (q.assignedTo) c.push(eq(opportunities.assignedTo, q.assignedTo));
    if (q.leadStageId) c.push(eq(opportunities.stageId, q.leadStageId));
    if (q.territoryId) c.push(eq(opportunities.territoryId, q.territoryId));
    if (q.customerId) c.push(eq(opportunities.customerId, q.customerId));
    if (q.divisionId) c.push(eq(opportunities.divisionId, q.divisionId));
    if (q.search) c.push(ilike(opportunities.opportunityName, `%${q.search}%`));
    if (q.behaviour) {
      c.push(sql`exists (select 1 from lead_stages s where s.id = ${opportunities.stageId} and s.behaviour = ${q.behaviour})`);
    } else {
      // Default view is the live pipeline; closed deals have their own reports.
      c.push(sql`not exists (
        select 1 from lead_stages s
        where s.id = ${opportunities.stageId} and s.behaviour in ('CONVERTED', 'LOST')
      )`);
    }

    const raw = await db
      .select({
        opportunityNumber: opportunities.opportunityNumber,
        opportunityName: opportunities.opportunityName,
        customerName: customers.customerName,
        divisionName: customerDivisions.divisionName,
        stageName: leadStages.name,
        ownerName: sql<string>`coalesce(${users.firstName} || ' ' || ${users.lastName}, 'Unassigned')`,
        expectedValue: opportunities.expectedValue,
        probabilityPercent: opportunities.probabilityPercent,
        expectedClosingDate: opportunities.expectedClosingDate,
      })
      .from(opportunities)
      .innerJoin(leadStages, eq(leadStages.id, opportunities.stageId))
      .leftJoin(customers, eq(customers.id, opportunities.customerId))
      .leftJoin(customerDivisions, eq(customerDivisions.id, opportunities.divisionId))
      .leftJoin(users, eq(users.id, opportunities.assignedTo))
      .where(and(...c))
      .orderBy(desc(opportunities.expectedValue));

    const rows = raw.map((r) => ({
      ...r,
      weightedValue: Math.round(num(r.expectedValue) * num(r.probabilityPercent)) / 100,
    }));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['expectedValue', 'weightedValue']), total: rows.length };
  },
};

const wonOpportunities: ReportSpec = {
  id: 'won-opportunities',
  name: 'Won Opportunity Report',
  group: 'CRM',
  description: 'Closed-won deals with the value actually banked.',
  permission: PERMISSIONS.OPPORTUNITY_VIEW,
  filters: ['dateFrom', 'dateTo', 'assignedTo', 'territoryId'],
  columns: [
    { key: 'opportunityNumber', label: 'Number' },
    { key: 'opportunityName', label: 'Opportunity' },
    { key: 'customerName', label: 'Customer' },
    { key: 'ownerName', label: 'Owner' },
    { key: 'expectedValue', label: 'Expected', type: 'money', total: true },
    { key: 'closedValue', label: 'Closed', type: 'money', total: true },
    { key: 'wonAt', label: 'Won On', type: 'date' },
  ],
  note: 'Expected and closed can differ — the gap is what was conceded to win the deal.',
  async run(tenantId, q) {
    const c: SQL[] = [eq(opportunities.tenantId, tenantId), isNull(opportunities.deletedAt), sql`${opportunities.wonAt} is not null`];
    if (q.dateFrom) c.push(gte(opportunities.wonAt, new Date(q.dateFrom)));
    if (q.dateTo) c.push(lte(opportunities.wonAt, new Date(q.dateTo)));
    if (q.assignedTo) c.push(eq(opportunities.assignedTo, q.assignedTo));
    if (q.territoryId) c.push(eq(opportunities.territoryId, q.territoryId));

    const rows = await db
      .select({
        opportunityNumber: opportunities.opportunityNumber,
        opportunityName: opportunities.opportunityName,
        customerName: customers.customerName,
        ownerName: sql<string>`coalesce(${users.firstName} || ' ' || ${users.lastName}, 'Unassigned')`,
        expectedValue: opportunities.expectedValue,
        closedValue: opportunities.closedValue,
        wonAt: opportunities.wonAt,
      })
      .from(opportunities)
      .leftJoin(customers, eq(customers.id, opportunities.customerId))
      .leftJoin(users, eq(users.id, opportunities.assignedTo))
      .where(and(...c))
      .orderBy(desc(opportunities.wonAt));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['expectedValue', 'closedValue']), total: rows.length };
  },
};

const lostOpportunities: ReportSpec = {
  id: 'lost-opportunities',
  name: 'Lost Opportunity Report',
  group: 'CRM',
  description: 'Closed-lost deals grouped by the reason they were lost.',
  permission: PERMISSIONS.OPPORTUNITY_VIEW,
  filters: ['dateFrom', 'dateTo', 'assignedTo', 'territoryId'],
  columns: [
    { key: 'opportunityNumber', label: 'Number' },
    { key: 'opportunityName', label: 'Opportunity' },
    { key: 'customerName', label: 'Customer' },
    { key: 'lostReason', label: 'Reason', type: 'badge' },
    { key: 'ownerName', label: 'Owner' },
    { key: 'expectedValue', label: 'Value Lost', type: 'money', total: true },
    { key: 'lostAt', label: 'Lost On', type: 'date' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(opportunities.tenantId, tenantId), isNull(opportunities.deletedAt), sql`${opportunities.lostAt} is not null`];
    if (q.dateFrom) c.push(gte(opportunities.lostAt, new Date(q.dateFrom)));
    if (q.dateTo) c.push(lte(opportunities.lostAt, new Date(q.dateTo)));
    if (q.assignedTo) c.push(eq(opportunities.assignedTo, q.assignedTo));
    if (q.territoryId) c.push(eq(opportunities.territoryId, q.territoryId));

    const rows = await db
      .select({
        opportunityNumber: opportunities.opportunityNumber,
        opportunityName: opportunities.opportunityName,
        customerName: customers.customerName,
        lostReason: sql<string>`coalesce(${lostReasons.name}, 'Not recorded')`,
        ownerName: sql<string>`coalesce(${users.firstName} || ' ' || ${users.lastName}, 'Unassigned')`,
        expectedValue: opportunities.expectedValue,
        lostAt: opportunities.lostAt,
      })
      .from(opportunities)
      .leftJoin(customers, eq(customers.id, opportunities.customerId))
      .leftJoin(lostReasons, eq(lostReasons.id, opportunities.lostReasonId))
      .leftJoin(users, eq(users.id, opportunities.assignedTo))
      .where(and(...c))
      .orderBy(desc(opportunities.lostAt));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['expectedValue']), total: rows.length };
  },
};

const salesCycle: ReportSpec = {
  id: 'sales-cycle',
  name: 'Sales Cycle Report',
  group: 'CRM',
  description: 'How long won deals took, from entering the pipeline to closing.',
  permission: PERMISSIONS.OPPORTUNITY_VIEW,
  filters: ['dateFrom', 'dateTo', 'assignedTo'],
  columns: [
    { key: 'opportunityNumber', label: 'Number' },
    { key: 'opportunityName', label: 'Opportunity' },
    { key: 'ownerName', label: 'Owner' },
    { key: 'stageMoves', label: 'Moves', type: 'number', total: true },
    { key: 'cycleDays', label: 'Cycle (days)', type: 'number', total: true },
    { key: 'closedValue', label: 'Closed', type: 'money', total: true },
  ],
  note: 'Cycle is measured from the first history entry to the last — the deal entering the pipeline until it closed.',
  async run(tenantId, q) {
    const c: SQL[] = [eq(opportunities.tenantId, tenantId), isNull(opportunities.deletedAt), sql`${opportunities.wonAt} is not null`];
    if (q.dateFrom) c.push(gte(opportunities.wonAt, new Date(q.dateFrom)));
    if (q.dateTo) c.push(lte(opportunities.wonAt, new Date(q.dateTo)));
    if (q.assignedTo) c.push(eq(opportunities.assignedTo, q.assignedTo));

    const rows = await db
      .select({
        opportunityNumber: opportunities.opportunityNumber,
        opportunityName: opportunities.opportunityName,
        ownerName: sql<string>`coalesce(${users.firstName} || ' ' || ${users.lastName}, 'Unassigned')`,
        stageMoves: sql<number>`(
          select count(*)::int from opportunity_stage_history h where h.opportunity_id = ${opportunities.id}
        )`,
        cycleDays: sql<number>`(
          select round(extract(epoch from (max(h.moved_at) - min(h.moved_at))) / 86400)::int
          from opportunity_stage_history h where h.opportunity_id = ${opportunities.id}
        )`,
        closedValue: opportunities.closedValue,
      })
      .from(opportunities)
      .leftJoin(users, eq(users.id, opportunities.assignedTo))
      .where(and(...c))
      .orderBy(desc(opportunities.wonAt));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['stageMoves', 'cycleDays', 'closedValue']), total: rows.length };
  },
};

const customerReport: ReportSpec = {
  id: 'customer-report',
  name: 'Customer Report',
  group: 'CRM',
  description: 'Every account with its classification, terms and contact count.',
  permission: PERMISSIONS.CUSTOMER_VIEW,
  filters: ['dateFrom', 'dateTo', 'territoryId', 'status', 'search'],
  columns: [
    { key: 'customerCode', label: 'Code' },
    { key: 'customerName', label: 'Customer' },
    { key: 'customerTypeName', label: 'Type' },
    { key: 'industryName', label: 'Industry' },
    { key: 'territoryName', label: 'Territory' },
    { key: 'contactCount', label: 'Contacts', type: 'number', total: true },
    { key: 'creditLimit', label: 'Credit Limit', type: 'money', total: true },
    { key: 'status', label: 'Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(customers.tenantId, tenantId), isNull(customers.deletedAt)];
    if (q.dateFrom) c.push(gte(customers.createdAt, new Date(q.dateFrom)));
    if (q.dateTo) c.push(lte(customers.createdAt, new Date(q.dateTo)));
    if (q.territoryId) c.push(eq(customers.territoryId, q.territoryId));
    if (q.status) c.push(sql`${customers.status}::text = ${q.status}`);
    if (q.search) c.push(ilike(customers.customerName, `%${q.search}%`));

    const rows = await db
      .select({
        customerCode: customers.customerCode,
        customerName: customers.customerName,
        customerTypeName: customerTypes.name,
        industryName: industries.name,
        territoryName: territories.name,
        contactCount: sql<number>`(
          select count(*)::int from contacts ct
          where ct.customer_id = ${customers.id} and ct.deleted_at is null
        )`,
        creditLimit: customers.creditLimit,
        status: customers.status,
      })
      .from(customers)
      .leftJoin(customerTypes, eq(customerTypes.id, customers.customerTypeId))
      .leftJoin(industries, eq(industries.id, customers.industryId))
      .leftJoin(territories, eq(territories.id, customers.territoryId))
      .where(and(...c))
      .orderBy(asc(customers.customerName));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['contactCount', 'creditLimit']), total: rows.length };
  },
};

const contactReport: ReportSpec = {
  id: 'contact-report',
  name: 'Contact Report',
  group: 'CRM',
  description: 'People at every account, primary contacts first.',
  permission: PERMISSIONS.CONTACT_VIEW,
  filters: ['customerId', 'search'],
  columns: [
    { key: 'contactName', label: 'Contact' },
    { key: 'designation', label: 'Designation' },
    { key: 'customerName', label: 'Customer' },
    { key: 'email', label: 'Email' },
    { key: 'mobile', label: 'Mobile' },
    { key: 'isPrimary', label: 'Primary', type: 'badge' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt)];
    if (q.customerId) c.push(eq(contacts.customerId, q.customerId));
    if (q.search) c.push(ilike(contacts.contactName, `%${q.search}%`));

    const raw = await db
      .select({
        contactName: contacts.contactName,
        designation: contacts.designation,
        customerName: customers.customerName,
        email: contacts.email,
        mobile: contacts.mobile,
        isPrimary: contacts.isPrimary,
      })
      .from(contacts)
      .innerJoin(customers, eq(customers.id, contacts.customerId))
      .where(and(...c))
      .orderBy(asc(customers.customerName), desc(contacts.isPrimary), asc(contacts.contactName));

    const rows = raw.map((r) => ({ ...r, isPrimary: r.isPrimary ? 'PRIMARY' : '' }));
    return { rows: paged(rows, q), totals: {}, total: rows.length };
  },
};

const stageFunnel: ReportSpec = {
  id: 'lead-stage-funnel',
  name: 'Pipeline Stage Funnel',
  group: 'CRM',
  description: 'Deals and value sitting in each stage, in pipeline order.',
  permission: PERMISSIONS.OPPORTUNITY_VIEW,
  filters: ['assignedTo', 'territoryId'],
  columns: [
    { key: 'stageName', label: 'Stage' },
    { key: 'probabilityPercent', label: 'Prob %', type: 'number' },
    { key: 'dealCount', label: 'Deals', type: 'number', total: true },
    { key: 'totalValue', label: 'Value', type: 'money', total: true },
    { key: 'weightedValue', label: 'Weighted', type: 'money', total: true },
  ],
  note: 'Every configured stage appears, including empty ones — a funnel with gaps hidden is not a funnel.',
  async run(tenantId, q) {
    const stages = await db
      .select()
      .from(leadStages)
      .where(and(eq(leadStages.tenantId, tenantId), isNull(leadStages.deletedAt), eq(leadStages.isActive, true)))
      .orderBy(asc(leadStages.sortOrder));

    const c: SQL[] = [eq(opportunities.tenantId, tenantId), isNull(opportunities.deletedAt)];
    if (q.assignedTo) c.push(eq(opportunities.assignedTo, q.assignedTo));
    if (q.territoryId) c.push(eq(opportunities.territoryId, q.territoryId));

    const deals = await db
      .select({
        stageId: opportunities.stageId,
        expectedValue: opportunities.expectedValue,
        probabilityPercent: opportunities.probabilityPercent,
      })
      .from(opportunities)
      .where(and(...c));

    const rows = stages.map((stage) => {
      const inStage = deals.filter((d) => d.stageId === stage.id);
      const totalValue = Math.round(inStage.reduce((s, d) => s + num(d.expectedValue), 0) * 100) / 100;
      const weightedValue =
        Math.round(inStage.reduce((s, d) => s + (num(d.expectedValue) * num(d.probabilityPercent)) / 100, 0) * 100) / 100;
      return {
        stageName: stage.name,
        probabilityPercent: num(stage.probabilityPercent),
        dealCount: inStage.length,
        totalValue,
        weightedValue,
      };
    });

    return { rows: paged(rows, q), totals: sumColumns(rows, ['dealCount', 'totalValue', 'weightedValue']), total: rows.length };
  },
};

const leadSourceReport: ReportSpec = {
  id: 'lead-source-report',
  name: 'Lead Source Report',
  group: 'CRM',
  description: 'Lead volume and value by source.',
  permission: PERMISSIONS.LEAD_REPORT_VIEW,
  filters: ['dateFrom', 'dateTo', 'assignedTo', 'territoryId'],
  columns: [
    { key: 'sourceName', label: 'Source' },
    { key: 'leadCount', label: 'Leads', type: 'number', total: true },
    { key: 'expectedValue', label: 'Expected Value', type: 'money', total: true },
    { key: 'sharePercent', label: 'Share %', type: 'number' },
  ],
  async run(tenantId, q) {
    const raw = await db
      .select({
        sourceName: sql<string>`coalesce(${leadSources.name}, 'Unspecified')`,
        leadCount: count(),
        expectedValue: sql<string>`coalesce(sum(${leads.expectedValue}), 0)`,
      })
      .from(leads)
      .leftJoin(leadSources, eq(leadSources.id, leads.leadSourceId))
      .where(and(...leadConditions(tenantId, q as never)))
      .groupBy(sql`coalesce(${leadSources.name}, 'Unspecified')`)
      .orderBy(sql`count(*) desc`);

    const grandTotal = raw.reduce((s, r) => s + r.leadCount, 0);
    const rows = raw.map((r) => ({
      sourceName: r.sourceName,
      leadCount: r.leadCount,
      expectedValue: num(r.expectedValue),
      sharePercent: grandTotal === 0 ? 0 : Math.round((r.leadCount / grandTotal) * 10000) / 100,
    }));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['leadCount', 'expectedValue']), total: rows.length };
  },
};

const divisionPerformance: ReportSpec = {
  id: 'division-performance',
  name: 'Leads & Opportunities by Division',
  group: 'CRM',
  description: 'Lead and opportunity counts with pipeline value, broken down by customer division.',
  permission: PERMISSIONS.OPPORTUNITY_VIEW,
  filters: ['customerId', 'territoryId', 'dateFrom', 'dateTo', 'assignedTo'],
  columns: [
    { key: 'customerName', label: 'Customer' },
    { key: 'divisionName', label: 'Division' },
    { key: 'state', label: 'State' },
    { key: 'leadCount', label: 'Leads', type: 'number', total: true },
    { key: 'opportunityCount', label: 'Opportunities', type: 'number', total: true },
    { key: 'pipelineValue', label: 'Pipeline Value', type: 'money', total: true },
  ],
  note: 'Only divisions with at least one lead or opportunity within the selected filters are shown.',
  async run(tenantId, q) {
    const divisionConditions: SQL[] = [eq(customerDivisions.tenantId, tenantId), isNull(customerDivisions.deletedAt)];
    if (q.customerId) divisionConditions.push(eq(customerDivisions.customerId, q.customerId));

    const divisions = await db
      .select({
        id: customerDivisions.id,
        divisionName: customerDivisions.divisionName,
        state: customerDivisions.state,
        customerName: customers.customerName,
      })
      .from(customerDivisions)
      .innerJoin(customers, eq(customers.id, customerDivisions.customerId))
      .where(and(...divisionConditions));

    if (divisions.length === 0) return { rows: [], totals: {}, total: 0 };

    const leadConds: SQL[] = [eq(leads.tenantId, tenantId), isNull(leads.deletedAt), sql`${leads.divisionId} is not null`];
    if (q.dateFrom) leadConds.push(gte(leads.createdAt, new Date(q.dateFrom)));
    if (q.dateTo) leadConds.push(lte(leads.createdAt, new Date(q.dateTo)));
    if (q.assignedTo) leadConds.push(eq(leads.assignedTo, q.assignedTo));
    if (q.territoryId) leadConds.push(eq(leads.territoryId, q.territoryId));
    if (q.customerId) leadConds.push(eq(leads.customerId, q.customerId));

    const oppConds: SQL[] = [eq(opportunities.tenantId, tenantId), isNull(opportunities.deletedAt), sql`${opportunities.divisionId} is not null`];
    if (q.dateFrom) oppConds.push(gte(opportunities.createdAt, new Date(q.dateFrom)));
    if (q.dateTo) oppConds.push(lte(opportunities.createdAt, new Date(q.dateTo)));
    if (q.assignedTo) oppConds.push(eq(opportunities.assignedTo, q.assignedTo));
    if (q.territoryId) oppConds.push(eq(opportunities.territoryId, q.territoryId));
    if (q.customerId) oppConds.push(eq(opportunities.customerId, q.customerId));

    const [leadCounts, oppAgg] = await Promise.all([
      db.select({ divisionId: leads.divisionId, leadCount: count() }).from(leads).where(and(...leadConds)).groupBy(leads.divisionId),
      db
        .select({
          divisionId: opportunities.divisionId,
          opportunityCount: count(),
          pipelineValue: sql<string>`coalesce(sum(${opportunities.expectedValue}), 0)`,
        })
        .from(opportunities)
        .where(and(...oppConds))
        .groupBy(opportunities.divisionId),
    ]);

    const leadByDivision = new Map(leadCounts.map((r) => [r.divisionId, r.leadCount]));
    const oppByDivision = new Map(oppAgg.map((r) => [r.divisionId, { count: r.opportunityCount, value: num(r.pipelineValue) }]));

    const rows = divisions
      .map((d) => {
        const opp = oppByDivision.get(d.id);
        return {
          customerName: d.customerName,
          divisionName: d.divisionName,
          state: d.state ?? '—',
          leadCount: leadByDivision.get(d.id) ?? 0,
          opportunityCount: opp?.count ?? 0,
          pipelineValue: Math.round((opp?.value ?? 0) * 100) / 100,
        };
      })
      .filter((r) => r.leadCount > 0 || r.opportunityCount > 0)
      .sort((a, b) => b.pipelineValue - a.pipelineValue);

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['leadCount', 'opportunityCount', 'pipelineValue']),
      total: rows.length,
    };
  },
};

/** Every CRM report, appended to the shared registry. */
export const CRM_REPORT_SPECS: ReportSpec[] = [
  leadRegister,
  leadConversion,
  leadSourceReport,
  salespersonPerformance,
  stageFunnel,
  opportunityPipeline,
  wonOpportunities,
  lostOpportunities,
  salesCycle,
  customerReport,
  contactReport,
  divisionPerformance,
];
