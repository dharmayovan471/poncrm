import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import {
  CAMPAIGN_RESPONSES,
  EXPENSE_CATEGORIES,
  PERMISSIONS,
  type CampaignResponse,
  type CampaignStatus,
  type ExpenseCategory,
  type PermissionCode,
} from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { Lead } from '../../leads/models/lead.models';
import { LeadService } from '../../leads/services/lead.service';
import type { CampaignDetail, CampaignExpense, CampaignMember } from '../models/campaign.models';
import type { ApplySegmentResult, Segment } from '../models/segment.models';
import { CampaignService } from '../services/campaign.service';
import { SegmentService } from '../services/segment.service';
import { campaignStatusClass, expenseStatusClass, responseClass } from '../campaign-status.util';

type LoadState = 'loading' | 'ready' | 'error';
type Tab = 'overview' | 'audience' | 'expenses';

@Component({
  selector: 'app-campaign-detail',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './campaign-detail.component.html',
})
export class CampaignDetailComponent {
  private readonly campaignService = inject(CampaignService);
  private readonly segmentService = inject(SegmentService);
  private readonly leadService = inject(LeadService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly permissions = inject(PermissionService);

  protected readonly campaignId = this.route.snapshot.paramMap.get('id')!;

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly campaign = signal<CampaignDetail | null>(null);
  protected readonly busy = signal(false);
  protected readonly tab = signal<Tab>('overview');

  protected readonly responses = CAMPAIGN_RESPONSES;
  protected readonly categories = EXPENSE_CATEGORIES;

  protected readonly statusClass = campaignStatusClass;
  protected readonly expenseClass = expenseStatusClass;
  protected readonly responseBadge = responseClass;

  // Audience
  protected readonly members = signal<CampaignMember[]>([]);
  protected readonly memberTotal = signal(0);
  protected readonly responseFilter = signal<CampaignResponse | ''>('');
  protected readonly showAddAudience = signal(false);
  protected readonly candidateLeads = signal<Lead[]>([]);
  protected readonly selectedLeadIds = signal<Set<string>>(new Set());

  // Segments
  protected readonly showApplySegment = signal(false);
  protected readonly segments = signal<Segment[]>([]);
  protected readonly chosenSegmentId = signal('');
  protected readonly lastApply = signal<ApplySegmentResult | null>(null);

  // Expenses
  protected readonly expenses = signal<CampaignExpense[]>([]);
  protected readonly showExpenseForm = signal(false);
  protected readonly newExpense = signal({
    expenseDate: new Date().toISOString().slice(0, 10),
    category: 'ADVERTISING' as ExpenseCategory,
    description: '',
    amount: 0,
    vendor: '',
  });

  constructor() {
    this.load();
  }

  /**
   * Permission checks for the template. Hiding a control the API would refuse
   * keeps the screen honest; the API still enforces every one of these.
   */
  protected readonly P = PERMISSIONS;
  protected can(code: PermissionCode): boolean {
    return this.permissions.has(code);
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  /** Date part of an ISO timestamp, or null so the template can show its own placeholder. */
  protected day(value: string | null | undefined): string | null {
    return value ? value.slice(0, 10) : null;
  }

  protected owner(c: CampaignDetail): string {
    const name = [c.ownerFirstName, c.ownerLastName].filter((p) => !!p).join(' ');
    return name || 'Unassigned';
  }

  /** How much of the planned budget is committed, for the progress meter. */
  protected budgetPercent(c: CampaignDetail): number {
    const budget = Number(c.metrics.plannedBudget);
    if (!budget) return 0;
    return Math.min(100, (Number(c.metrics.actualExpense) / budget) * 100);
  }

  protected overBudget(c: CampaignDetail): boolean {
    return Number(c.metrics.actualExpense) > Number(c.metrics.plannedBudget);
  }

  /** Only expenses reaching POSTED count against the budget. */
  protected pendingSpend(): string {
    const pending = this.expenses()
      .filter((e) => e.status !== 'POSTED' && e.status !== 'REJECTED')
      .reduce((sum, e) => sum + Number(e.amount), 0);
    return pending.toFixed(2);
  }

  protected setTab(tab: Tab): void {
    this.tab.set(tab);
    if (tab === 'audience' && this.members().length === 0) this.loadMembers();
    if (tab === 'expenses' && this.expenses().length === 0) this.loadExpenses();
  }

  protected edit(): void {
    void this.router.navigate(['/marketing/campaigns', this.campaignId, 'edit']);
  }

  protected back(): void {
    void this.router.navigate(['/marketing/campaigns']);
  }

  protected changeStatus(status: CampaignStatus): void {
    this.busy.set(true);
    this.campaignService.changeStatus(this.campaignId, { status }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.campaign.set(res.data);
          this.toast.success(`Campaign ${this.label(status).toLowerCase()}.`);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  /* ---------------- Audience ---------------- */

  protected loadMembers(): void {
    this.campaignService
      .members(this.campaignId, { response: this.responseFilter() || undefined, pageSize: 200 })
      .subscribe({
        next: (res) => {
          if (res.success) {
            this.members.set(res.data.items);
            this.memberTotal.set(res.data.total);
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
  }

  protected openAddAudience(): void {
    this.showAddAudience.set(true);
    this.selectedLeadIds.set(new Set());
    this.leadService.list({ pageSize: 100 }).subscribe({
      next: (res) => {
        if (!res.success) return;
        // Leads already in the audience are filtered out here as a courtesy —
        // the server would skip them anyway, so this is display, not a rule.
        const already = new Set(this.members().map((m) => m.leadId).filter((id) => !!id));
        this.candidateLeads.set(res.data.items.filter((l) => !already.has(l.id)));
      },
      error: () => undefined,
    });
  }

  protected toggleLead(id: string): void {
    this.selectedLeadIds.update((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  protected addSelected(): void {
    const leadIds = [...this.selectedLeadIds()];
    if (leadIds.length === 0) {
      this.toast.error('Select at least one lead.');
      return;
    }
    this.busy.set(true);
    this.campaignService.addMembers(this.campaignId, { leadIds }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.toast.success(
            res.data.skipped > 0
              ? `${res.data.added} added, ${res.data.skipped} already in the audience.`
              : `${res.data.added} added to the audience.`,
          );
          this.showAddAudience.set(false);
          this.loadMembers();
          this.reloadCampaign();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected openApplySegment(): void {
    this.showApplySegment.set(true);
    this.lastApply.set(null);
    this.segmentService.list({ isActive: true, pageSize: 100 }).subscribe({
      next: (res) => { if (res.success) this.segments.set(res.data.items); },
      error: () => undefined,
    });
  }

  /**
   * Applies a saved segment. Opt-outs for the campaign's channel are dropped by
   * the server, and the result says how many — a silent exclusion would leave
   * someone wondering why the audience is smaller than the segment.
   */
  protected applySegment(): void {
    if (!this.chosenSegmentId()) {
      this.toast.error('Choose a segment.');
      return;
    }
    this.busy.set(true);
    this.segmentService
      .applyToCampaign(this.campaignId, { segmentId: this.chosenSegmentId(), includeOptedOut: false, limit: 1000 })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.lastApply.set(res.data);
          this.toast.success(`${res.data.added} added to the audience.`);
          this.loadMembers();
          this.reloadCampaign();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
  }

  protected setResponse(member: CampaignMember, response: CampaignResponse): void {
    this.campaignService.recordResponse(member.id, { response }).subscribe({
      next: (res) => {
        if (!res.success) {
          this.toast.error(res.error.message);
          return;
        }
        this.loadMembers();
        // Response rates are computed server-side, so re-read rather than
        // adjusting a local copy that would drift.
        this.reloadCampaign();
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected convertMember(member: CampaignMember): void {
    this.busy.set(true);
    this.campaignService.convertToLead(member.id, {}).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.toast.success(`${res.data.leadNumber} created from this campaign.`);
          this.loadMembers();
          this.reloadCampaign();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected removeMember(member: CampaignMember): void {
    this.campaignService.removeMember(member.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.loadMembers();
          this.reloadCampaign();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  /* ---------------- Expenses ---------------- */

  protected loadExpenses(): void {
    this.campaignService.expenses(this.campaignId).subscribe({
      next: (res) => {
        if (res.success) this.expenses.set(res.data);
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected updateExpenseField(field: string, value: unknown): void {
    this.newExpense.update((e) => ({ ...e, [field]: value }));
  }

  protected saveExpense(): void {
    const draft = this.newExpense();
    if (!draft.amount || Number(draft.amount) <= 0) {
      this.toast.error('Enter an amount greater than zero.');
      return;
    }
    this.busy.set(true);
    this.campaignService
      .createExpense(this.campaignId, {
        expenseDate: draft.expenseDate,
        category: draft.category,
        amount: Number(draft.amount),
        description: draft.description || undefined,
        vendor: draft.vendor || undefined,
      })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.success) {
            this.toast.success(`${res.data.expenseNumber} recorded as a draft.`);
            this.showExpenseForm.set(false);
            this.newExpense.set({
              expenseDate: new Date().toISOString().slice(0, 10),
              category: 'ADVERTISING',
              description: '',
              amount: 0,
              vendor: '',
            });
            this.loadExpenses();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
  }

  protected submitExpense(expense: CampaignExpense): void {
    this.runExpenseAction(this.campaignService.submitExpense(expense.id), 'submitted for approval');
  }

  protected approveExpense(expense: CampaignExpense): void {
    this.runExpenseAction(this.campaignService.decideExpense(expense.id, { decision: 'APPROVED' }), 'approved');
  }

  protected rejectExpense(expense: CampaignExpense): void {
    this.runExpenseAction(this.campaignService.decideExpense(expense.id, { decision: 'REJECTED' }), 'rejected');
  }

  protected postExpense(expense: CampaignExpense): void {
    this.runExpenseAction(this.campaignService.postExpense(expense.id), 'posted to the budget');
  }

  private runExpenseAction(request: ReturnType<CampaignService['postExpense']>, verb: string): void {
    this.busy.set(true);
    request.subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.toast.success(`${res.data.expenseNumber} ${verb}.`);
          this.loadExpenses();
          // Posting changes the campaign's spend, so the header must re-read.
          this.reloadCampaign();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  private reloadCampaign(): void {
    this.campaignService.get(this.campaignId).subscribe({
      next: (res) => { if (res.success) this.campaign.set(res.data); },
      error: () => undefined,
    });
  }

  private load(): void {
    this.campaignService.get(this.campaignId).subscribe({
      next: (res) => {
        if (res.success) {
          this.campaign.set(res.data);
          this.state.set('ready');
        } else {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }
}
