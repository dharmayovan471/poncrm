import type { TaskPriority, TaskStatus } from '@pon/shared';

export interface CrmTask {
  id: string;
  title: string;
  description: string | null;
  dueDate: string;
  dueTime: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  leadId: string | null;
  opportunityId: string | null;
  customerId: string | null;
  assignedTo: string | null;
  assigneeName: string | null;
  relatedLabel: string | null;
  completedAt: string | null;
  cancelledReason: string | null;
  createdAt: string;
}
