import { z } from 'zod';

export const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_STATUSES = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** At most one related record — a task may stand alone or point at exactly one. */
function atMostOneRelation(v: { leadId?: string; opportunityId?: string; customerId?: string }) {
  return [v.leadId, v.opportunityId, v.customerId].filter(Boolean).length <= 1;
}

export const createTaskSchema = z
  .object({
    title: z.string().min(1, 'Title is required').max(255),
    description: z.string().max(2000).optional(),
    dueDate: z.string().min(1, 'Due date is required'),
    dueTime: z.string().max(5).optional(),
    priority: z.enum(TASK_PRIORITIES).default('MEDIUM'),
    leadId: z.string().uuid().optional(),
    opportunityId: z.string().uuid().optional(),
    customerId: z.string().uuid().optional(),
    assignedTo: z.string().uuid().optional(),
  })
  .refine(atMostOneRelation, { message: 'A task can relate to only one record', path: ['leadId'] });
export type CreateTaskInput = z.infer<typeof createTaskSchema>;

export const updateTaskSchema = z
  .object({
    title: z.string().min(1).max(255).optional(),
    description: z.string().max(2000).optional(),
    dueDate: z.string().min(1).optional(),
    dueTime: z.string().max(5).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    leadId: z.string().uuid().optional(),
    opportunityId: z.string().uuid().optional(),
    customerId: z.string().uuid().optional(),
    assignedTo: z.string().uuid().optional(),
  })
  .refine(atMostOneRelation, { message: 'A task can relate to only one record', path: ['leadId'] });
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

export const cancelTaskSchema = z.object({
  cancelledReason: z.string().min(1, 'A reason is required').max(255),
});
export type CancelTaskInput = z.infer<typeof cancelTaskSchema>;

export const taskListQuerySchema = z.object({
  filter: z.enum(['today', 'overdue', 'upcoming', 'all']).default('all'),
  status: z.enum(TASK_STATUSES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  assignedTo: z.string().uuid().optional(),
  leadId: z.string().uuid().optional(),
  opportunityId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  search: z.string().max(255).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
});
export type TaskListQuery = z.infer<typeof taskListQuerySchema>;
