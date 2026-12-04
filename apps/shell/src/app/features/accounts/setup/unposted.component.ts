import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { ACC_SOURCE_TYPE_LABELS, PERMISSIONS, type AccSourceType } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { HasPermissionDirective } from '../../../core/auth/has-permission.directive';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { PostingIssue } from '../models/accounts.models';
import { AccountsService } from '../services/accounts.service';

/** Documents that saved fine in Purchase/Sales but could not be posted to the books, with the reason and a Re-post button. */
@Component({
  selector: 'app-unposted',
  imports: [DatePipe, MatIconModule, BreadcrumbComponent, HasPermissionDirective],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: 'Unposted Documents' }]" />
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-page-title">Unposted Documents</h1>
          <p class="text-sm text-gray-500 dark:text-gray-400">These saved normally in Purchase or Sales but are not in the books yet. Fix the reason, then Re-post.</p>
        </div>
        <button *appHasPermission="perms.ACCOUNTS_MASTER_MANAGE" type="button" class="btn-secondary" [disabled]="busy()" (click)="postPending()"><mat-icon>sync</mat-icon> Post pending documents</button>
      </div>
      <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
        <table class="w-full text-sm">
          <thead class="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">
            <tr><th class="px-4 py-2 font-medium">Document</th><th class="px-4 py-2 font-medium">Date</th><th class="px-4 py-2 font-medium">Reason</th><th class="px-4 py-2 font-medium">Tries</th><th class="px-4 py-2"></th></tr>
          </thead>
          <tbody>
            @for (i of issues(); track i.id) {
              <tr class="border-t border-gray-100 dark:border-gray-800">
                <td class="px-4 py-2"><span class="font-medium">{{ i.sourceNumber || '—' }}</span><span class="block text-xs text-gray-500">{{ label(i.sourceType) }}</span></td>
                <td class="px-4 py-2 whitespace-nowrap">{{ i.sourceDate ? (i.sourceDate | date: 'dd MMM yyyy') : '—' }}</td>
                <td class="px-4 py-2 text-red-700 dark:text-red-400">{{ i.message }}</td>
                <td class="px-4 py-2 tabular-nums">{{ i.attempts }}</td>
                <td class="px-4 py-2 text-right">
                  <button *appHasPermission="perms.ACCOUNTS_MASTER_MANAGE" type="button" class="btn-secondary btn-sm" [disabled]="busy()" (click)="retry(i)">Re-post</button>
                </td>
              </tr>
            } @empty {
              <tr><td colspan="5" class="px-4 py-10 text-center text-gray-500"><mat-icon class="align-middle text-green-600">check_circle</mat-icon> Everything is posted.</td></tr>
            }
          </tbody>
        </table>
      </div>
    </div>
  `,
})
export class UnpostedComponent {
  private readonly accounts = inject(AccountsService);
  private readonly toast = inject(ToastService);
  protected readonly perms = PERMISSIONS;
  protected readonly issues = signal<PostingIssue[]>([]);
  protected readonly busy = signal(false);

  constructor() {
    this.load();
  }

  protected label(type: string): string {
    return ACC_SOURCE_TYPE_LABELS[type as AccSourceType] ?? type;
  }

  private load(): void {
    this.accounts.postingIssues().subscribe((res) => (res.success ? this.issues.set(res.data) : this.toast.error(res.error.message)));
  }

  protected retry(i: PostingIssue): void {
    this.busy.set(true);
    this.accounts.retryIssue(i.id).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (!res.success) return this.toast.error(res.error.message);
        if (res.data?.resolvedAt) this.toast.success(`${i.sourceNumber ?? 'Document'} posted.`);
        else this.toast.error(res.data?.message ?? 'Still could not post.');
        this.load();
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected postPending(): void {
    this.busy.set(true);
    this.accounts.postPending().subscribe({
      next: (res) => {
        this.busy.set(false);
        if (!res.success) return this.toast.error(res.error.message);
        this.toast.success(`Checked ${res.data.checked} document(s).`);
        this.load();
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
