import { Component, computed, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { ReportDefinition, TenantModule } from '@pon/shared';
import { map } from 'rxjs/operators';

import { extractApiError } from '../../../core/api/api-error.util';
import { ModuleService } from '../../../core/auth/module.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { ReportService } from '../services/report.service';

type LoadState = 'loading' | 'ready' | 'error';

/** The reports menu, built from the server's catalogue so it can never list a report that doesn't exist. */
@Component({
  selector: 'app-report-index',
  imports: [RouterLink, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './report-index.component.html',
})
export class ReportIndexComponent {
  private readonly reportService = inject(ReportService);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly reports = signal<ReportDefinition[]>([]);
  protected readonly search = signal('');
  private readonly modules = inject(ModuleService);

  /** Report group → the tenant module it belongs to; reports of modules the tenant lacks are hidden. */
  private readonly GROUP_MODULE: Record<string, TenantModule[]> = {
    CRM: ['CRM'],
    MARKETING: ['MARKETING'],
    COMMERCIAL: ['SALES', 'CRM'],
    SALES: ['SALES'],
    PURCHASE: ['PURCHASE'],
    INVENTORY: ['INVENTORY'],
    HRMS: ['HRMS'],
    PAYROLL: ['PAYROLL', 'HRMS'],
  };

  /** `?group=SALES` (or `HRMS,PAYROLL`) opens the page on one module's reports, from that module's menu. */
  protected readonly onlyGroups = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(map((q) => (q.get('group') ?? '').split(',').map((g) => g.trim().toUpperCase()).filter(Boolean))),
    { initialValue: [] as string[] },
  );

  protected readonly pageTitle = computed(() => {
    const g = this.onlyGroups();
    if (g.length === 0) return 'Reports';
    return g.map((x) => this.GROUP_META[x]?.title ?? x).join(' & ');
  });

  private readonly available = computed(() => {
    const only = this.onlyGroups();
    return this.reports().filter((r) => {
      const mods = this.GROUP_MODULE[r.group];
      if (mods && !this.modules.has(mods)) return false;
      return only.length === 0 || only.includes(r.group);
    });
  });

  private readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    if (!term) return this.available();
    return this.available().filter(
      (r) => r.name.toLowerCase().includes(term) || r.description.toLowerCase().includes(term),
    );
  });

  /**
   * Sections are derived from the groups present in the data, not hardcoded —
   * adding a report group should not require touching this template.
   */
  private readonly GROUP_META: Record<string, { title: string; icon: string }> = {
    CRM: { title: 'CRM & Pipeline Reports', icon: 'contacts' },
    MARKETING: { title: 'Marketing Reports', icon: 'campaign' },
    SALES: { title: 'Sales Reports', icon: 'point_of_sale' },
    PURCHASE: { title: 'Purchase Reports', icon: 'shopping_cart' },
    INVENTORY: { title: 'Stock & Inventory Reports', icon: 'warehouse' },
    HRMS: { title: 'HRMS Reports', icon: 'badge' },
    PAYROLL: { title: 'Payroll Reports', icon: 'payments' },
  };

  protected readonly sections = computed(() => {
    const byGroup = new Map<string, ReportDefinition[]>();
    for (const report of this.filtered()) {
      const list = byGroup.get(report.group) ?? [];
      list.push(report);
      byGroup.set(report.group, list);
    }
    // Known groups first in a deliberate order; anything unrecognised still
    // renders rather than silently disappearing.
    const order = Object.keys(this.GROUP_META);
    return [...byGroup.entries()]
      .sort((a, b) => {
        const ai = order.indexOf(a[0]);
        const bi = order.indexOf(b[0]);
        return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      })
      .map(([group, reports]) => ({
        group,
        title: this.GROUP_META[group]?.title ?? group,
        icon: this.GROUP_META[group]?.icon ?? 'summarize',
        reports,
      }));
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.reportService.catalogue().subscribe({
      next: (res) => {
        if (res.success) {
          this.reports.set(res.data);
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
