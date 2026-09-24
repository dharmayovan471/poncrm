import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { TEMPLATE_TYPES, createApprovalWorkflowRuleSchema, createTemplateSchema } from '@pon/shared';

import { extractApiError } from '../../../../core/api/api-error.util';
import { ToastService } from '../../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../../core/validation/zod-form';
import { confirmDialog } from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { DataTableCellDirective } from '../../../../shared/components/data-table/data-table-cell.directive';
import { DataTableComponent, type DataTableColumn, type DataTablePageEvent } from '../../../../shared/components/data-table/data-table.component';
import type { Role } from '../../models/role.models';
import { RoleService } from '../../services/role.service';
import type { ApprovalWorkflowRuleListRow, Template } from '../models/setup-master.models';
import { AdministrationMasterService } from '../services/bespoke-master.service';
import { AutoCapitalizeDirective } from '../../../../shared/directives/auto-capitalize.directive';

type Entity = 'approval-workflow-rules' | 'templates';

/** Approval Workflow Rule / Template — the Administration module's real (non-lookup) masters. */
@Component({
  selector: 'app-administration-masters',
  imports: [ReactiveFormsModule, MatButtonModule, MatIconModule, MatMenuModule, DataTableComponent, DataTableCellDirective, AutoCapitalizeDirective],
  templateUrl: './administration-masters.component.html',
})
export class AdministrationMastersComponent {
  private readonly service = inject(AdministrationMasterService);
  private readonly roleService = inject(RoleService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly fb = inject(FormBuilder);

  protected readonly entity = signal<Entity>('approval-workflow-rules');
  protected readonly loading = signal(false);
  protected readonly editing = signal<string | null | undefined>(undefined);
  protected readonly saving = signal(false);
  protected readonly page = signal(1);
  protected readonly templateTypes = TEMPLATE_TYPES;

  protected readonly roles = signal<Role[]>([]);
  protected readonly ruleRows = signal<ApprovalWorkflowRuleListRow[]>([]);
  protected readonly ruleTotal = signal(0);
  protected readonly templateRows = signal<Template[]>([]);
  protected readonly templateTotal = signal(0);

  protected readonly ruleColumns: DataTableColumn[] = [
    { key: 'module', label: 'Module' },
    { key: 'documentType', label: 'Document Type' },
    { key: 'level', label: 'Level' },
    { key: 'approverRoleName', label: 'Approver Role' },
    { key: 'amountRange', label: 'Amount Range' },
    { key: 'isActive', label: 'Status' },
    { key: 'actions', label: '' },
  ];
  protected readonly templateColumns: DataTableColumn[] = [
    { key: 'name', label: 'Name' },
    { key: 'type', label: 'Type' },
    { key: 'isActive', label: 'Status' },
    { key: 'actions', label: '' },
  ];

  protected readonly ruleForm: FormGroup = this.fb.group({
    module: ['', [Validators.required, Validators.maxLength(50)]],
    documentType: ['', [Validators.required, Validators.maxLength(50)]],
    level: [1, [Validators.required, Validators.min(1)]],
    approverRoleId: [''],
    minAmount: [null],
    maxAmount: [null],
    condition: [''],
    isActive: [true],
  });
  protected readonly templateForm: FormGroup = this.fb.group({
    type: ['EMAIL', Validators.required],
    name: ['', [Validators.required, Validators.maxLength(150)]],
    subject: [''],
    body: ['', Validators.required],
    isActive: [true],
  });

  constructor() {
    this.roleService.list({ page: 1, pageSize: 100 }).subscribe((res) => {
      if (res.success) this.roles.set(res.data.items);
    });
    this.load();
  }

  protected fieldError = fieldError;

  protected switchEntity(entity: Entity): void {
    this.entity.set(entity);
    this.editing.set(undefined);
    this.page.set(1);
    this.load();
  }

  protected onPageChange(event: DataTablePageEvent): void {
    this.page.set(event.page);
    this.load();
  }

  protected startCreate(): void {
    if (this.entity() === 'approval-workflow-rules') {
      this.ruleForm.reset({ module: '', documentType: '', level: 1, approverRoleId: '', minAmount: null, maxAmount: null, condition: '', isActive: true });
    } else {
      this.templateForm.reset({ type: 'EMAIL', name: '', subject: '', body: '', isActive: true });
    }
    this.editing.set(null);
  }

  protected startEdit(row: ApprovalWorkflowRuleListRow | Template, event?: Event): void {
    event?.stopPropagation();
    if (this.entity() === 'approval-workflow-rules') {
      const r = row as unknown as ApprovalWorkflowRuleListRow;
      this.ruleForm.reset({
        module: r.module,
        documentType: r.documentType,
        level: r.level,
        approverRoleId: r.approverRoleId ?? '',
        minAmount: r.minAmount === null ? null : Number(r.minAmount),
        maxAmount: r.maxAmount === null ? null : Number(r.maxAmount),
        condition: r.condition ?? '',
        isActive: r.isActive,
      });
    } else {
      const r = row as unknown as Template;
      this.templateForm.reset({ type: r.type, name: r.name, subject: r.subject ?? '', body: r.body, isActive: r.isActive });
    }
    this.editing.set(row.id);
  }

  protected cancelEdit(): void {
    this.editing.set(undefined);
  }

  protected amountRange(row: ApprovalWorkflowRuleListRow): string {
    if (row.minAmount === null && row.maxAmount === null) return '—';
    return `${row.minAmount ?? '0'} – ${row.maxAmount ?? '∞'}`;
  }

  protected submit(): void {
    if (this.entity() === 'approval-workflow-rules') this.submitRule();
    else this.submitTemplate();
  }

  private submitRule(): void {
    const raw = this.ruleForm.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = { module: raw['module'], documentType: raw['documentType'], level: Number(raw['level']), isActive: raw['isActive'] };
    if (raw['approverRoleId']) payload['approverRoleId'] = raw['approverRoleId'];
    if (raw['minAmount'] !== null && raw['minAmount'] !== '') payload['minAmount'] = Number(raw['minAmount']);
    if (raw['maxAmount'] !== null && raw['maxAmount'] !== '') payload['maxAmount'] = Number(raw['maxAmount']);
    if (raw['condition']) payload['condition'] = raw['condition'];
    const validation = zodValidate(createApprovalWorkflowRuleSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.ruleForm, validation.fieldErrors);
      this.ruleForm.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    const editingId = this.editing();
    this.saving.set(true);
    const request = editingId ? this.service.updateApprovalWorkflowRule(editingId, validation.data) : this.service.createApprovalWorkflowRule(validation.data);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(editingId ? 'Approval rule updated.' : 'Approval rule created.');
          this.editing.set(undefined);
          this.load();
        } else {
          applyZodErrors(this.ruleForm, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  private submitTemplate(): void {
    const raw = this.templateForm.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = { type: raw['type'], name: raw['name'], body: raw['body'], isActive: raw['isActive'], variables: [] };
    if (raw['subject']) payload['subject'] = raw['subject'];
    const validation = zodValidate(createTemplateSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.templateForm, validation.fieldErrors);
      this.templateForm.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    const editingId = this.editing();
    this.saving.set(true);
    const request = editingId ? this.service.updateTemplate(editingId, validation.data) : this.service.createTemplate(validation.data);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(editingId ? 'Template updated.' : 'Template created.');
          this.editing.set(undefined);
          this.load();
        } else {
          applyZodErrors(this.templateForm, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected remove(row: { id: string; name?: string; documentType?: string }, event: Event): void {
    event.stopPropagation();
    const label = row.name ?? row.documentType ?? 'this record';
    confirmDialog(this.dialog, {
      title: 'Delete record',
      message: `Delete "${label}"?`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      const request = this.entity() === 'approval-workflow-rules' ? this.service.deleteApprovalWorkflowRule(row.id) : this.service.deleteTemplate(row.id);
      request.subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Deleted.');
            this.load();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  private load(): void {
    this.loading.set(true);
    const query = { page: this.page(), pageSize: 10 };
    if (this.entity() === 'approval-workflow-rules') {
      this.service.listApprovalWorkflowRules(query).subscribe({
        next: (res) => {
          this.loading.set(false);
          if (res.success) {
            this.ruleRows.set(res.data.items);
            this.ruleTotal.set(res.data.total);
          } else this.toast.error(res.error.message);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    } else {
      this.service.listTemplates(query).subscribe({
        next: (res) => {
          this.loading.set(false);
          if (res.success) {
            this.templateRows.set(res.data.items);
            this.templateTotal.set(res.data.total);
          } else this.toast.error(res.error.message);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    }
  }
}
