import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { HasPermissionDirective } from '../../../core/auth/has-permission.directive';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { promptDialog } from '../../../shared/components/prompt-dialog/prompt-dialog.component';
import type { AccGroup } from '../models/accounts.models';
import { AccountsService } from '../services/accounts.service';

/** The group tree. Standard groups are fixed; sub-groups can be added under any of them. */
@Component({
  selector: 'app-acc-group-list',
  imports: [FormsModule, MatIconModule, BreadcrumbComponent, HasPermissionDirective],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Accounts', route: '/accounts' }, { label: 'Ledgers', route: '/accounts/ledgers' }, { label: 'Groups' }]" />
      <div>
        <h1 class="text-page-title">Account Groups</h1>
        <p class="text-sm text-gray-500 dark:text-gray-400">A sub-group takes its parent's nature and where it appears in Profit &amp; Loss or the Balance Sheet.</p>
      </div>
      <div class="theme-card overflow-hidden bg-white dark:bg-gray-900">
        <table class="w-full text-sm">
          <thead class="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-800 dark:text-gray-400">
            <tr><th class="px-4 py-2 font-medium">Group</th><th class="px-4 py-2 font-medium">Nature</th><th class="px-4 py-2 font-medium">Shows in</th><th class="px-4 py-2 text-right font-medium">Ledgers</th><th class="px-4 py-2"></th></tr>
          </thead>
          <tbody>
            @for (row of tree(); track row.group.id) {
              <tr class="group border-t border-gray-100 dark:border-gray-800">
                <td class="px-4 py-2" [style.padding-left.px]="16 + row.depth * 22">
                  <span [class.font-semibold]="row.depth === 0">{{ row.group.name }}</span>
                </td>
                <td class="px-4 py-2 text-xs">{{ row.group.nature }}</td>
                <td class="px-4 py-2 text-xs">{{ placement(row.group) }}</td>
                <td class="px-4 py-2 text-right tabular-nums">{{ row.group.ledgerCount }}</td>
                <td class="px-4 py-2 text-right whitespace-nowrap">
                  <span *appHasPermission="perms.ACCOUNTS_MASTER_MANAGE" class="flex items-center justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                    <button type="button" class="text-xs font-medium text-accent hover:underline" (click)="addUnder(row.group)">+ Sub-group</button>
                    @if (!row.group.isSystem) {
                      <button type="button" class="text-gray-400 hover:text-[var(--app-accent)]" [attr.aria-label]="'Rename ' + row.group.name" (click)="rename(row.group)"><mat-icon class="text-[16px]">edit</mat-icon></button>
                      <button type="button" class="text-gray-400 hover:text-red-600" [attr.aria-label]="'Delete ' + row.group.name" (click)="remove(row.group)"><mat-icon class="text-[16px]">delete_outline</mat-icon></button>
                    }
                  </span>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </div>
  `,
})
export class GroupListComponent {
  private readonly accounts = inject(AccountsService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  protected readonly perms = PERMISSIONS;
  private readonly groups = signal<AccGroup[]>([]);

  protected readonly tree = computed(() => {
    const all = this.groups();
    const out: Array<{ group: AccGroup; depth: number }> = [];
    const walk = (parentId: string | null, depth: number) => {
      for (const g of all.filter((x) => x.parentId === parentId)) {
        out.push({ group: g, depth });
        walk(g.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  });

  constructor() {
    this.load();
  }

  private load(): void {
    this.accounts.groups().subscribe((res) => (res.success ? this.groups.set(res.data) : this.toast.error(res.error.message)));
  }

  protected placement(g: AccGroup): string {
    if (g.nature === 'INCOME' || g.nature === 'EXPENSE') return g.isDirect ? 'Trading (gross profit)' : 'Profit & Loss';
    return 'Balance Sheet';
  }

  private done = (message: string) => ({
    next: (res: { success: boolean; error?: { message: string } }) => {
      if (!res.success) return this.toast.error(res.error?.message ?? 'Failed');
      this.toast.success(message);
      this.load();
    },
    error: (err: unknown) => this.toast.error(extractApiError(err).message),
  });

  protected addUnder(parent: AccGroup): void {
    promptDialog(this.dialog, { title: `New sub-group under ${parent.name}`, label: 'Name', confirmLabel: 'Add', required: true, maxLength: 150 }).subscribe((name) => {
      if (name) this.accounts.createGroup({ name, parentId: parent.id }).subscribe(this.done('Group added.'));
    });
  }

  protected rename(g: AccGroup): void {
    promptDialog(this.dialog, { title: `Rename ${g.name}`, label: 'New name', confirmLabel: 'Rename', required: true, maxLength: 150 }).subscribe((name) => {
      if (name) this.accounts.renameGroup(g.id, name).subscribe(this.done('Group renamed.'));
    });
  }

  protected remove(g: AccGroup): void {
    confirmDialog(this.dialog, { title: 'Delete group', message: `Delete "${g.name}"?`, confirmLabel: 'Delete', danger: true }).subscribe((ok) => {
      if (ok) this.accounts.deleteGroup(g.id).subscribe(this.done('Group deleted.'));
    });
  }
}
