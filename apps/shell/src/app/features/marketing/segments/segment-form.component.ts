import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { CONSENT_CHANNELS, SEGMENT_SUBJECTS, type ConsentChannel, type CrmMasterType, type SegmentSubject } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { CrmMasterRow } from '../../crm/models/crm-master.models';
import { CrmMasterService } from '../../crm/services/crm-master.service';
import type { SegmentPreview } from '../models/segment.models';
import { SegmentService } from '../services/segment.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

/** One multi-select filter, described once and rendered generically. */
interface FilterDef {
  key: string;
  label: string;
  master: CrmMasterType;
  subject: SegmentSubject;
}

@Component({
  selector: 'app-segment-form',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './segment-form.component.html',
})
export class SegmentFormComponent {
  private readonly segmentService = inject(SegmentService);
  private readonly masterService = inject(CrmMasterService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly segmentId = this.route.snapshot.paramMap.get('id');
  protected readonly isEdit = this.segmentId !== null && this.segmentId !== 'new';

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly previewing = signal(false);

  protected readonly subjects = SEGMENT_SUBJECTS;
  protected readonly channels = CONSENT_CHANNELS;

  protected readonly code = signal('');
  protected readonly name = signal('');
  protected readonly description = signal('');
  protected readonly subjectType = signal<SegmentSubject>('LEADS');
  protected readonly isActive = signal(true);

  /** Selected ids per filter key, plus the two reachability flags. */
  protected readonly selections = signal<Record<string, string[]>>({});
  protected readonly hasEmail = signal(false);
  protected readonly hasMobile = signal(false);
  protected readonly isPrimary = signal(false);

  protected readonly previewChannel = signal<ConsentChannel | ''>('');
  protected readonly preview = signal<SegmentPreview | null>(null);

  /** Master rows keyed by master type, loaded once. */
  protected readonly masters = signal<Record<string, CrmMasterRow[]>>({});

  protected readonly FILTERS: FilterDef[] = [
    { key: 'leadStatusIds', label: 'Lead status', master: 'lead-statuses', subject: 'LEADS' },
    { key: 'leadStageIds', label: 'Lead stage', master: 'lead-stages', subject: 'LEADS' },
    { key: 'leadSourceIds', label: 'Lead source', master: 'lead-sources', subject: 'LEADS' },
    { key: 'leadTemperatureIds', label: 'Temperature', master: 'lead-temperatures', subject: 'LEADS' },
    { key: 'industryIds', label: 'Industry', master: 'industries', subject: 'LEADS' },
    { key: 'territoryIds', label: 'Territory', master: 'territories', subject: 'LEADS' },
    { key: 'salesTeamIds', label: 'Sales team', master: 'sales-teams', subject: 'LEADS' },
    { key: 'customerTypeIds', label: 'Customer type', master: 'customer-types', subject: 'CONTACTS' },
    { key: 'industryIds', label: 'Industry', master: 'industries', subject: 'CONTACTS' },
    { key: 'territoryIds', label: 'Territory', master: 'territories', subject: 'CONTACTS' },
  ];

  constructor() {
    this.loadMasters();
    if (this.isEdit) this.loadSegment();
    else this.state.set('ready');
  }

  /** Filters that apply to the chosen subject — the two sets do not mix. */
  protected activeFilters(): FilterDef[] {
    return this.FILTERS.filter((f) => f.subject === this.subjectType());
  }

  protected optionsFor(def: FilterDef): CrmMasterRow[] {
    return this.masters()[def.master] ?? [];
  }

  protected isSelected(key: string, id: string): boolean {
    return (this.selections()[key] ?? []).includes(id);
  }

  protected toggle(key: string, id: string): void {
    this.selections.update((current) => {
      const list = current[key] ?? [];
      const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
      return { ...current, [key]: next };
    });
    this.preview.set(null);
  }

  /**
   * Changing the subject clears every selection. Lead filters mean nothing on a
   * contact segment, and the server rejects them outright — carrying them over
   * would only produce a save that fails.
   */
  protected onSubjectChange(value: SegmentSubject): void {
    this.subjectType.set(value);
    this.selections.set({});
    this.isPrimary.set(false);
    this.preview.set(null);
  }

  protected criteria(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const def of this.activeFilters()) {
      const ids = this.selections()[def.key];
      if (ids?.length) out[def.key] = ids;
    }
    if (this.hasEmail()) out['hasEmail'] = true;
    if (this.hasMobile()) out['hasMobile'] = true;
    if (this.subjectType() === 'CONTACTS' && this.isPrimary()) out['isPrimary'] = true;
    return out;
  }

  protected filterCount(): number {
    return Object.keys(this.criteria()).length;
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  private loadMasters(): void {
    const active = { pageSize: 100, isActive: true, sortBy: 'sortOrder' as const, sortDir: 'asc' as const };
    const types = [...new Set(this.FILTERS.map((f) => f.master))];
    for (const type of types) {
      this.masterService.list(type, active).subscribe({
        next: (res) => {
          if (res.success) this.masters.update((m) => ({ ...m, [type]: res.data.items }));
        },
        error: () => undefined,
      });
    }
  }

  private loadSegment(): void {
    this.segmentService.get(this.segmentId!).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const d = res.data;
        this.code.set(d.code);
        this.name.set(d.name);
        this.description.set(d.description ?? '');
        this.subjectType.set(d.subjectType);
        this.isActive.set(d.isActive);

        const criteria = (d.criteria ?? {}) as Record<string, unknown>;
        const selections: Record<string, string[]> = {};
        for (const [key, value] of Object.entries(criteria)) {
          if (Array.isArray(value)) selections[key] = value as string[];
        }
        this.selections.set(selections);
        this.hasEmail.set(criteria['hasEmail'] === true);
        this.hasMobile.set(criteria['hasMobile'] === true);
        this.isPrimary.set(criteria['isPrimary'] === true);

        this.state.set('ready');
        this.runPreview();
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  /** Preview needs a saved segment, because the server owns the criteria. */
  protected runPreview(): void {
    if (!this.isEdit) {
      this.toast.error('Save the segment first, then preview who it reaches.');
      return;
    }
    this.previewing.set(true);
    this.segmentService.preview(this.segmentId!, this.previewChannel() || undefined, 10).subscribe({
      next: (res) => {
        this.previewing.set(false);
        if (res.success) this.preview.set(res.data);
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => {
        this.previewing.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected cancel(): void {
    void this.router.navigate(['/marketing/segments']);
  }

  protected save(): void {
    const criteria = this.criteria();
    if (Object.keys(criteria).length === 0) {
      this.toast.error('Choose at least one filter — an empty segment would reach everyone.');
      return;
    }
    if (!this.name().trim()) {
      this.toast.error('Give the segment a name.');
      return;
    }

    this.saving.set(true);
    const request = this.isEdit
      ? this.segmentService.update(this.segmentId!, {
          name: this.name(),
          description: this.description() || undefined,
          criteria,
          isActive: this.isActive(),
        })
      : this.segmentService.create({
          code: this.code(),
          name: this.name(),
          description: this.description() || undefined,
          subjectType: this.subjectType(),
          criteria,
          isActive: this.isActive(),
        });

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(this.isEdit ? 'Segment saved.' : `${res.data.code} created.`);
          if (this.isEdit) this.runPreview();
          else void this.router.navigate(['/marketing/segments', res.data.id]);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
