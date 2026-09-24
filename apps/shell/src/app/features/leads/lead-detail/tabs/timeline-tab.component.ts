import { DatePipe } from '@angular/common';
import { Component, Input, OnChanges, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

import { extractApiError } from '../../../../core/api/api-error.util';
import { ToastService } from '../../../../core/notifications/toast.service';
import type { TimelineEntry } from '../../models/lead.models';
import { LeadService } from '../../services/lead.service';
import { OpportunityService } from '../../../crm/services/opportunity.service';

const KIND_ICONS: Record<string, string> = {
  // Actual /timeline `kind` values (see apps/web/src/server/services/lead-timeline.service.ts)
  audit: 'history',
  activity: 'event_note',
  note: 'sticky_note_2',
  follow_up: 'schedule',
  // A few extra aliases in case the backend's taxonomy evolves.
  created: 'add_circle',
  updated: 'edit',
  document: 'description',
  'follow-up': 'schedule',
  followup: 'schedule',
  assigned: 'person',
  qualified: 'verified',
  converted: 'emoji_events',
  lost: 'cancel',
};

/** Timeline tab: renders the merged `/timeline` array chronologically, one icon per entry `kind`. */
@Component({
  selector: 'app-timeline-tab',
  imports: [DatePipe, MatIconModule],
  templateUrl: './timeline-tab.component.html',
})
export class TimelineTabComponent implements OnChanges {
  @Input() leadId = '';
  /** Pass exactly one of `leadId` / `opportunityId` — this tab serves both. */
  @Input() opportunityId = '';

  private readonly leadService = inject(LeadService);
  private readonly opportunityService = inject(OpportunityService);
  private readonly toast = inject(ToastService);

  protected readonly loading = signal(false);
  protected readonly entries = signal<TimelineEntry[]>([]);

  ngOnChanges(): void {
    if (this.leadId || this.opportunityId) {
      this.load();
    }
  }

  protected iconFor(kind: string): string {
    return KIND_ICONS[kind.toLowerCase()] ?? 'circle';
  }

  private load(): void {
    this.loading.set(true);
    const timeline$ = this.leadId ? this.leadService.timeline(this.leadId) : this.opportunityService.timeline(this.opportunityId);
    timeline$.subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) {
          const sorted = [...res.data].sort(
            (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
          );
          this.entries.set(sorted);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
