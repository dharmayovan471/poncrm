import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { createTenantUserSchema, PERMISSIONS, resetTenantUserPasswordSchema, type PermissionCode } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { AuthService } from '../../../core/auth/auth.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { Role } from '../models/role.models';
import type { TenantUserDetail } from '../models/tenant-user.models';
import { RoleService } from '../services/role.service';
import { TenantUserService } from '../services/tenant-user.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-user-form',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './user-form.component.html',
})
export class UserFormComponent {
  private readonly userService = inject(TenantUserService);
  private readonly roleService = inject(RoleService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly permissionSvc = inject(PermissionService);
  private readonly auth = inject(AuthService);

  protected readonly userId = this.route.snapshot.paramMap.get('id');
  protected readonly isEdit = this.userId !== null && this.userId !== 'new';
  protected readonly isSelf = this.isEdit && this.auth.user()?.id === this.userId;

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly savingRoles = signal(false);
  protected readonly resettingPassword = signal(false);

  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly firstName = signal('');
  protected readonly lastName = signal('');
  protected readonly phone = signal('');
  protected readonly isActive = signal(true);
  protected readonly fieldErrors = signal<Record<string, string>>({});

  protected readonly newPassword = signal('');
  protected readonly showPasswordReset = signal(false);

  protected readonly roles = signal<Role[]>([]);
  protected readonly selectedRoleIds = signal<Set<string>>(new Set());

  protected readonly P = PERMISSIONS;
  protected can(code: PermissionCode): boolean {
    return this.permissionSvc.has(code);
  }

  constructor() {
    this.roleService.list({ pageSize: 100 }).subscribe({
      next: (res) => { if (res.success) this.roles.set(res.data.items); },
      error: () => undefined,
    });

    if (this.isEdit) this.loadUser();
    else this.state.set('ready');
  }

  protected day(value: string | null | undefined): string {
    return value ? value.slice(0, 10) : 'Never';
  }

  protected roleChecked(id: string): boolean {
    return this.selectedRoleIds().has(id);
  }

  protected toggleRole(id: string): void {
    this.selectedRoleIds.update((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  private loadUser(): void {
    this.userService.get(this.userId!).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const d: TenantUserDetail = res.data;
        this.email.set(d.email);
        this.firstName.set(d.firstName);
        this.lastName.set(d.lastName);
        this.phone.set(d.phone ?? '');
        this.isActive.set(d.isActive);
        this.selectedRoleIds.set(new Set(d.roles.map((r) => r.id)));
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected cancel(): void {
    void this.router.navigate(['/settings/users']);
  }

  protected saveDetails(): void {
    this.fieldErrors.set({});

    if (this.isEdit) {
      this.saving.set(true);
      this.userService
        .update(this.userId!, { firstName: this.firstName(), lastName: this.lastName(), phone: this.phone() || undefined })
        .subscribe({
          next: (res) => {
            this.saving.set(false);
            if (res.success) this.toast.success('Details saved.');
            else this.toast.error(res.error.message);
          },
          error: (err: unknown) => { this.saving.set(false); this.toast.error(extractApiError(err).message); },
        });
      return;
    }

    const validation = zodValidate(createTenantUserSchema, {
      email: this.email(),
      password: this.password(),
      firstName: this.firstName(),
      lastName: this.lastName(),
      phone: this.phone() || undefined,
      roleIds: [...this.selectedRoleIds()],
    });
    if (!validation.success) {
      const flat: Record<string, string> = {};
      for (const [key, msgs] of Object.entries(validation.fieldErrors)) flat[key] = msgs[0] ?? '';
      this.fieldErrors.set(flat);
      this.toast.error(Object.values(validation.fieldErrors)[0]?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }

    this.saving.set(true);
    this.userService.create(validation.data).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`${res.data.email} created.`);
          void this.router.navigate(['/settings/users', res.data.id]);
        } else {
          const flat: Record<string, string> = {};
          for (const [key, msgs] of Object.entries(res.error.fieldErrors ?? {})) flat[key] = msgs[0] ?? '';
          this.fieldErrors.set(flat);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected saveRoles(): void {
    this.savingRoles.set(true);
    this.userService.setRoles(this.userId!, { roleIds: [...this.selectedRoleIds()] }).subscribe({
      next: (res) => {
        this.savingRoles.set(false);
        if (res.success) {
          this.selectedRoleIds.set(new Set(res.data.roles.map((r) => r.id)));
          this.toast.success('Roles updated.');
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.savingRoles.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected toggleActive(): void {
    const next = !this.isActive();
    this.userService.update(this.userId!, { isActive: next }).subscribe({
      next: (res) => {
        if (res.success) {
          this.isActive.set(res.data.isActive);
          this.toast.success(next ? 'User reactivated.' : 'User deactivated.');
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected submitPasswordReset(): void {
    const validation = zodValidate(resetTenantUserPasswordSchema, { password: this.newPassword() });
    if (!validation.success) {
      this.toast.error(Object.values(validation.fieldErrors)[0]?.[0] ?? 'Choose a stronger password.');
      return;
    }
    this.resettingPassword.set(true);
    this.userService.resetPassword(this.userId!, validation.data).subscribe({
      next: (res) => {
        this.resettingPassword.set(false);
        if (res.success) {
          this.toast.success('Password reset.');
          this.newPassword.set('');
          this.showPasswordReset.set(false);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.resettingPassword.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
