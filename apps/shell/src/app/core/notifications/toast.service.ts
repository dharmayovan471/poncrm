import { Injectable, inject } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';

/** Thin, consistent wrapper around `MatSnackBar` for success/warning/error toasts. */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly snackBar = inject(MatSnackBar);

  success(message: string): void {
    this.snackBar.open(message, 'Dismiss', { duration: 4000, panelClass: ['app-toast', 'app-toast-success'] });
  }

  /**
   * Something worked, but not completely — a result the user has to act on.
   * Held longer than a success, because the whole point is that it is read.
   */
  warning(message: string): void {
    this.snackBar.open(message, 'Dismiss', { duration: 8000, panelClass: ['app-toast', 'app-toast-warning'] });
  }

  error(message: string): void {
    this.snackBar.open(message, 'Dismiss', { duration: 6000, panelClass: ['app-toast', 'app-toast-error'] });
  }
}
