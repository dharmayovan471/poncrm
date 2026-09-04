import { auditLogs, db } from '../db';
import { RequestContext } from '../context/request-context';

export interface AuditParams {
  action: string;
  entity: string;
  entityId?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
}

/**
 * Writes an audit trail row. Pulls actor/tenant/ip/userAgent from the
 * current RequestContext. Never throws into the caller — an audit-log
 * failure must not break the underlying business operation.
 */
export async function audit(params: AuditParams): Promise<void> {
  try {
    const store = RequestContext.current();
    await db.insert(auditLogs).values({
      tenantId: store.tenantId,
      userId: store.userId,
      actorType: store.actorType,
      action: params.action,
      entity: params.entity,
      entityId: params.entityId ?? null,
      oldValue: params.oldValue ?? null,
      newValue: params.newValue ?? null,
      ipAddress: store.ip,
      userAgent: store.userAgent,
    });
  } catch (error) {
    console.error('[audit_log_failed]', error);
  }
}
