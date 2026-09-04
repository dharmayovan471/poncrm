import { z } from 'zod';

export const createLeadNoteSchema = z.object({
  note: z.string().min(1, 'Note is required').max(2000),
});
export type CreateLeadNoteInput = z.infer<typeof createLeadNoteSchema>;
