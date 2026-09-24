import { sql, type SQL } from 'drizzle-orm';
import type { AnyColumn } from 'drizzle-orm';

/**
 * "Does this Lead/Opportunity have a requirement line matching this text?"
 *
 * Buyers quote a manufacturer part number, a model, or a line of the spec —
 * none of which live on the lead/opportunity row itself, so a plain header
 * search silently misses them. This walks the requirement lines to their
 * product and that product's model master, and is shared verbatim by Lead
 * search and Opportunity search so the two can never disagree about what
 * "search by MPN" means.
 *
 * `parentColumn` is the lead/opportunity id column of the outer query;
 * `parentKey` names which `product_requirements` column links back to it.
 */
export function requirementMatchesSearch(parentColumn: AnyColumn, parentKey: 'lead_id' | 'opportunity_id', search: string): SQL {
  const term = `%${search}%`;
  const parentCol = sql.raw(`pr.${parentKey}`);
  return sql`exists (
    select 1
    from product_requirements pr
    left join products p on p.id = pr.product_id
    left join product_models pm on pm.id = p.model_id
    where ${parentCol} = ${parentColumn}
      and pr.deleted_at is null
      and (
        pr.description ilike ${term}
        or pr.remarks ilike ${term}
        or p.mpn_number ilike ${term}
        or p.product_name ilike ${term}
        or p.product_code ilike ${term}
        or p.sku ilike ${term}
        or p.description ilike ${term}
        or pm.name ilike ${term}
      )
  )`;
}
