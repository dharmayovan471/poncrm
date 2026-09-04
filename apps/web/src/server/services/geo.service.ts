import { and, asc, eq, ilike } from 'drizzle-orm';
import type { CountryListQuery, CreateDistrictInput, DistrictListQuery, StateListQuery, UpdateDistrictInput } from '@pon/shared';
import { countries, db, districts, states } from '../db';
import { ConflictError, NotFoundError, isUniqueViolation } from '@/lib/http';

/** Global reference data — no tenant filtering, the same list for every tenant. */
export async function listCountries(query: CountryListQuery) {
  const conditions = [eq(countries.isActive, true)];
  if (query.search) conditions.push(ilike(countries.name, `%${query.search}%`));

  return db
    .select()
    .from(countries)
    .where(and(...conditions))
    .orderBy(asc(countries.name))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
}

export async function listStates(query: StateListQuery) {
  const conditions = [eq(states.isActive, true)];
  if (query.countryId) conditions.push(eq(states.countryId, query.countryId));
  if (query.search) conditions.push(ilike(states.name, `%${query.search}%`));

  return db
    .select()
    .from(states)
    .where(and(...conditions))
    .orderBy(asc(states.name))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
}

/**
 * Districts start unseeded (see geo.schema.ts) so, unlike Country/State,
 * this list also supports create/update — an admin populates the ones their
 * tenant actually operates in. Still global reference data: no tenantId.
 */
export async function listDistricts(query: DistrictListQuery) {
  const conditions = [];
  if (query.isActive !== undefined) conditions.push(eq(districts.isActive, query.isActive));
  if (query.stateId) conditions.push(eq(districts.stateId, query.stateId));
  if (query.search) conditions.push(ilike(districts.name, `%${query.search}%`));

  return db
    .select()
    .from(districts)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(asc(districts.name))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
}

export async function createDistrict(input: CreateDistrictInput) {
  const [state] = await db.select({ id: states.id }).from(states).where(eq(states.id, input.stateId)).limit(1);
  if (!state) throw new NotFoundError('State');

  try {
    const [row] = await db.insert(districts).values(input).returning();
    return row!;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(`District "${input.name}" already exists in this state`);
    throw error;
  }
}

export async function updateDistrict(id: string, input: UpdateDistrictInput) {
  const [existing] = await db.select().from(districts).where(eq(districts.id, id)).limit(1);
  if (!existing) throw new NotFoundError('District');

  try {
    const [row] = await db.update(districts).set(input).where(eq(districts.id, id)).returning();
    return row!;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(`District "${input.name}" already exists in this state`);
    throw error;
  }
}
