import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse } from '@pon/shared';

import { ApiService } from '../../core/api/api.service';
import type { AppNotification } from './notification.model';

@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private readonly api = inject(ApiService);

  list(): Observable<ApiResponse<AppNotification[]>> {
    return this.api.get<AppNotification[]>('/tenant/notifications');
  }

  markRead(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.patch<{ message: string }>(`/tenant/notifications/${id}/read`);
  }

  markAllRead(): Observable<ApiResponse<{ message: string }>> {
    return this.api.patch<{ message: string }>('/tenant/notifications/read-all');
  }
}
