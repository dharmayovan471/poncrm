import { Component, computed, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { Shift } from '../models/attendance.models';
import { ShiftService } from '../services/attendance.service';
import { ShiftDialogComponent, type ShiftDialogData } from './shift-dialog.component';

type LoadState = 'loading' | 'ready' | 'error';

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * The shift list (spec §25).
 *
 * Shifts have their own screen rather than a row in the generic master wizard,
 * because the thing that matters about a shift — its timings and its weekly-off
 * pattern — is exactly what a generic name/code drawer cannot edit.
 */
@Component({
  selector: 'app-shift-list',
  imports: [BreadcrumbComponent, MatIconModule, MatProgressSpinnerModule, RouterLink],
  templateUrl: './shift-list.component.html',
})
export class ShiftListComponent {
  private readonly service = inject(ShiftService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly permissions = inject(PermissionService);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly shifts = signal<Shift[]>([]);
  protected readonly showInactive = signal(false);

  protected readonly canManage = computed(() => this.permissions.has(PERMISSIONS.SHIFT_MANAGE));
  protected readonly hasDefault = computed(() => this.shifts().some((s) => s.isDefault && s.isActive));

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.service.list(this.showInactive()).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.shifts.set(res.data.items);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected toggleInactive(): void {
    this.showInactive.update((v) => !v);
    this.load();
  }

  protected open(shift: Shift | null): void {
    const data: ShiftDialogData = { shift };
    this.dialog
      .open(ShiftDialogComponent, { data, width: '820px', maxWidth: '96vw', autoFocus: false })
      .afterClosed()
      .subscribe((saved?: Shift) => {
        if (!saved) return;
        this.toast.success(shift ? `${saved.name} updated.` : `${saved.name} created.`);
        // Reloaded rather than patched: making one shift the default clears the
        // flag on another, and that row has to come back from the server.
        this.load();
      });
  }

  protected retire(shift: Shift): void {
    confirmDialog(this.dialog, {
      title: 'Retire shift',
      message: `Retire ${shift.name}? Attendance already recorded against it is kept, but it can no longer be assigned.`,
      confirmLabel: 'Retire',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.service.retire(shift.id).subscribe({
        next: (res) => {
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(`${shift.name} retired.`);
          this.load();
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /** "Sun, 2nd & 4th Sat" — the pattern in the words a user would use. */
  protected offPattern(shift: Shift): string {
    const fixed = (shift.weeklyOffDays ?? []).map((d) => WEEKDAY_LABELS[d] ?? '?');
    if (shift.alternateOffDay !== null && (shift.alternateOffWeeks ?? []).length > 0) {
      const ordinals = shift.alternateOffWeeks.map(ordinal).join(' & ');
      fixed.push(`${ordinals} ${WEEKDAY_LABELS[shift.alternateOffDay]}`);
    }
    return fixed.join(', ') || 'None';
  }

  protected duration(shift: Shift): string {
    const start = toMinutes(shift.startTime);
    let end = toMinutes(shift.endTime);
    if (end <= start) end += 24 * 60;
    const minutes = Math.max(0, end - start - shift.breakMinutes);
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m === 0 ? `${h}h` : `${h}h ${m}m`;
  }

  protected crossesMidnight(shift: Shift): boolean {
    return toMinutes(shift.endTime) <= toMinutes(shift.startTime);
  }
}

function toMinutes(clock: string): number {
  const [h, m] = clock.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function ordinal(n: number): string {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}
