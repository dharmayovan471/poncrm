import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { AUDIENCE_TYPES, createCampaignSchema } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { CrmMasterRow } from '../../crm/models/crm-master.models';
import { CrmMasterService } from '../../crm/services/crm-master.service';
import { CampaignService } from '../services/campaign.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-campaign-form',
  imports: [ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './campaign-form.component.html',
})
export class CampaignFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly campaignService = inject(CampaignService);
  private readonly masterService = inject(CrmMasterService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly campaignId = this.route.snapshot.paramMap.get('id');
  protected readonly isEdit = this.campaignId !== null && this.campaignId !== 'new';

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly audienceTypes = AUDIENCE_TYPES;
  protected readonly types = signal<CrmMasterRow[]>([]);
  protected readonly channels = signal<CrmMasterRow[]>([]);
  protected readonly sources = signal<CrmMasterRow[]>([]);
  protected readonly territories = signal<CrmMasterRow[]>([]);
  protected readonly teams = signal<CrmMasterRow[]>([]);

  private readonly formVersion = signal(0);

  protected readonly form: FormGroup = this.fb.group({
    campaignName: ['', [Validators.required, Validators.maxLength(255)]],
    campaignTypeId: [''],
    channelId: [''],
    objective: [''],
    startDate: [''],
    endDate: [''],
    audienceType: ['LEADS'],
    salesTeamId: [''],
    territoryId: [''],
    leadSourceId: [''],
    plannedBudget: [0],
    expectedRevenue: [0],
    expectedLeads: [0],
    description: [''],
  });

  /**
   * A planning preview, not a promise — it divides the budget the user is
   * typing by the leads they hope for. The real cost per lead comes from
   * posted spend and leads that actually arrived.
   */
  protected readonly targetCostPerLead = computed(() => {
    this.formVersion();
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const leads = Number(raw['expectedLeads']) || 0;
    if (leads === 0) return null;
    return ((Number(raw['plannedBudget']) || 0) / leads).toFixed(2);
  });

  /** Expected return against planned spend, again as a planning figure only. */
  protected readonly targetRoi = computed(() => {
    this.formVersion();
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const budget = Number(raw['plannedBudget']) || 0;
    if (budget === 0) return null;
    return (((Number(raw['expectedRevenue']) || 0) - budget) / budget * 100).toFixed(1);
  });

  constructor() {
    this.loadReferenceData();
  }

  protected fieldError = fieldError;

  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  protected onFieldChanged(): void {
    this.formVersion.update((v) => v + 1);
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  /**
   * Every lookup here is optional — a campaign needs only a name — so none of
   * them is fatal. The form opens whether or not they arrive.
   */
  private loadReferenceData(): void {
    const active = { pageSize: 100, isActive: true, sortBy: 'sortOrder' as const, sortDir: 'asc' as const };
    const into = (target: { set: (rows: CrmMasterRow[]) => void }) => ({
      next: (res: { success: boolean; data?: { items: CrmMasterRow[] } }) => {
        if (res.success && res.data) target.set(res.data.items);
      },
      error: () => undefined,
    });

    this.masterService.list('campaign-types', active).subscribe(into(this.types));
    this.masterService.list('marketing-channels', active).subscribe(into(this.channels));
    this.masterService.list('lead-sources', active).subscribe(into(this.sources));
    this.masterService.list('territories', active).subscribe(into(this.territories));
    this.masterService.list('sales-teams', active).subscribe(into(this.teams));

    if (this.isEdit) this.loadCampaign();
    else this.state.set('ready');
  }

  private loadCampaign(): void {
    this.campaignService.get(this.campaignId!).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const d = res.data;
        this.form.patchValue({
          campaignName: d.campaignName,
          campaignTypeId: d.campaignTypeId ?? '',
          channelId: d.channelId ?? '',
          objective: d.objective ?? '',
          startDate: d.startDate ?? '',
          endDate: d.endDate ?? '',
          audienceType: d.audienceType,
          salesTeamId: d.salesTeamId ?? '',
          territoryId: d.territoryId ?? '',
          leadSourceId: d.leadSourceId ?? '',
          plannedBudget: Number(d.plannedBudget),
          expectedRevenue: Number(d.expectedRevenue),
          expectedLeads: d.expectedLeads,
          description: d.description ?? '',
        });
        this.onFieldChanged();
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected cancel(): void {
    void this.router.navigate(this.isEdit ? ['/marketing/campaigns', this.campaignId] : ['/marketing/campaigns']);
  }

  protected submit(): void {
    const raw = this.form.getRawValue() as Record<string, unknown>;

    const payload: Record<string, unknown> = {
      campaignName: raw['campaignName'],
      audienceType: raw['audienceType'],
      plannedBudget: Number(raw['plannedBudget']) || 0,
      expectedRevenue: Number(raw['expectedRevenue']) || 0,
      expectedLeads: Number(raw['expectedLeads']) || 0,
    };
    // Empty selects post nothing rather than an empty string, which the uuid
    // schema would reject as malformed rather than read as "not set".
    for (const key of [
      'campaignTypeId', 'channelId', 'objective', 'startDate', 'endDate',
      'salesTeamId', 'territoryId', 'leadSourceId', 'description',
    ]) {
      if (raw[key]) payload[key] = raw[key];
    }

    const validation = zodValidate(createCampaignSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(Object.values(validation.fieldErrors)[0]?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    const request = this.isEdit
      ? this.campaignService.update(this.campaignId!, validation.data)
      : this.campaignService.create(validation.data);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(this.isEdit ? 'Campaign updated.' : `${res.data.campaignNumber} created.`);
          void this.router.navigate(['/marketing/campaigns', res.data.id]);
        } else {
          applyZodErrors(this.form, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        const apiError = extractApiError(err);
        applyZodErrors(this.form, apiError.fieldErrors);
        this.toast.error(apiError.message);
      },
    });
  }
}
