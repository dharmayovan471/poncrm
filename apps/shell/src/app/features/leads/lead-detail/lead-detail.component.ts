import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTabsModule } from '@angular/material/tabs';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin, type Observable } from 'rxjs';
import { assignLeadSchema, PERMISSIONS, type ApiResponse } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { zodValidate } from '../../../core/validation/zod-form';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { customerRequiredDialog } from '../../../shared/components/customer-required-dialog/customer-required-dialog.component';
import { promptDialog } from '../../../shared/components/prompt-dialog/prompt-dialog.component';
import { LeadActivityService } from '../services/lead-activity.service';
import { LeadFollowUpService } from '../services/lead-follow-up.service';
import { LeadNoteService } from '../services/lead-note.service';
import { LeadFormComponent } from '../lead-form/lead-form.component';
import type { Lead, LeadFollowUp } from '../models/lead.models';
import { LeadService } from '../services/lead.service';
import { openConvertLeadDialog } from './convert-lead-dialog.component';
import { ContactsTabComponent } from './tabs/contacts-tab.component';
import { DocumentsTabComponent } from './tabs/documents-tab.component';
import { FollowUpsTabComponent } from './tabs/follow-ups-tab.component';
import { NotesTabComponent } from './tabs/notes-tab.component';
import { TimelineTabComponent } from './tabs/timeline-tab.component';
import { CustomerService } from '../../crm/services/customer.service';
import { OpportunityService } from '../../crm/services/opportunity.service';
import { ProductsTabComponent } from '../../crm/product-requirements/products-tab.component';
import { AiIntelligenceCardComponent } from '../../ai/shared/ai-intelligence-card.component';

type LoadState = 'loading' | 'success' | 'error';

/**
 * Engagement is a real, honestly-derived heuristic from actual recorded
 * activity - NOT a fabricated/AI score. Weighted: activities (most
 * effortful) > completed follow-ups > notes, capped at 100.
 */
function computeEngagementScore(activityCount: number, noteCount: number, completedFollowUps: number): number {
  const raw = activityCount * 12 + completedFollowUps * 15 + noteCount * 6;
  return Math.min(100, raw);
}

/** Lead detail: header + status actions (Assign/Qualify/Convert/Mark Lost/Delete) + tabbed sub-resources. */
@Component({
  selector: 'app-lead-detail',
  imports: [
    DatePipe,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatProgressSpinnerModule,
    MatTabsModule,
    LeadFormComponent,
    NotesTabComponent,
    DocumentsTabComponent,
    FollowUpsTabComponent,
    TimelineTabComponent,
    ProductsTabComponent,
    ContactsTabComponent,
    AiIntelligenceCardComponent,
  ],
  templateUrl: './lead-detail.component.html',
  styleUrl: './lead-detail.component.scss',
})
export class LeadDetailComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly leadService = inject(LeadService);
  private readonly customerService = inject(CustomerService);
  private readonly opportunityService = inject(OpportunityService);
  private readonly activityService = inject(LeadActivityService);
  private readonly noteService = inject(LeadNoteService);
  private readonly followUpService = inject(LeadFollowUpService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  protected readonly state = signal<LoadState>('loading');
  protected readonly lead = signal<Lead | null>(null);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly actionBusy = signal(false);
  protected readonly selectedTabIndex = signal(0);

  protected readonly engagementScore = signal(0);
  protected readonly upcomingFollowUps = signal<LeadFollowUp[]>([]);

  protected readonly leadId = this.route.snapshot.paramMap.get('id') ?? '';

  /** The AI card is hidden outright for users without AI access, rather than shown empty. */
  protected readonly canViewAi = computed(() => this.permissions.has(PERMISSIONS.AI_VIEW));

  /** A converted or lost lead has its answer already — the card says so instead of scoring it. */
  protected readonly isLeadClosed = computed(() => {
    const behaviour = this.lead()?.statusBehaviour;
    return behaviour === 'CONVERTED' || behaviour === 'LOST';
  });

  protected readonly engagementRing = computed(() => {
    const circumference = 2 * Math.PI * 40;
    const score = this.engagementScore();
    return {
      dashArray: `${(score / 100) * circumference} ${circumference}`,
    };
  });

  constructor() {
    this.load();
    this.applyTabQueryParam();
  }

  /** Lets the Lead List row menu ("Add Follow-up"/"Add Activity"/"Upload Attachment") deep-link straight to the right tab via `?tab=`. */
  private applyTabQueryParam(): void {
    const tab = this.route.snapshot.queryParamMap.get('tab');
    const index = ({ overview: 0, products: 1, contacts: 2, activities: 3, notes: 4, documents: 5, 'follow-ups': 6, timeline: 7 } as Record<string, number>)[tab ?? ''];
    if (index !== undefined) this.selectedTabIndex.set(index);
  }

  protected load(): void {
    this.state.set('loading');
    this.leadService.get(this.leadId).subscribe({
      next: (res) => {
        if (res.success) {
          this.lead.set(res.data);
          this.state.set('success');
          this.loadEngagementSignals();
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

  private loadEngagementSignals(): void {
    forkJoin({
      activities: this.activityService.list(this.leadId),
      notes: this.noteService.list(this.leadId),
      followUps: this.followUpService.listForLead(this.leadId),
    }).subscribe(({ activities, notes, followUps }) => {
      const activityCount = activities.success ? activities.data.length : 0;
      const noteCount = notes.success ? notes.data.length : 0;
      const allFollowUps = followUps.success ? followUps.data : [];
      const completedCount = allFollowUps.filter((f) => f.status === 'COMPLETED').length;

      this.engagementScore.set(computeEngagementScore(activityCount, noteCount, completedCount));
      this.upcomingFollowUps.set(
        allFollowUps
          .filter((f) => f.status === 'PENDING')
          .sort((a, b) => a.followUpDate.localeCompare(b.followUpDate))
          .slice(0, 3),
      );
    });
  }

  protected initials(name: string): string {
    const parts = name.trim().split(/\s+/);
    return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')).toUpperCase();
  }

  protected onOverviewSaved(lead: Lead): void {
    this.lead.set(lead);
  }

  protected assign(): void {
    promptDialog(this.dialog, {
      title: 'Assign lead',
      label: 'User ID (uuid)',
      confirmLabel: 'Assign',
    }).subscribe((userId) => {
      if (!userId) return;

      const validation = zodValidate(assignLeadSchema, { assignedTo: userId });
      if (!validation.success) {
        this.toast.error(validation.fieldErrors['assignedTo']?.[0] ?? 'Invalid user ID.');
        return;
      }

      this.runAction(this.leadService.assign(this.leadId, validation.data), 'Lead assigned.');
    });
  }

  protected qualify(): void {
    promptDialog(this.dialog, {
      title: 'Qualify lead',
      label: 'Qualification notes',
      confirmLabel: 'Qualify',
      required: false,
    }).subscribe((notes) => {
      if (notes === null) return;
      this.runAction(
        this.leadService.qualify(this.leadId, { qualificationNotes: notes || undefined }),
        'Lead qualified.',
      );
    });
  }

  /**
   * Puts the lead into the sales pipeline as a deal.
   *
   * A deal needs an account to bill and ship against, so a Customer must
   * already be linked to the lead before this proceeds — checked here,
   * up front, rather than letting the user discover it only when the save
   * fails. The backend refuses a second conversion, so this cannot fork
   * one lead into two deals.
   */
  protected convertToOpportunity(): void {
    const lead = this.lead();
    if (!lead) return;

    if (!lead.customerId) {
      customerRequiredDialog(this.dialog, { leadName: lead.leadName }).subscribe((createCustomer) => {
        if (!createCustomer) return;
        this.createCustomerAndReturnToLead(lead);
      });
      return;
    }

    confirmDialog(this.dialog, {
      title: 'Create opportunity',
      message: `Put ${lead.leadName} into the sales pipeline? Its expected value, closing date and owner carry across.`,
      confirmLabel: 'Create opportunity',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.actionBusy.set(true);
      this.opportunityService.convertLead(lead.id, {}).subscribe({
        next: (res) => {
          this.actionBusy.set(false);
          if (res.success) {
            this.toast.success(`Opportunity ${res.data.opportunityNumber} created.`);
            void this.router.navigate(['/crm/opportunities', res.data.id]);
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.actionBusy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  /**
   * Reached only from the Convert-to-Opportunity customer-required prompt:
   * creates the customer and reloads this lead in place (rather than
   * navigating to the new customer, as the standalone "Create Customer"
   * menu action does) so the user lands back on the lead with the customer
   * now linked, ready to click Convert to Opportunity again.
   */
  private createCustomerAndReturnToLead(lead: Lead): void {
    this.actionBusy.set(true);
    this.customerService.convertLead(lead.id, { createContact: true }).subscribe({
      next: (res) => {
        this.actionBusy.set(false);
        if (res.success) {
          this.toast.success(`Customer ${res.data.customer.customerCode} created and linked. You can now convert this lead to an opportunity.`);
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.actionBusy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected convertToCustomer(): void {
    const lead = this.lead();
    if (!lead) return;

    confirmDialog(this.dialog, {
      title: 'Create customer from lead',
      message: `Create a customer account from ${lead.leadName}? Its contact details and address carry across, and the contact person becomes the primary contact.`,
      confirmLabel: 'Create customer',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.actionBusy.set(true);
      this.customerService.convertLead(lead.id, { createContact: true }).subscribe({
        next: (res) => {
          this.actionBusy.set(false);
          if (res.success) {
            this.toast.success(`Customer ${res.data.customer.customerCode} created.`);
            void this.router.navigate(['/crm/customers', res.data.customer.id]);
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.actionBusy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  protected convert(): void {
    const lead = this.lead();
    if (!lead) return;

    openConvertLeadDialog(this.dialog, { leadName: lead.leadName, expectedValue: lead.expectedValue }).subscribe(
      (result) => {
        if (!result) return;
        this.runAction(this.leadService.convert(this.leadId, result), 'Lead converted.');
      },
    );
  }

  protected markLost(): void {
    promptDialog(this.dialog, {
      title: 'Mark lead as lost',
      label: 'Reason',
      confirmLabel: 'Mark lost',
    }).subscribe((reason) => {
      if (!reason) return;
      this.runAction(this.leadService.markLost(this.leadId, { lostReason: reason }), 'Lead marked lost.');
    });
  }

  protected remove(): void {
    const lead = this.lead();
    if (!lead) return;

    confirmDialog(this.dialog, {
      title: 'Delete lead',
      message: `Delete "${lead.leadName}"? This can be undone by an administrator.`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;

      this.actionBusy.set(true);
      this.leadService.delete(this.leadId).subscribe({
        next: (res) => {
          this.actionBusy.set(false);
          if (res.success) {
            this.toast.success('Lead deleted.');
            void this.router.navigate(['/leads']);
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.actionBusy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  private runAction(request: Observable<ApiResponse<Lead>>, successMessage: string): void {
    this.actionBusy.set(true);
    request.subscribe({
      next: (res) => {
        this.actionBusy.set(false);
        if (res.success) {
          this.lead.set(res.data);
          this.toast.success(successMessage);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.actionBusy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
