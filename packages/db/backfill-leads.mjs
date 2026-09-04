/**
 * Backfills lead classification foreign keys from the legacy enum/varchar
 * columns. Idempotent: only rows whose id is still null are touched.
 *
 * Matching is tenant-scoped and by master CODE, never by name — a tenant that
 * renamed "New" to "Fresh Enquiry" still has code NEW, and must still map.
 */
import fs from 'node:fs';
const env = fs.readFileSync('../../apps/web/.env.local', 'utf8')
  .split('\n').find((l) => l.startsWith('DATABASE_URL='));
process.env.DATABASE_URL = env.split('=').slice(1).join('=').trim();

const { Pool } = await import('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const client = await pool.connect();

/** Legacy free-text sources seen in the wild → seeded master codes. */
const SOURCE_ALIASES = {
  WEBSITE: 'WEBSITE', WEB: 'WEBSITE', 'WEB SITE': 'WEBSITE',
  REFERRAL: 'REFERRAL', REFERENCE: 'REFERRAL',
  GOOGLE: 'GOOGLE', ADWORDS: 'GOOGLE', 'GOOGLE ADS': 'GOOGLE',
  FACEBOOK: 'FACEBOOK', FB: 'FACEBOOK',
  INSTAGRAM: 'INSTAGRAM', INSTA: 'INSTAGRAM',
  EXHIBITION: 'EXHIBITION', EXPO: 'EXHIBITION', 'TRADE SHOW': 'EXHIBITION',
  'COLD CALL': 'COLD_CALL', COLD_CALL: 'COLD_CALL', COLDCALL: 'COLD_CALL',
  EMAIL: 'EMAIL', MAIL: 'EMAIL',
  CAMPAIGN: 'CAMPAIGN',
  OTHER: 'OTHER',
};

try {
  await client.query('BEGIN');

  const linkByCode = async (column, table, sourceExpr) => {
    const sql = `
      update leads l
      set ${column} = m.id
      from ${table} m
      where m.tenant_id = l.tenant_id
        and m.deleted_at is null
        and m.code = ${sourceExpr}
        and l.${column} is null`;
    const res = await client.query(sql);
    console.log(`  ${column}: ${res.rowCount} row(s) linked`);
    return res.rowCount;
  };

  console.log('Backfilling lead classification FKs...');
  await linkByCode('lead_status_id', 'lead_statuses', 'l.status::text');
  await linkByCode('lead_temperature_id', 'lead_temperatures', 'l.temperature::text');

  // Sources are free text: normalise, then map through the alias table.
  const caseArms = Object.entries(SOURCE_ALIASES)
    .map(([from, to]) => `when upper(trim(l.lead_source)) = '${from}' then '${to}'`)
    .join(' ');
  await linkByCode(
    'lead_source_id',
    'lead_sources',
    `(case ${caseArms} else upper(replace(trim(l.lead_source), ' ', '_')) end)`,
  );

  // Stage is new — seed every lead into the stage matching its status behaviour.
  const stageRes = await client.query(`
    update leads l
    set lead_stage_id = s.id
    from lead_stages s, lead_statuses st
    where st.id = l.lead_status_id
      and s.tenant_id = l.tenant_id
      and s.deleted_at is null
      and s.behaviour = st.behaviour
      and l.lead_stage_id is null
      and s.id = (
        select s2.id from lead_stages s2
        where s2.tenant_id = l.tenant_id and s2.deleted_at is null and s2.behaviour = st.behaviour
        order by s2.sort_order limit 1
      )`);
  console.log(`  lead_stage_id: ${stageRes.rowCount} row(s) linked`);

  // Verification — every live lead must end up classified.
  const check = await client.query(`
    select
      count(*)::int total,
      count(*) filter (where lead_status_id is null)::int missing_status,
      count(*) filter (where lead_temperature_id is null)::int missing_temperature,
      count(*) filter (where lead_stage_id is null)::int missing_stage,
      count(*) filter (where lead_source is not null and lead_source <> '' and lead_source_id is null)::int missing_source
    from leads where deleted_at is null`);
  const row = check.rows[0];
  console.log('\nVerification:', row);

  if (row.missing_status > 0 || row.missing_temperature > 0 || row.missing_stage > 0 || row.missing_source > 0) {
    throw new Error('Backfill incomplete — rolling back rather than leaving leads half-classified');
  }

  await client.query('COMMIT');
  console.log('\nBackfill committed. Every live lead is classified.');
} catch (error) {
  await client.query('ROLLBACK');
  console.error('ROLLED BACK:', error.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
