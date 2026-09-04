import { Component, Input } from '@angular/core';
import { RouterLink } from '@angular/router';

export interface BreadcrumbItem {
  label: string;
  route?: string;
}

/** Minimal breadcrumb trail — the last item (current page) renders as plain text, earlier ones link. */
@Component({
  selector: 'app-breadcrumb',
  imports: [RouterLink],
  template: `
    <nav class="flex items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400" aria-label="Breadcrumb">
      @for (item of items; track item.label; let last = $last) {
        @if (last || !item.route) {
          <span [class.text-gray-900]="last" [class.dark:text-gray-100]="last" [class.font-medium]="last">{{ item.label }}</span>
        } @else {
          <a [routerLink]="item.route" class="hover:text-accent hover:underline">{{ item.label }}</a>
        }
        <!-- The separator belongs to the item, not to the link — a routeless
             middle crumb ("Inventory") needs one just as much as a linked one. -->
        @if (!last) {
          <span class="text-gray-300 dark:text-gray-700">/</span>
        }
      }
    </nav>
  `,
})
export class BreadcrumbComponent {
  @Input({ required: true }) items: BreadcrumbItem[] = [];
}
