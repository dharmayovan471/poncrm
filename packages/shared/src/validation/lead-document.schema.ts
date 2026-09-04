import { z } from 'zod';

export const createLeadDocumentSchema = z.object({
  fileName: z.string().min(1, 'File name is required').max(255),
  fileUrl: z.string().min(1, 'File URL is required').url('Invalid URL'),
});
export type CreateLeadDocumentInput = z.infer<typeof createLeadDocumentSchema>;
