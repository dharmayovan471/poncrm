import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import type { AppNotification } from '../notification.model';
import { NotificationsService } from '../notifications.service';

/** Full notifications list at `/notifications`, with per-row and bulk mark-read. */
@Component({
  selector: 'app-notifications-page',
  imports: [DatePipe, MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './notifications-page.component.html',
})
export class NotificationsPageComponent {
  private readonly notificationsService = inject(NotificationsService);
  private readonly toast = inject(ToastService);

  protected readonly loading = signal(true);
  protected readonly notifications = signal<AppNotification[]>([]);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.notificationsService.list().subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) {
          this.notifications.set(res.data);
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

  protected markRead(notification: AppNotification): void {
    if (!notification.id) return;

    this.notificationsService.markRead(notification.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.notifications.update((list) =>
            list.map((item) => (item === notification ? { ...item, isRead: true } : item)),
          );
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected markAllRead(): void {
    this.notificationsService.markAllRead().subscribe({
      next: (res) => {
        if (res.success) {
          this.notifications.update((list) => list.map((item) => ({ ...item, isRead: true })));
          this.toast.success('All notifications marked read.');
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }
}
