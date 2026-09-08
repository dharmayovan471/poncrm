import { z } from 'zod';

/**
 * The only thing a client may send the assistant is the question itself.
 *
 * Notably absent: any tenant, user or entity identifier. Those come from the
 * authenticated session on the server — a `tenantId` accepted from the frontend
 * would be a cross-tenant read waiting to happen.
 */
export const assistantAskSchema = z.object({
  question: z.string().trim().min(1, 'Ask a question').max(300, 'Keep the question under 300 characters'),
});

export type AssistantAskInput = z.infer<typeof assistantAskSchema>;
