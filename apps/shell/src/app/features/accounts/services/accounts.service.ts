import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  AccLedgerListQuery,
  ApiResponse,
  CreateAccGroupInput,
  CreateAccLedgerBody,
  CreateExpenseBody,
  CreateVoucherBody,
  ExpenseListQuery,
  PayExpenseBody,
  SaveOpeningBalancesInput,
  UpdateAccLedgerBody,
  UpdateAccSettingsInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type {
  AccExpense,
  AccGroup,
  AccLedger,
  AccSettings,
  AccSummary,
  BalanceSheet,
  BankReco,
  GstSummary,
  DayBook,
  ExpenseList,
  LedgerStatement,
  OpenBill,
  Outstanding,
  OpeningBalances,
  PostingIssue,
  ProfitLoss,
  TdsReport,
  TrialBalance,
  VoucherDetail,
  VoucherPrintData,
} from '../models/accounts.models';

@Injectable({ providedIn: 'root' })
export class AccountsService {
  private readonly api = inject(ApiService);

  summary(): Observable<ApiResponse<AccSummary>> {
    return this.api.get<AccSummary>('/accounts/summary');
  }
  settings(): Observable<ApiResponse<AccSettings>> {
    return this.api.get<AccSettings>('/accounts/settings');
  }
  updateSettings(body: UpdateAccSettingsInput): Observable<ApiResponse<AccSettings>> {
    return this.api.patch<AccSettings>('/accounts/settings', body);
  }

  groups(): Observable<ApiResponse<AccGroup[]>> {
    return this.api.get<AccGroup[]>('/accounts/groups');
  }
  createGroup(body: CreateAccGroupInput): Observable<ApiResponse<AccGroup>> {
    return this.api.post<AccGroup>('/accounts/groups', body);
  }
  renameGroup(id: string, name: string): Observable<ApiResponse<AccGroup>> {
    return this.api.patch<AccGroup>(`/accounts/groups/${id}`, { name });
  }
  deleteGroup(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/accounts/groups/${id}`);
  }

  ledgers(query: Partial<AccLedgerListQuery> = {}): Observable<ApiResponse<AccLedger[]>> {
    return this.api.get<AccLedger[]>('/accounts/ledgers', query as ApiQueryParams);
  }
  createLedger(body: CreateAccLedgerBody): Observable<ApiResponse<AccLedger>> {
    return this.api.post<AccLedger>('/accounts/ledgers', body);
  }
  updateLedger(id: string, body: UpdateAccLedgerBody): Observable<ApiResponse<AccLedger>> {
    return this.api.patch<AccLedger>(`/accounts/ledgers/${id}`, body);
  }
  deleteLedger(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/accounts/ledgers/${id}`);
  }

  openingBalances(): Observable<ApiResponse<OpeningBalances>> {
    return this.api.get<OpeningBalances>('/accounts/opening-balances');
  }
  saveOpeningBalances(body: SaveOpeningBalancesInput): Observable<ApiResponse<OpeningBalances>> {
    return this.api.put<OpeningBalances>('/accounts/opening-balances', body);
  }

  expenses(query: Partial<ExpenseListQuery>): Observable<ApiResponse<ExpenseList>> {
    return this.api.get<ExpenseList>('/accounts/expenses', query as ApiQueryParams);
  }
  createExpense(body: CreateExpenseBody): Observable<ApiResponse<AccExpense>> {
    return this.api.post<AccExpense>('/accounts/expenses', body);
  }
  payExpense(id: string, body: PayExpenseBody): Observable<ApiResponse<AccExpense>> {
    return this.api.post<AccExpense>(`/accounts/expenses/${id}/pay`, body);
  }
  cancelExpense(id: string, reason: string): Observable<ApiResponse<AccExpense>> {
    return this.api.post<AccExpense>(`/accounts/expenses/${id}/cancel`, { reason });
  }

  dayBook(query: { from: string; to: string; voucherType?: string }): Observable<ApiResponse<DayBook>> {
    return this.api.get<DayBook>('/accounts/vouchers', query);
  }
  voucher(id: string): Observable<ApiResponse<VoucherDetail>> {
    return this.api.get<VoucherDetail>(`/accounts/vouchers/${id}`);
  }
  createVoucher(body: CreateVoucherBody): Observable<ApiResponse<VoucherDetail>> {
    return this.api.post<VoucherDetail>('/accounts/vouchers', body);
  }
  voucherPrint(id: string): Observable<ApiResponse<VoucherPrintData>> {
    return this.api.get<VoucherPrintData>(`/accounts/vouchers/${id}/print`);
  }
  cancelVoucher(id: string, reason: string): Observable<ApiResponse<VoucherDetail>> {
    return this.api.post<VoucherDetail>(`/accounts/vouchers/${id}/cancel`, { reason });
  }
  bills(query: { ledgerId: string; asOf?: string; includeSettled?: boolean }): Observable<ApiResponse<OpenBill[]>> {
    return this.api.get<OpenBill[]>('/accounts/bills', query as ApiQueryParams);
  }
  outstanding(query: { side: 'PAYABLE' | 'RECEIVABLE'; asOf: string }): Observable<ApiResponse<Outstanding>> {
    return this.api.get<Outstanding>('/accounts/reports/outstanding', query);
  }
  balanceSheet(asOf: string): Observable<ApiResponse<BalanceSheet>> {
    return this.api.get<BalanceSheet>('/accounts/reports/balance-sheet', { asOf });
  }
  gstSummary(query: { from: string; to: string }): Observable<ApiResponse<GstSummary>> {
    return this.api.get<GstSummary>('/accounts/reports/gst', query);
  }
  tdsReport(query: { from: string; to: string; side: 'PAYABLE' | 'RECEIVABLE' }): Observable<ApiResponse<TdsReport>> {
    return this.api.get<TdsReport>('/accounts/reports/tds', query);
  }
  bankReco(query: { ledgerId: string; asOf: string; showCleared?: boolean }): Observable<ApiResponse<BankReco>> {
    return this.api.get<BankReco>('/accounts/bank-reco', query as ApiQueryParams);
  }
  saveBankReco(rows: Array<{ lineId: string; bankDate: string | null }>): Observable<ApiResponse<{ updated: number; cleared: number }>> {
    return this.api.put<{ updated: number; cleared: number }>('/accounts/bank-reco', { rows });
  }
  ledgerStatement(query: { ledgerId: string; from: string; to: string }): Observable<ApiResponse<LedgerStatement>> {
    return this.api.get<LedgerStatement>('/accounts/reports/ledger', query);
  }
  trialBalance(query: { from: string; to: string }): Observable<ApiResponse<TrialBalance>> {
    return this.api.get<TrialBalance>('/accounts/reports/trial-balance', query);
  }
  profitLoss(query: { from: string; to: string }): Observable<ApiResponse<ProfitLoss>> {
    return this.api.get<ProfitLoss>('/accounts/reports/profit-loss', query);
  }

  postingIssues(includeResolved = false): Observable<ApiResponse<PostingIssue[]>> {
    return this.api.get<PostingIssue[]>('/accounts/posting-issues', { includeResolved });
  }
  retryIssue(id: string): Observable<ApiResponse<PostingIssue>> {
    return this.api.post<PostingIssue>(`/accounts/posting-issues/${id}/retry`, {});
  }
  postPending(): Observable<ApiResponse<{ checked: number }>> {
    return this.api.post<{ checked: number }>('/accounts/posting-issues/post-pending', {});
  }
}

/** Indian financial year (Apr–Mar) containing today, for report defaults. */
export function currentFinancialYear(): { from: string; to: string } {
  const now = new Date();
  const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` };
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function monthStartIso(): string {
  return `${todayIso().slice(0, 8)}01`;
}

/** A signed balance as Tally shows it: amount plus Dr/Cr. */
export function drCr(value: string | number): { amount: number; side: 'Dr' | 'Cr' | '' } {
  const n = Number(value ?? 0);
  return { amount: Math.abs(n), side: n > 0 ? 'Dr' : n < 0 ? 'Cr' : '' };
}
