import { Component, Input, computed, signal, type OnChanges, type SimpleChanges } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { mastersForModule, type MasterTypeConfig, type SetupModule } from '@pon/shared';

import { MasterTableComponent } from '../shared/master-table.component';
import { AdministrationMastersComponent } from './administration-masters.component';
import { FinanceMastersComponent } from './finance-masters.component';
import { HrmsMastersComponent } from './hrms-masters.component';
import { LogisticsMastersComponent } from './logistics-masters.component';

interface ComplexLink {
  label: string;
  route: string;
}

/** Full-screen links to existing "complex" masters the wizard embeds by reference, per module — see plan decision #2 (never rebuilt inline). */
const COMPLEX_LINKS: Partial<Record<SetupModule, ComplexLink[]>> = {
  organization: [
    { label: 'Financial Years', route: '/settings/financial-years' },
    { label: 'Document Numbering', route: '/settings/document-numbering' },
  ],
  crm: [{ label: 'Customers & Divisions', route: '/crm/customers' }],
  hrms: [
    { label: 'Employees', route: '/hrms/employees' },
    { label: 'Branches', route: '/hrms/organization/branches' },
  ],
  purchase: [
    { label: 'Suppliers', route: '/purchase/suppliers' },
    { label: 'Currencies', route: '/purchase/currencies' },
    { label: 'Payment / Credit Terms', route: '/purchase/payment-terms' },
  ],
  inventory: [
    { label: 'Products', route: '/crm/products' },
    { label: 'Warehouses', route: '/purchase/warehouses' },
    { label: 'Product Question Templates', route: '/crm/question-templates' },
  ],
  administration: [
    { label: 'Users', route: '/settings/users' },
    { label: 'Roles & Permissions', route: '/settings/roles' },
  ],
};

/**
 * One component parameterised by `module`, serving all 10 setup steps —
 * mirrors the codebase's existing "one component, many configs" pattern
 * (`LookupMasterComponent`, CRM's `CrmMasterComponent`). Composes three
 * kinds of content per module: links to existing full screens for complex
 * masters, the module's bespoke (non-registry) entity manager if it has
 * one, and the generic table for every registry ("simple") master.
 */
@Component({
  selector: 'app-module-step',
  imports: [RouterLink, MatIconModule, MasterTableComponent, LogisticsMastersComponent, HrmsMastersComponent, FinanceMastersComponent, AdministrationMastersComponent],
  templateUrl: './module-step.component.html',
})
export class ModuleStepComponent implements OnChanges {
  @Input({ required: true }) module!: SetupModule;

  protected readonly masters = signal<MasterTypeConfig[]>([]);
  protected readonly selectedType = signal<string | null>(null);

  protected readonly selected = computed(() => this.masters().find((m) => m.type === this.selectedType()) ?? null);
  protected readonly complexLinks = computed<ComplexLink[]>(() => COMPLEX_LINKS[this.module] ?? []);

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['module'] && this.module) {
      const list = mastersForModule(this.module);
      this.masters.set(list);
      this.selectedType.set(list[0]?.type ?? null);
    }
  }

  protected select(master: MasterTypeConfig): void {
    this.selectedType.set(master.type);
  }
}
