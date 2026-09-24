import { Component, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';

import { extractApiError } from '../../../core/api/api-error.util';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { StatutoryFormApplicability } from '../models/payroll.models';
import { PayrollService } from '../services/payroll.service';

type LoadState = 'loading' | 'ready' | 'error';

/**
 * `/hrms/reports/statutory` — the statutory reports the spec's §11 asks for,
 * but scoped to only what this tenant has actually configured as applicable
 * (Payroll Setup → Applicable Forms). A tenant that has configured nothing
 * sees an empty state pointing at that screen, rather than a fixed list of
 * every form that might exist in every Indian state — the whole point of the
 * "do not assume every form applies to every establishment" requirement.
 */
@Component({
  selector: 'app-statutory-reports',
  imports: [MatIconModule, RouterLink, BreadcrumbComponent],
  templateUrl: './statutory-reports.component.html',
})
export class StatutoryReportsComponent {
  private readonly service = inject(PayrollService);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly forms = signal<StatutoryFormApplicability[]>([]);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.service.applicableStatutoryForms().subscribe({
      next: (res) => {
        if (res.success) {
          this.forms.set(res.data.items);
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

  /** Grouped by establishment type, so a tenant with more than one kind of registered establishment sees them separated. */
  protected groupedByEstablishment(): Array<{ establishmentType: string; forms: StatutoryFormApplicability[] }> {
    const groups = new Map<string, StatutoryFormApplicability[]>();
    for (const form of this.forms()) {
      const list = groups.get(form.establishmentType) ?? [];
      list.push(form);
      groups.set(form.establishmentType, list);
    }
    return [...groups.entries()].map(([establishmentType, forms]) => ({ establishmentType, forms }));
  }
}
