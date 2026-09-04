import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { CONSENT_CHANNELS, type ConsentChannel } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { ConsentRecord } from '../models/segment.models';
import { ConsentService } from '../services/segment.service';

@Component({
  selector: 'app-opt-out-register',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './opt-out-register.component.html',
})
export class OptOutRegisterComponent {
  private readonly consentService = inject(ConsentService);
  private readonly toast = inject(ToastService);

  protected readonly channels = CONSENT_CHANNELS;
  protected readonly channel = signal<ConsentChannel | ''>('');
  protected readonly loading = signal(false);
  protected readonly rows = signal<ConsentRecord[]>([]);

  constructor() {
    this.load();
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  protected day(value: string | null | undefined): string {
    return value ? value.slice(0, 10) : '—';
  }

  protected who(row: ConsentRecord): string {
    return row.leadName ?? row.contactName ?? 'Unknown';
  }

  /** How many opt-outs stand against each channel, for the summary strip. */
  protected countFor(channel: ConsentChannel): number {
    return this.rows().filter((r) => r.channel === channel).length;
  }

  protected load(): void {
    this.loading.set(true);
    this.consentService.optOuts(this.channel() || undefined).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.rows.set(res.data);
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
