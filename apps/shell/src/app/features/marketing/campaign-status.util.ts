/** Badge colours for the campaign and expense lifecycles, shared by every marketing screen. */

const CAMPAIGN_CLASSES: Record<string, string> = {
  DRAFT: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  SCHEDULED: 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  RUNNING: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  PAUSED: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  COMPLETED: 'bg-purple-50 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  CANCELLED: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
};

const EXPENSE_CLASSES: Record<string, string> = {
  DRAFT: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  SUBMITTED: 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  APPROVED: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  REJECTED: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  POSTED: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
};

const RESPONSE_CLASSES: Record<string, string> = {
  PENDING: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  CONTACTED: 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  INTERESTED: 'bg-teal-50 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300',
  NOT_INTERESTED: 'bg-orange-50 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
  CONVERTED: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  UNSUBSCRIBED: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  INVALID: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
};

const FALLBACK = 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300';

export const campaignStatusClass = (status: string | null | undefined): string =>
  CAMPAIGN_CLASSES[status ?? ''] ?? FALLBACK;

export const expenseStatusClass = (status: string | null | undefined): string =>
  EXPENSE_CLASSES[status ?? ''] ?? FALLBACK;

export const responseClass = (response: string | null | undefined): string =>
  RESPONSE_CLASSES[response ?? ''] ?? FALLBACK;
