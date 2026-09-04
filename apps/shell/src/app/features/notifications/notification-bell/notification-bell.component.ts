import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatBadgeModule } from '@angular/material/badge';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import { catchError, interval, of, startWith, switchMap } from 'rxjs';
import type { ApiResponse } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import type { AppNotification } from '../notification.model';
import { NotificationsService } from '../notifications.service';

const POLL_INTERVAL_MS = 60_000;

/** Toolbar notification bell: unread-count badge, dropdown of recent notifications, "mark all read", polls every 60s. */
@Component({
  selector: 'app-notification-bell',
  imports: [DatePipe, RouterLink, MatBadgeModule, MatButtonModule, MatIconModule, MatMenuModule, MatProgressSpinnerModule],
  templateUrl: './notification-bell.component.html',
})
export class NotificationBellComponent {
  private readonly notificationsService = inject(NotificationsService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly notifications = signal<AppNotification[]>([]);
  protected readonly loading = signal(true);

  protected readonly unreadCount = computed(() => this.notifications().filter((n) => !n.isRead).length);
  protected readonly recent = computed(() => this.notifications().slice(0, 8));

  constructor() {
    interval(POLL_INTERVAL_MS)
      .pipe(
        startWith(0),
        switchMap(() =>
          this.notificationsService.list().pipe(
            catchError((err: unknown) => {
              this.toast.error(extractApiError(err).message);
              return of(null as ApiResponse<AppNotification[]> | null);
            }),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        this.loading.set(false);
        if (res && res.success) {
          this.notifications.set(res.data);
        }
      });
  }

  protected markRead(notification: AppNotification, event: Event): void {
    event.stopPropagation();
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
