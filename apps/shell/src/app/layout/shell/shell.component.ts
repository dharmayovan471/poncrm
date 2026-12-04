import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { PERMISSIONS, type PermissionCode } from '@pon/shared';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router,
  RouterLink,
  RouterOutlet,
} from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';
import { redirectToLogin } from '../../core/auth/login-redirect';
import { PermissionService } from '../../core/auth/permission.service';
import { NotificationBellComponent } from '../../features/notifications/notification-bell/notification-bell.component';
import { BrandLoaderComponent } from '../../shared/components/brand-loader/brand-loader.component';
import { AssistantPanelComponent } from '../../features/ai/assistant/assistant-panel.component';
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
    BrandLoaderComponent,
    AssistantPanelComponent,
  ],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
})
export class ShellComponent {
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);

  /**
   * Shown while a route's lazy chunk is still being fetched — the one moment
   * the app has nothing at all to paint. Feature screens keep their own
   * in-place spinners for data loading; this only covers navigation.
   */
  protected readonly navigating = signal(false);

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationStart) this.navigating.set(true);
      else if (event instanceof NavigationEnd || event instanceof NavigationCancel || event instanceof NavigationError) {
        this.navigating.set(false);
        if (event instanceof NavigationEnd) document.title = this.companyName();
      }
    });
    this.retitlePrints();
  }

  private companyName(): string {
    return this.auth.user()?.tenant?.companyName || 'SkyThings';
  }

  /**
   * Browsers print the tab title at the top of every page. Show the
   * company and the report's own heading there ("ASHVARA TEX - Trial
   * Balance") instead of the product name.
   */
  private retitlePrints(): void {
    const before = () => {
      const heading = document.querySelector('main .text-page-title')?.textContent?.trim();
      document.title = [this.companyName(), heading].filter(Boolean).join(' - ');
    };
    const after = () => (document.title = this.companyName());
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    });
  }

  /** Presentation-only gating; every endpoint behind these is checked server-side. */
  protected readonly P = PERMISSIONS;
  protected can(code: PermissionCode): boolean {
    return this.permissions.has(code);
  }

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
