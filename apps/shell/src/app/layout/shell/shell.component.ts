import { Component, computed, inject } from '@angular/core';
import { PERMISSIONS, type PermissionCode } from '@pon/shared';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { RouterLink, RouterOutlet } from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';
import { redirectToLogin } from '../../core/auth/login-redirect';
import { PermissionService } from '../../core/auth/permission.service';
import { NotificationBellComponent } from '../../features/notifications/notification-bell/notification-bell.component';
import { BrandLogoComponent } from '../../shared/components/brand-logo/brand-logo.component';
import { ThemeCustomizerComponent } from '../../shared/components/theme-customizer/theme-customizer.component';
import { TopNavComponent } from './top-nav/top-nav.component';

/** App shell: horizontal top bar (brand + primary nav + account menu) wrapping the routed page. */
@Component({
  selector: 'app-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    MatIconModule,
    MatButtonModule,
    MatMenuModule,
    TopNavComponent,
    NotificationBellComponent,
    ThemeCustomizerComponent,
    BrandLogoComponent,
  ],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
})
export class ShellComponent {
  private readonly permissions = inject(PermissionService);

  /** Presentation-only gating; every endpoint behind these is checked server-side. */
  protected readonly P = PERMISSIONS;
  protected can(code: PermissionCode): boolean {
    return this.permissions.has(code);
  }

  private readonly auth = inject(AuthService);

  protected readonly currentUser = this.auth.user;

  protected readonly displayName = computed(() => {
    const user = this.currentUser();
    if (!user) return 'Account';
    const full = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim();
    return full || user.email;
  });

  /** Falls back to the email's first character when no name is set. */
  protected readonly initials = computed(() => {
    const user = this.currentUser();
    if (!user) return '?';
    const first = user.firstName?.trim()?.[0] ?? '';
    const last = user.lastName?.trim()?.[0] ?? '';
    const combined = `${first}${last}`.toUpperCase();
    return combined || (user.email?.[0]?.toUpperCase() ?? '?');
  });

  protected logout(): void {
    this.auth.logout().subscribe({
      next: () => redirectToLogin(),
      // Even if the logout call fails, still send the user back to login -
      // there's nothing useful to do locally without a valid session.
      error: () => redirectToLogin(),
    });
  }
}
