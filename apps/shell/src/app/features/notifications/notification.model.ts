/**
 * Some entries may be synthetic follow-up reminders without a persisted
 * `id` (e.g. generated on the fly from due follow-ups) - callers must handle
 * a missing/absent id gracefully rather than assuming every notification can
 * be marked read.
 */
export interface AppNotification {
  id: string | null;
  type: string;
  title: string;
  message: string;
  entity: string | null;
  entityId: string | null;
  isRead: boolean;
  createdAt: string;
}
