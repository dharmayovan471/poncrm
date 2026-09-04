import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { createRoleSchema, PERMISSIONS, type PermissionCode } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { AssignablePermission, RoleDetail } from '../models/role.models';
import { RoleService } from '../services/role.service';

type LoadState = 'loading' | 'ready' | 'error';

interface ModuleGroup {
  module: string;
  permissions: AssignablePermission[];
}

@Component({
  selector: 'app-role-form',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './role-form.component.html',
})
export class RoleFormComponent {
  private readonly roleService = inject(RoleService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly permissionSvc = inject(PermissionService);

  protected readonly roleId = this.route.snapshot.paramMap.get('id');
  protected readonly isEdit = this.roleId !== null && this.roleId !== 'new';

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly savingPermissions = signal(false);

  protected readonly code = signal('');
  protected readonly name = signal('');
  protected readonly isSystem = signal(false);
  protected readonly codeError = signal<string | null>(null);
  protected readonly nameError = signal<string | null>(null);

  protected readonly catalog = signal<AssignablePermission[]>([]);
  protected readonly selected = signal<Set<string>>(new Set());

  protected readonly P = PERMISSIONS;
  protected can(code: PermissionCode): boolean {
    return this.permissionSvc.has(code);
  }

  protected readonly groups = computed<ModuleGroup[]>(() => {
    const byModule = new Map<string, AssignablePermission[]>();
    for (const p of this.catalog()) {
      const list = byModule.get(p.module) ?? [];
      list.push(p);
      byModule.set(p.module, list);
    }
    return [...byModule.entries()]
      .map(([module, permissions]) => ({ module, permissions }))
      .sort((a, b) => a.module.localeCompare(b.module));
  });

  constructor() {
    this.roleService.assignablePermissions().subscribe({
      next: (res) => { if (res.success) this.catalog.set(res.data); },
      error: () => undefined,
    });

    if (this.isEdit) this.loadRole();
    else this.state.set('ready');
  }

  protected isChecked(code: string): boolean {
    return this.selected().has(code);
  }

  protected toggle(code: string): void {
    this.selected.update((set) => {
      const next = new Set(set);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  }

  /** All-or-nothing for one module, so granting a whole section is one click. */
  protected toggleModule(group: ModuleGroup): void {
    const codes = group.permissions.map((p) => p.code);
    const allChecked = codes.every((c) => this.selected().has(c));
    this.selected.update((set) => {
      const next = new Set(set);
      for (const c of codes) {
        if (allChecked) next.delete(c);
        else next.add(c);
      }
      return next;
    });
  }

  protected moduleChecked(group: ModuleGroup): boolean {
    return group.permissions.every((p) => this.selected().has(p.code));
  }

  protected moduleIndeterminate(group: ModuleGroup): boolean {
    const some = group.permissions.some((p) => this.selected().has(p.code));
    return some && !this.moduleChecked(group);
  }

  private loadRole(): void {
    this.roleService.get(this.roleId!).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const d: RoleDetail = res.data;
        this.code.set(d.code);
        this.name.set(d.name);
        this.isSystem.set(d.isSystem);
        this.selected.set(new Set(d.permissionCodes));
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected cancel(): void {
    void this.router.navigate(['/settings/roles']);
  }

  protected saveDetails(): void {
    this.codeError.set(null);
    this.nameError.set(null);

    if (this.isEdit) {
      this.saving.set(true);
      this.roleService.update(this.roleId!, { name: this.name() }).subscribe({
        next: (res) => {
          this.saving.set(false);
          if (res.success) this.toast.success('Role updated.');
          else { this.nameError.set(res.error.message); this.toast.error(res.error.message); }
        },
        error: (err: unknown) => { this.saving.set(false); this.toast.error(extractApiError(err).message); },
      });
      return;
    }

    const validation = zodValidate(createRoleSchema, { code: this.code(), name: this.name() });
    if (!validation.success) {
      this.codeError.set(validation.fieldErrors['code']?.[0] ?? null);
      this.nameError.set(validation.fieldErrors['name']?.[0] ?? null);
      this.toast.error(Object.values(validation.fieldErrors)[0]?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }

    this.saving.set(true);
    this.roleService.create(validation.data).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`${res.data.name} created.`);
          void this.router.navigate(['/settings/roles', res.data.id]);
        } else {
          this.codeError.set(res.error.fieldErrors?.['code']?.[0] ?? null);
          this.nameError.set(res.error.fieldErrors?.['name']?.[0] ?? null);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected savePermissions(): void {
    if (!this.isEdit) {
      this.toast.error('Create the role first, then grant its permissions.');
      return;
    }
    this.savingPermissions.set(true);
    this.roleService.setPermissions(this.roleId!, { permissionCodes: [...this.selected()] }).subscribe({
      next: (res) => {
        this.savingPermissions.set(false);
        if (res.success) {
          this.selected.set(new Set(res.data.permissionCodes));
          this.toast.success('Permissions saved.');
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.savingPermissions.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
