import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { PaymentTerm } from '../models/currency.models';
import { PaymentTermService } from '../services/currency.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-payment-terms',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './payment-terms.component.html',
})
export class PaymentTermsComponent {
  private readonly termService = inject(PaymentTermService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly terms = signal<PaymentTerm[]>([]);

  protected readonly adding = signal(false);
  protected readonly editingId = signal<string | null>(null);
  protected readonly formCode = signal('');
  protected readonly formName = signal('');
  protected readonly formDays = signal(30);
  protected readonly formDescription = signal('');

  constructor() {
    this.load();
  }

  private load(): void {
    this.state.set('loading');
    this.termService.list({ pageSize: 100, sortBy: 'days', sortDir: 'asc' }).subscribe({
      next: (res) => {
        if (res.success) {
          this.terms.set(res.data.items);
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

  /** A worked example beats explaining what "credit days" means. */
  protected dueExample(days: number): string {
    const invoice = new Date();
    const due = new Date(invoice);
    due.setDate(due.getDate() + days);
    const fmt = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    return days === 0 ? 'due on receipt' : `invoiced ${fmt(invoice)} → due ${fmt(due)}`;
  }

  protected startAdd(): void {
    this.adding.set(true);
    this.editingId.set(null);
    this.formCode.set('');
    this.formName.set('');
    this.formDays.set(30);
    this.formDescription.set('');
  }

  protected startEdit(term: PaymentTerm): void {
    this.adding.set(true);
    this.editingId.set(term.id);
    this.formCode.set(term.code);
    this.formName.set(term.name);
    this.formDays.set(term.days);
    this.formDescription.set(term.description ?? '');
  }

  protected save(): void {
    const code = this.formCode().trim();
    const name = this.formName().trim();
    const days = Number(this.formDays());
    if (!code || !name) {
      this.toast.error('A payment term needs both a code and a name.');
      return;
    }
    if (!Number.isFinite(days) || days < 0) {
      this.toast.error('Credit days must be zero or more.');
      return;
    }

    const payload = { code, name, days, description: this.formDescription().trim() || undefined };
    const id = this.editingId();

    this.busy.set(true);
    const request = id ? this.termService.update(id, payload) : this.termService.create({ ...payload, isActive: true });

    request.subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.toast.success(id ? 'Payment term updated.' : `${res.data.code} added.`);
          this.adding.set(false);
          this.editingId.set(null);
          this.load();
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

  protected toggleActive(term: PaymentTerm): void {
    this.termService.update(term.id, { isActive: !term.isActive }).subscribe({
      next: (res) => {
        if (res.success) this.load();
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected remove(term: PaymentTerm): void {
    confirmDialog(this.dialog, {
      title: 'Delete payment term',
      message: `Delete ${term.code} — ${term.name}?`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.termService.delete(term.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Payment term deleted.');
            this.load();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }
}
