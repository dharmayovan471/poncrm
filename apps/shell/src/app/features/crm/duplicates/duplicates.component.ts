import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ApiService } from '../../../core/api/api.service';
import { PermissionService } from '../../../core/auth/permission.service';
import { BrandLoaderComponent } from '../../../shared/components/brand-loader/brand-loader.component';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';

interface DuplicateRecord {
  id: string;
  name: string;
  reference: string;
  detail: string | null;
  createdAt: string;
}

interface DuplicateGroup {
  rule: string;
  ruleLabel: string;
  value: string;
  confidence: 'HIGH' | 'MEDIUM';
  records: DuplicateRecord[];
}

interface DuplicateReport {
  entityType: 'LEAD' | 'CUSTOMER';
  groups: DuplicateGroup[];
  affectedRecords: number;
  truncated: boolean;
}

/**
 * Duplicate check: records that look like the same person or company entered
 * twice.
 *
 * Read-only on purpose. Merging would have to reassign follow-ups,
 * opportunities, notes and attachments, and getting that wrong quietly destroys
 * history — so this screen shows the evidence and links to both records, and a
 * person decides. It also states plainly what the matching does *not* catch,
 * rather than implying the list is exhaustive.
 */
@Component({
  selector: 'app-duplicates',
  imports: [DatePipe, MatButtonModule, MatIconModule, MatTooltipModule, RouterLink, BreadcrumbComponent, BrandLoaderComponent],
  template: `
    <app-breadcrumb [items]="[{ label: 'CRM' }, { label: 'Duplicate Check' }]" />

    <div class="page-enter space-y-5">
      <header class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 class="flex items-center gap-2 text-xl font-semibold">
            <mat-icon class="text-[color:var(--app-accent)]">content_copy</mat-icon>
            Duplicate Check
          </h1>
          <p class="text-sm text-[color:var(--color-on-surface-variant)]">
            Records sharing an email, phone, GST, PAN or name. Nothing is merged automatically — open both and decide.
          </p>
        </div>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="btn-sm"
            [class]="entityType() === 'LEAD' ? 'btn-primary' : 'btn-tertiary'"
            (click)="switchTo('LEAD')"
          >
            Leads
          </button>
          @if (canViewCustomers()) {
            <button
              type="button"
              class="btn-sm"
              [class]="entityType() === 'CUSTOMER' ? 'btn-primary' : 'btn-tertiary'"
              (click)="switchTo('CUSTOMER')"
            >
              Customers
            </button>
          }
          <button type="button" class="btn-secondary btn-sm" (click)="load()" [disabled]="loading()">
            <mat-icon>refresh</mat-icon> Rescan
          </button>
        </div>
      </header>

      @if (loading()) {
        <div class="flex justify-center py-16"><app-brand-loader /></div>
      } @else if (error()) {
        <div class="theme-card p-6 text-center">
          <mat-icon class="text-amber-600">warning</mat-icon>
          <p class="mt-2 text-sm">{{ error() }}</p>
          <button type="button" class="btn-secondary btn-sm mt-3" (click)="load()">Try again</button>
        </div>
      } @else if (report(); as r) {
        @if (r.groups.length === 0) {
          <div class="theme-card p-10 text-center">
            <mat-icon class="text-emerald-600">verified</mat-icon>
            <p class="mt-2 text-sm font-medium">No duplicates found</p>
            <p class="text-xs text-[color:var(--color-on-surface-variant)]">
              Nothing shares an email, phone{{ entityType() === 'CUSTOMER' ? ', GST, PAN' : '' }} or name.
            </p>
          </div>
        } @else {
          <div class="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <strong>{{ r.groups.length }} possible duplicate {{ r.groups.length === 1 ? 'group' : 'groups' }}</strong>
            covering {{ r.affectedRecords }} records.
            @if (r.truncated) {
              <span>Only the strongest are listed.</span>
            }
          </div>

          @for (g of r.groups; track g.rule + g.value) {
            <section class="theme-card p-4">
              <header class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2">
                  <span
                    class="rounded-full px-2 py-0.5 text-[11px] font-medium"
                    [class]="g.confidence === 'HIGH' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'"
                    [matTooltip]="
                      g.confidence === 'HIGH'
                        ? 'These share a unique identifier, so they are almost certainly the same record.'
                        : 'These share a name, which legitimately repeats — check before merging.'
                    "
                  >
                    {{ g.confidence === 'HIGH' ? 'Almost certain' : 'Worth checking' }}
                  </span>
                  <span class="text-sm font-medium">{{ g.ruleLabel }}</span>
                  <code class="rounded bg-[color:var(--color-surface-variant)] px-1.5 py-0.5 text-xs">{{ g.value }}</code>
                </div>
                <span class="text-xs text-[color:var(--color-on-surface-variant)]">{{ g.records.length }} records</span>
              </header>

              <ul class="mt-3 divide-y divide-[color:var(--app-card-border)]">
                @for (rec of g.records; track rec.id) {
                  <li class="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div class="min-w-0">
                      <a [routerLink]="linkFor(rec.id)" class="text-sm font-medium hover:underline">{{ rec.name }}</a>
                      <div class="text-xs text-[color:var(--color-on-surface-variant)]">
                        {{ rec.reference }}
                        @if (rec.detail) {
                          · {{ rec.detail }}
                        }
                      </div>
                    </div>
                    <span class="text-xs text-[color:var(--color-on-surface-variant)]">
                      created {{ rec.createdAt | date: 'dd MMM yyyy' }}
                    </span>
                  </li>
                }
              </ul>
            </section>
          }

          <!-- Say what this does not catch, so the list is not mistaken for exhaustive. -->
          <p class="text-xs text-[color:var(--color-on-surface-variant)]">
            Matching is exact after normalising case, spacing and punctuation. It will not catch misspellings such as
            "Rajesh Kumar" against "Rajesh Kumr" — that needs the <code>pg_trgm</code> database extension, which is
            available on the server but not installed.
          </p>
        }
      }
    </div>
  `,
})
export class DuplicatesComponent {
  private readonly api = inject(ApiService);
  private readonly permissions = inject(PermissionService);

  protected readonly entityType = signal<'LEAD' | 'CUSTOMER'>('LEAD');
  protected readonly report = signal<DuplicateReport | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly canViewCustomers = computed(() => this.permissions.has(PERMISSIONS.CUSTOMER_VIEW));

  constructor() {
    this.load();
  }

  protected switchTo(entityType: 'LEAD' | 'CUSTOMER'): void {
    if (this.entityType() === entityType) return;
    this.entityType.set(entityType);
    this.load();
  }

  protected linkFor(id: string): string {
    return this.entityType() === 'LEAD' ? `/leads/${id}` : `/crm/customers/${id}`;
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.get<DuplicateReport>('/crm/duplicates', { entityType: this.entityType() }).subscribe({
      next: (res) => {
        if (res.success) this.report.set(res.data);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(extractApiError(err).message);
        this.loading.set(false);
      },
    });
  }
}
