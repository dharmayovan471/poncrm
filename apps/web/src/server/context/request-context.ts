import { AsyncLocalStorage } from 'node:async_hooks';
import type { ActorType } from '@pon/shared';

export interface RequestContextStore {
  actorType: ActorType;
  userId: string;
  /** Resolved server-side from the verified JWT ONLY. Never trust client-supplied tenant_id. */
  tenantId: string | null;
  /** Resolved fresh per-request by with-auth.ts, never trusted from the JWT — see resolveTenantUserPermissions's comment. */
  permissions: string[];
  /** 'ALL' means unrestricted. Resolved the same way and at the same time as `permissions`, so a scope change takes effect on the very next request. */
  warehouseAccessMode?: 'ALL' | 'SPECIFIC';
  warehouseIds?: string[];
  ip: string;
  userAgent: string;
}

const storage = new AsyncLocalStorage<RequestContextStore>();

export class RequestContext {
  static run<T>(store: RequestContextStore, fn: () => T): T {
    return storage.run(store, fn);
  }

  static get(): RequestContextStore | undefined {
    return storage.getStore();
  }

  static current(): RequestContextStore {
    const store = storage.getStore();
    if (!store) {
      throw new Error('RequestContext.current() called outside of a withAuth-wrapped handler');
    }
    return store;
  }

  /** For handlers wrapped with `actorTypes: ['TENANT_USER']`, where tenantId is always set. */
  static requireTenantId(): string {
    const tenantId = RequestContext.current().tenantId;
    if (!tenantId) {
      throw new Error('RequestContext.requireTenantId() called outside a TENANT_USER-scoped handler');
    }
    return tenantId;
  }
}
