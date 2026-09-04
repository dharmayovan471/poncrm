import { Directive, effect, inject, input, TemplateRef, ViewContainerRef } from '@angular/core';
import type { PermissionCode } from '@pon/shared';

import { PermissionService } from './permission.service';

/**
 * Renders its content only when the user holds the permission.
 *
 *   <button *appHasPermission="'CAMPAIGN_CREATE'">New Campaign</button>
 *   <div *appHasPermission="['PO_APPROVE', 'PO_EDIT']; mode: 'any'">…</div>
 *
 * Presentation only. The API refuses the same actions independently, so this
 * removes noise rather than enforcing anything — never rely on it to keep a
 * user away from something.
 */
@Directive({ selector: '[appHasPermission]' })
export class HasPermissionDirective {
  private readonly template = inject(TemplateRef<unknown>);
  private readonly container = inject(ViewContainerRef);
  private readonly permissions = inject(PermissionService);

  readonly appHasPermission = input.required<PermissionCode | PermissionCode[]>();

  /** `all` (default) demands every code; `any` demands at least one. */
  readonly appHasPermissionMode = input<'all' | 'any'>('all');

  private rendered = false;

  constructor() {
    effect(() => {
      const codes = this.appHasPermission();
      const list = Array.isArray(codes) ? codes : [codes];

      // While the session is resolving, show nothing. Guessing "allowed" would
      // flash controls at users who cannot use them.
      const allowed = this.permissions.loading()
        ? false
        : this.appHasPermissionMode() === 'any'
          ? this.permissions.hasAny(list)
          : this.permissions.hasAll(list);

      if (allowed === this.rendered) return;
      this.rendered = allowed;

      this.container.clear();
      if (allowed) this.container.createEmbeddedView(this.template);
    });
  }
}
