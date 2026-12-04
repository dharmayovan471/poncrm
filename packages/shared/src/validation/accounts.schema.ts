import { z } from 'zod';
import { ACC_LEDGER_KINDS } from '../constants/accounts';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const money = z.coerce.number().finite().min(0).max(9_999_999_999);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

export const createAccGroupSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(150),
  parentId: z.string().uuid('Choose the parent group'),
});
export type CreateAccGroupInput = z.infer<typeof createAccGroupSchema>;

export const updateAccGroupSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(150),
});
export type UpdateAccGroupInput = z.infer<typeof updateAccGroupSchema>;

/** Party ledgers (SUPPLIER/CUSTOMER) are created by the system, never by hand. */
const manualLedgerKinds = ACC_LEDGER_KINDS.filter((k) => k === 'GENERAL' || k === 'CASH' || k === 'BANK') as [
  'GENERAL',
  'CASH',
  'BANK',
];

export const createAccLedgerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  groupId: z.string().uuid('Choose a group'),
  kind: z.enum(manualLedgerKinds).default('GENERAL'),
  gstin: optionalText(20),
  bankName: optionalText(150),
  accountNumber: optionalText(50),
  ifsc: optionalText(20),
  branch: optionalText(150),
  openingBalance: money.default(0),
  openingType: z.enum(['DR', 'CR']).default('DR'),
  notes: optionalText(500),
});
export type CreateAccLedgerInput = z.infer<typeof createAccLedgerSchema>;

export const updateAccLedgerSchema = createAccLedgerSchema.partial().extend({
  isActive: z.boolean().optional(),
});
export type UpdateAccLedgerInput = z.infer<typeof updateAccLedgerSchema>;

export const accLedgerListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  groupId: z.string().uuid().optional(),
  kind: z.enum(ACC_LEDGER_KINDS).optional(),
  /** Comma-separated kinds, e.g. CASH,BANK for the cash/bank book picker. */
  kinds: z.string().max(100).optional(),
  includeInactive: z.coerce.boolean().optional(),
});
export type AccLedgerListQuery = z.infer<typeof accLedgerListQuerySchema>;

export const saveOpeningBalancesSchema = z.object({
  rows: z
    .array(
      z.object({
        ledgerId: z.string().uuid(),
        openingBalance: money,
        openingType: z.enum(['DR', 'CR']),
      }),
    )
    .max(5000),
});
export type SaveOpeningBalancesInput = z.infer<typeof saveOpeningBalancesSchema>;

export const updateAccSettingsSchema = z.object({
  booksStartDate: isoDate,
  defaultBankLedgerId: z.string().uuid().nullable().optional(),
});
export type UpdateAccSettingsInput = z.infer<typeof updateAccSettingsSchema>;

export const createExpenseSchema = z
  .object({
    expenseDate: isoDate,
    expenseLedgerId: z.string().uuid('Choose the expense head'),
    taxableAmount: z.coerce.number().finite().positive('Amount must be more than zero').max(9_999_999_999),
    gstPercent: z.coerce.number().min(0).max(28).default(0),
    isInterState: z.boolean().default(false),
    /** PAID: money left a cash/bank ledger now. UNPAID: owed to a creditor ledger. */
    paymentStatus: z.enum(['PAID', 'UNPAID']),
    paidFromLedgerId: z.string().uuid().optional(),
    creditorLedgerId: z.string().uuid().optional(),
    payeeName: optionalText(200),
    billNumber: optionalText(60),
    billDate: isoDate.optional(),
    paidBy: optionalText(150),
    remarks: optionalText(1000),
  })
  .superRefine((v, ctx) => {
    if (v.paymentStatus === 'PAID' && !v.paidFromLedgerId) {
      ctx.addIssue({ code: 'custom', path: ['paidFromLedgerId'], message: 'Choose where it was paid from' });
    }
    if (v.paymentStatus === 'UNPAID' && !v.creditorLedgerId) {
      ctx.addIssue({ code: 'custom', path: ['creditorLedgerId'], message: 'Choose who it is owed to' });
    }
  });
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;

export const payExpenseSchema = z.object({
  paymentDate: isoDate,
  paidFromLedgerId: z.string().uuid('Choose where it was paid from'),
  referenceNumber: optionalText(100),
});
export type PayExpenseInput = z.infer<typeof payExpenseSchema>;

export const accCancelSchema = z.object({
  reason: z.string().trim().min(3, 'Give a reason').max(500),
});
export type AccCancelInput = z.infer<typeof accCancelSchema>;

export const expenseListQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  status: z.enum(['PAID', 'UNPAID', 'CANCELLED']).optional(),
  expenseLedgerId: z.string().uuid().optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
});
export type ExpenseListQuery = z.infer<typeof expenseListQuerySchema>;

export const accPeriodQuerySchema = z.object({
  from: isoDate,
  to: isoDate,
});
export type AccPeriodQuery = z.infer<typeof accPeriodQuerySchema>;

export const ledgerStatementQuerySchema = accPeriodQuerySchema.extend({
  ledgerId: z.string().uuid(),
});
export type LedgerStatementQuery = z.infer<typeof ledgerStatementQuerySchema>;

export const dayBookQuerySchema = accPeriodQuerySchema.extend({
  voucherType: z.string().max(30).optional(),
});
export type DayBookQuery = z.infer<typeof dayBookQuerySchema>;

/* Request bodies as the client sends them (before defaults/transforms run). */
export type CreateAccLedgerBody = z.input<typeof createAccLedgerSchema>;
export type UpdateAccLedgerBody = z.input<typeof updateAccLedgerSchema>;
export type CreateExpenseBody = z.input<typeof createExpenseSchema>;
export type PayExpenseBody = z.input<typeof payExpenseSchema>;
