import { Component, computed, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';

/**
 * Where the permission guard sends someone it has nowhere else to send.
 *
 * Deliberately carries no permission requirement of its own — it is the one
 * screen that must always render, or a user with a narrow role would bounce
 * between guarded routes forever.
 */
@Component({
  selector: 'app-no-access',
  imports: [MatIconModule],
  template: `
    <div class="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
      <mat-icon class="!h-14 !w-14 !text-5xl text-gray-300 dark:text-gray-600">lock</mat-icon>
      <div>
        <h1 class="text-page-title">Nothing here for you yet</h1>
        <p class="mt-1 max-w-md text-sm text-gray-500 dark:text-gray-400">
          Your account does not have access to this screen. Ask an administrator to grant the
          permissions you need.
        </p>
      </div>
      @if (name(); as who) {
        <p class="text-xs text-gray-400">Signed in as {{ who }}</p>
      }
      <button type="button" class="btn-secondary" (click)="back()">Go back</button>
    </div>
  `,
})
export class NoAccessComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly name = computed(() => {
    const user = this.auth.user();
    return user ? `${user.firstName} ${user.lastName}` : null;
  });

  protected back(): void {
    // History, not a route: whatever they came from is by definition reachable.
    if (history.length > 1) history.back();
    else void this.router.navigate(['/dashboard']);
  }
}
