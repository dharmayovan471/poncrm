import { and, asc, count, desc, eq, gte, ilike, isNull, lte, ne, or } from 'drizzle-orm';
import type {
  CreateCurrencyInput,
  CreateExchangeRateInput,
  CreatePaymentTermInput,
  CurrencyListQuery,
  ExchangeRateListQuery,
  PaymentTermListQuery,
  UpdateCurrencyInput,
  UpdateExchangeRateInput,
  UpdatePaymentTermInput,
} from '@pon/shared';
import { currencies, db, exchangeRates, paymentTermsMaster, purchaseOrders } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';

/** Drizzle wraps driver errors, so the SQLSTATE sits on `.cause`. */
function isUniqueViolation(error: unknown): boolean {
  for (let current: unknown = error, depth = 0; current && depth < 5; depth += 1) {
    if ((current as { code?: string }).code === '23505') return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Currencies                                                          */
/* ------------------------------------------------------------------ */

export async function listCurrencies(tenantId: string, query: CurrencyListQuery) {
  const conditions = [eq(currencies.tenantId, tenantId), isNull(currencies.deletedAt)];
  if (query.search) {
    conditions.push(or(ilike(currencies.code, `%${query.search}%`), ilike(currencies.name, `%${query.search}%`))!);
  }
  if (query.isActive !== undefined) conditions.push(eq(currencies.isActive, query.isActive));
  const where = and(...conditions);

  const sortColumn = { code: currencies.code, name: currencies.name, createdAt: currencies.createdAt }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db.select().from(currencies).where(where).orderBy(orderBy).limit(query.pageSize).offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(currencies).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getCurrencyById(tenantId: string, id: string) {
  const currency = await db.query.currencies.findFirst({
    where: and(eq(currencies.id, id), eq(currencies.tenantId, tenantId), isNull(currencies.deletedAt)),
  });
  if (!currency) throw new NotFoundError('Currency');
  return currency;
}

export async function getBaseCurrency(tenantId: string) {
  return db.query.currencies.findFirst({
    where: and(eq(currencies.tenantId, tenantId), eq(currencies.isBaseCurrency, true), isNull(currencies.deletedAt)),
  });
}

/**
 * Promoting a currency to base demotes the incumbent in the same transaction.
 *
 * The partial unique index makes two base currencies impossible, so doing this
 * in two statements outside a transaction would fail the insert half the time
 * rather than swap cleanly.
 */
export async function createCurrency(tenantId: string, input: CreateCurrencyInput, createdBy: string) {
  return db.transaction(async (tx) => {
    if (input.isBaseCurrency) {
      await tx
        .update(currencies)
        .set({ isBaseCurrency: false, updatedBy: createdBy, updatedAt: new Date() })
        .where(and(eq(currencies.tenantId, tenantId), eq(currencies.isBaseCurrency, true)));
    }

    try {
      const [currency] = await tx.insert(currencies).values({ ...input, tenantId, createdBy }).returning();
      return currency!;
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictError(`Currency ${input.code} already exists`);
      throw error;
    }
  });
}

export async function updateCurrency(tenantId: string, id: string, input: UpdateCurrencyInput, updatedBy: string) {
  const existing = await getCurrencyById(tenantId, id);

  return db.transaction(async (tx) => {
    if (input.isBaseCurrency === true) {
      await tx
        .update(currencies)
        .set({ isBaseCurrency: false, updatedBy, updatedAt: new Date() })
        .where(and(eq(currencies.tenantId, tenantId), eq(currencies.isBaseCurrency, true), ne(currencies.id, id)));
    }

    // Demoting the only base currency would leave reporting with no anchor.
    if (input.isBaseCurrency === false && existing.isBaseCurrency) {
      throw new ConflictError(
        'Set another currency as the base first — reporting totals need exactly one base currency.',
      );
    }

    try {
      const [updated] = await tx
        .update(currencies)
        .set({ ...input, updatedBy, updatedAt: new Date() })
        .where(and(eq(currencies.id, id), eq(currencies.tenantId, tenantId)))
        .returning();
      return { before: existing, after: updated! };
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictError(`Currency ${input.code} already exists`);
      throw error;
    }
  });
}

export async function deleteCurrency(tenantId: string, id: string, deletedBy: string) {
  const existing = await getCurrencyById(tenantId, id);
  if (existing.isBaseCurrency) {
    throw new ConflictError('The base currency cannot be deleted. Promote another currency first.');
  }

  // Orders already priced in this currency must keep resolving it.
  const inUse = await db
    .select({ total: count() })
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.tenantId, tenantId), eq(purchaseOrders.currency, existing.code), isNull(purchaseOrders.deletedAt)));
  if ((inUse[0]?.total ?? 0) > 0) {
    throw new ConflictError(`${existing.code} is used by ${inUse[0]!.total} purchase order(s) and cannot be deleted.`);
  }

  // Rates reference the currency by id. Deleting it underneath them would
  // leave rows that render as a live pair but point at a currency nobody can
  // see — so the rates have to go first, explicitly.
  const rateCount = await db
    .select({ total: count() })
    .from(exchangeRates)
    .where(
      and(
        eq(exchangeRates.tenantId, tenantId),
        or(eq(exchangeRates.fromCurrencyId, id), eq(exchangeRates.toCurrencyId, id)),
        isNull(exchangeRates.deletedAt),
      ),
    );
  if ((rateCount[0]?.total ?? 0) > 0) {
    throw new ConflictError(
      `${existing.code} has ${rateCount[0]!.total} exchange rate(s) recorded against it. Remove them first.`,
    );
  }

  await db
    .update(currencies)
    .set({ deletedAt: new Date(), updatedBy: deletedBy })
    .where(and(eq(currencies.id, id), eq(currencies.tenantId, tenantId)));

  return existing;
}

/* ------------------------------------------------------------------ */
/* Exchange rates                                                      */
/* ------------------------------------------------------------------ */

export async function listExchangeRates(tenantId: string, query: ExchangeRateListQuery) {
  const conditions = [eq(exchangeRates.tenantId, tenantId), isNull(exchangeRates.deletedAt)];
  if (query.fromCurrencyId) conditions.push(eq(exchangeRates.fromCurrencyId, query.fromCurrencyId));
  if (query.toCurrencyId) conditions.push(eq(exchangeRates.toCurrencyId, query.toCurrencyId));
  if (query.dateFrom) conditions.push(gte(exchangeRates.effectiveDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(exchangeRates.effectiveDate, query.dateTo));
  const where = and(...conditions);

  const sortColumn = { effectiveDate: exchangeRates.effectiveDate, createdAt: exchangeRates.createdAt }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  // Only live currencies: a rate whose currency was removed is not a rate
  // anyone can act on, and showing it as "USD → INR" implies otherwise.
  const liveCurrencies = db.select().from(currencies).where(isNull(currencies.deletedAt));
  const fromCurrency = liveCurrencies.as('from_currency');
  const toCurrency = liveCurrencies.as('to_currency');

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: exchangeRates.id,
        fromCurrencyId: exchangeRates.fromCurrencyId,
        fromCode: fromCurrency.code,
        toCurrencyId: exchangeRates.toCurrencyId,
        toCode: toCurrency.code,
        rate: exchangeRates.rate,
        effectiveDate: exchangeRates.effectiveDate,
        source: exchangeRates.source,
        createdAt: exchangeRates.createdAt,
      })
      .from(exchangeRates)
      .innerJoin(fromCurrency, eq(fromCurrency.id, exchangeRates.fromCurrencyId))
      .innerJoin(toCurrency, eq(toCurrency.id, exchangeRates.toCurrencyId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(exchangeRates).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function createExchangeRate(tenantId: string, input: CreateExchangeRateInput, createdBy: string) {
  // Both currencies must belong to this tenant — the ids come from the client.
  await getCurrencyById(tenantId, input.fromCurrencyId);
  await getCurrencyById(tenantId, input.toCurrencyId);

  try {
    const [rate] = await db
      .insert(exchangeRates)
      .values({ ...input, rate: input.rate.toFixed(8), tenantId, createdBy })
      .returning();
    return rate!;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError(`A rate for that pair on ${input.effectiveDate} already exists — edit it instead.`);
    }
    throw error;
  }
}

export async function updateExchangeRate(tenantId: string, id: string, input: UpdateExchangeRateInput, updatedBy: string) {
  const existing = await db.query.exchangeRates.findFirst({
    where: and(eq(exchangeRates.id, id), eq(exchangeRates.tenantId, tenantId), isNull(exchangeRates.deletedAt)),
  });
  if (!existing) throw new NotFoundError('Exchange rate');

  const [updated] = await db
    .update(exchangeRates)
    .set({
      ...(input.rate === undefined ? {} : { rate: input.rate.toFixed(8) }),
      ...(input.source === undefined ? {} : { source: input.source }),
      updatedBy,
      updatedAt: new Date(),
    })
    .where(and(eq(exchangeRates.id, id), eq(exchangeRates.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

export async function deleteExchangeRate(tenantId: string, id: string, deletedBy: string) {
  const existing = await db.query.exchangeRates.findFirst({
    where: and(eq(exchangeRates.id, id), eq(exchangeRates.tenantId, tenantId), isNull(exchangeRates.deletedAt)),
  });
  if (!existing) throw new NotFoundError('Exchange rate');

  await db
    .update(exchangeRates)
    .set({ deletedAt: new Date(), updatedBy: deletedBy })
    .where(and(eq(exchangeRates.id, id), eq(exchangeRates.tenantId, tenantId)));

  return existing;
}

/**
 * The rate that applied to a pair on a date: the most recent one effective on
 * or before it.
 *
 * A rate stays in force until a later one supersedes it, so a document dated
 * between two published rates converts at the earlier one — not at today's,
 * and not at nothing.
 */
export async function resolveRate(tenantId: string, fromCurrencyId: string, toCurrencyId: string, onDate: string) {
  if (fromCurrencyId === toCurrencyId) {
    return { rate: '1.00000000', effectiveDate: onDate, identity: true as const };
  }

  const [direct] = await db
    .select({ rate: exchangeRates.rate, effectiveDate: exchangeRates.effectiveDate })
    .from(exchangeRates)
    .where(
      and(
        eq(exchangeRates.tenantId, tenantId),
        eq(exchangeRates.fromCurrencyId, fromCurrencyId),
        eq(exchangeRates.toCurrencyId, toCurrencyId),
        lte(exchangeRates.effectiveDate, onDate),
        isNull(exchangeRates.deletedAt),
      ),
    )
    .orderBy(desc(exchangeRates.effectiveDate))
    .limit(1);

  if (direct) return { ...direct, identity: false as const, inverted: false as const };

  // Fall back to the reciprocal of the opposite direction rather than
  // demanding both directions be maintained by hand.
  const [reverse] = await db
    .select({ rate: exchangeRates.rate, effectiveDate: exchangeRates.effectiveDate })
    .from(exchangeRates)
    .where(
      and(
        eq(exchangeRates.tenantId, tenantId),
        eq(exchangeRates.fromCurrencyId, toCurrencyId),
        eq(exchangeRates.toCurrencyId, fromCurrencyId),
        lte(exchangeRates.effectiveDate, onDate),
        isNull(exchangeRates.deletedAt),
      ),
    )
    .orderBy(desc(exchangeRates.effectiveDate))
    .limit(1);

  if (!reverse) {
    throw new NotFoundError(`No exchange rate for that currency pair effective on or before ${onDate}`);
  }

  return {
    rate: (1 / Number(reverse.rate)).toFixed(8),
    effectiveDate: reverse.effectiveDate,
    identity: false as const,
    inverted: true as const,
  };
}

/* ------------------------------------------------------------------ */
/* Payment terms                                                       */
/* ------------------------------------------------------------------ */

export async function listPaymentTerms(tenantId: string, query: PaymentTermListQuery) {
  const conditions = [eq(paymentTermsMaster.tenantId, tenantId), isNull(paymentTermsMaster.deletedAt)];
  if (query.search) {
    conditions.push(
      or(ilike(paymentTermsMaster.code, `%${query.search}%`), ilike(paymentTermsMaster.name, `%${query.search}%`))!,
    );
  }
  if (query.isActive !== undefined) conditions.push(eq(paymentTermsMaster.isActive, query.isActive));
  const where = and(...conditions);

  const sortColumn = {
    code: paymentTermsMaster.code,
    name: paymentTermsMaster.name,
    days: paymentTermsMaster.days,
    createdAt: paymentTermsMaster.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(paymentTermsMaster)
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(paymentTermsMaster).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getPaymentTermById(tenantId: string, id: string) {
  const term = await db.query.paymentTermsMaster.findFirst({
    where: and(eq(paymentTermsMaster.id, id), eq(paymentTermsMaster.tenantId, tenantId), isNull(paymentTermsMaster.deletedAt)),
  });
  if (!term) throw new NotFoundError('Payment term');
  return term;
}

export async function createPaymentTerm(tenantId: string, input: CreatePaymentTermInput, createdBy: string) {
  try {
    const [term] = await db.insert(paymentTermsMaster).values({ ...input, tenantId, createdBy }).returning();
    return term!;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(`Payment term ${input.code} already exists`);
    throw error;
  }
}

export async function updatePaymentTerm(tenantId: string, id: string, input: UpdatePaymentTermInput, updatedBy: string) {
  const existing = await getPaymentTermById(tenantId, id);
  try {
    const [updated] = await db
      .update(paymentTermsMaster)
      .set({ ...input, updatedBy, updatedAt: new Date() })
      .where(and(eq(paymentTermsMaster.id, id), eq(paymentTermsMaster.tenantId, tenantId)))
      .returning();
    return { before: existing, after: updated! };
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(`Payment term ${input.code} already exists`);
    throw error;
  }
}

export async function deletePaymentTerm(tenantId: string, id: string, deletedBy: string) {
  const existing = await getPaymentTermById(tenantId, id);
  await db
    .update(paymentTermsMaster)
    .set({ deletedAt: new Date(), updatedBy: deletedBy })
    .where(and(eq(paymentTermsMaster.id, id), eq(paymentTermsMaster.tenantId, tenantId)));
  return existing;
}

/** Due date from an invoice date and a term's credit days. */
export async function computeDueDate(tenantId: string, paymentTermId: string, invoiceDate: string) {
  const term = await getPaymentTermById(tenantId, paymentTermId);
  const due = new Date(`${invoiceDate}T00:00:00Z`);
  due.setUTCDate(due.getUTCDate() + term.days);
  return { dueDate: due.toISOString().slice(0, 10), days: term.days, term };
}
