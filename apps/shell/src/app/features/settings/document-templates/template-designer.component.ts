import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import { LowerCasePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  PERMISSIONS,
  TEMPLATE_ALIGNMENTS,
  TEMPLATE_CONDITION_OPERATORS,
  TEMPLATE_CONDITION_OPERATORS_WITH_VALUE,
  TEMPLATE_CONDITION_OPERATOR_LABELS,
  TEMPLATE_DOCUMENT_TYPE_LABELS,
  TEMPLATE_FIELD_LIBRARY,
  TEMPLATE_FONT_FAMILIES,
  TEMPLATE_LINE_FIELD_LIBRARY,
  TEMPLATE_ORIENTATIONS,
  TEMPLATE_PAGE_SIZES,
  TEMPLATE_SECTION_LIBRARY,
  type TemplateAlignment,
  type TemplateCondition,
  type TemplateConditionOperator,
  type TemplateDefinition,
  type TemplateDocumentType,
  type TemplateSection,
  type TemplateSectionKind,
} from '@pon/shared';

import { ApiService } from '../../../core/api/api.service';
import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { HasPermissionDirective } from '../../../core/auth/has-permission.directive';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { DocumentTemplateDetail } from '../models/document-template.models';
import { DocumentTemplateService } from '../services/document-template.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';
type Panel = 'SECTIONS' | 'PAGE' | 'STYLES';

/**
 * The visual template designer (spec §15–18).
 *
 * The whole design is held as one `TemplateDefinition` in a signal and written
 * back wholesale, rather than as a form tree: sections are reordered, added and
 * removed constantly, and a flat object is far easier to keep honest than a
 * FormArray whose indices keep shifting under it.
 */
@Component({
  selector: 'app-template-designer',
  imports: [LowerCasePipe, FormsModule, RouterLink, DragDropModule, MatIconModule, MatMenuModule,
    MatProgressSpinnerModule, MatTooltipModule, BreadcrumbComponent, HasPermissionDirective, AutoCapitalizeDirective],
  templateUrl: './template-designer.component.html',
  styleUrl: './template-designer.component.scss',
})
export class TemplateDesignerComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(DocumentTemplateService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly api = inject(ApiService);

  protected readonly PERMISSIONS = PERMISSIONS;
  protected readonly sectionLibrary = TEMPLATE_SECTION_LIBRARY;
  protected readonly alignments = TEMPLATE_ALIGNMENTS;
  protected readonly pageSizes = TEMPLATE_PAGE_SIZES;
  protected readonly orientations = TEMPLATE_ORIENTATIONS;
  protected readonly fontFamilies = TEMPLATE_FONT_FAMILIES;
  protected readonly operators = TEMPLATE_CONDITION_OPERATORS;
  /** Typed so the template can index `page.margins` without falling back to `any`. */
  protected readonly marginSides = ['top', 'right', 'bottom', 'left'] as const satisfies readonly (keyof TemplateDefinition['page']['margins'])[];
  protected readonly operatorLabels = TEMPLATE_CONDITION_OPERATOR_LABELS;
  protected readonly typeLabels = TEMPLATE_DOCUMENT_TYPE_LABELS;

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly template = signal<DocumentTemplateDetail | null>(null);
  protected readonly definition = signal<TemplateDefinition | null>(null);
  protected readonly selectedId = signal<string | null>(null);
  protected readonly panel = signal<Panel>('SECTIONS');
  protected readonly dirty = signal(false);
  protected readonly saving = signal(false);

  private templateId = '';

  protected readonly sections = computed(() => this.definition()?.sections ?? []);

  protected readonly selected = computed(() => this.sections().find((s) => s.id === this.selectedId()) ?? null);

  protected readonly selectedMeta = computed(() => {
    const sel = this.selected();
    return sel ? (TEMPLATE_SECTION_LIBRARY.find((m) => m.kind === sel.kind) ?? null) : null;
  });

  /** Fields offered for the selected section, scoped to this template's document type. */
  protected readonly availableFields = computed(() => {
    const docType = this.template()?.documentType;
    return TEMPLATE_FIELD_LIBRARY.filter((f) => !f.documentTypes || (docType && f.documentTypes.includes(docType)));
  });

  protected readonly availableLineFields = TEMPLATE_LINE_FIELD_LIBRARY;

  /** The field library grouped for the picker, so related tokens sit together. */
  protected readonly fieldGroups = computed(() => {
    const groups = new Map<string, typeof TEMPLATE_FIELD_LIBRARY>();
    for (const f of this.availableFields()) {
      const list = groups.get(f.group) ?? [];
      list.push(f);
      groups.set(f.group, list);
    }
    return [...groups.entries()].map(([name, fields]) => ({ name, fields }));
  });

  /**
   * Conditions can test any document-level field, whichever section they guard.
   *
   * Tokens already saved on this template are folded in even when the library
   * no longer lists them, so an older template's rule shows what it actually
   * tests instead of rendering as an empty dropdown.
   */
  protected readonly conditionFields = computed(() => {
    const fields = [...this.availableFields()];
    const known = new Set(fields.map((f) => f.token));
    for (const section of this.sections()) {
      const token = section.visibleWhen?.field;
      if (token && !known.has(token)) {
        known.add(token);
        fields.push({ token, label: token, group: 'In use', type: 'TEXT' });
      }
    }
    return fields;
  });

  protected readonly publishedVersion = computed(() => {
    const t = this.template();
    if (!t) return null;
    return t.versions.find((v) => v.id === t.publishedVersionId) ?? null;
  });

  constructor() {
    this.templateId = this.route.snapshot.paramMap.get('id') ?? '';
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.service.get(this.templateId).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.template.set(res.data);
        this.definition.set(structuredClone(res.data.draftDefinition));
        this.selectedId.set(res.data.draftDefinition.sections[0]?.id ?? null);
        this.dirty.set(false);
        this.state.set('ready');
        this.loadPreviewDocuments(res.data.documentType);
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  // -------------------------------------------------------------- mutation
  /** Every edit goes through here so `dirty` can never drift out of step. */
  private mutate(fn: (d: TemplateDefinition) => void): void {
    const current = this.definition();
    if (!current) return;
    const next = structuredClone(current);
    fn(next);
    this.definition.set(next);
    this.dirty.set(true);
  }

  private patchSection(id: string, fn: (s: TemplateSection) => void): void {
    this.mutate((d) => {
      const section = d.sections.find((s) => s.id === id);
      if (section) fn(section);
    });
  }

  protected select(id: string): void {
    this.selectedId.set(id);
  }

  protected onDrop(event: CdkDragDrop<TemplateSection[]>): void {
    if (event.previousIndex === event.currentIndex) return;
    this.mutate((d) => moveItemInArray(d.sections, event.previousIndex, event.currentIndex));
  }

  protected move(index: number, delta: number): void {
    const target = index + delta;
    if (target < 0 || target >= this.sections().length) return;
    this.mutate((d) => moveItemInArray(d.sections, index, target));
  }

  protected toggleEnabled(section: TemplateSection): void {
    this.patchSection(section.id, (s) => { s.enabled = !s.enabled; });
  }

  protected addSection(kind: TemplateSectionKind): void {
    const meta = TEMPLATE_SECTION_LIBRARY.find((m) => m.kind === kind);
    // Ids only need to be unique within this definition, and a section added
    // twice in the same millisecond is not a realistic click rate.
    const id = `${kind.toLowerCase()}-${Date.now().toString(36)}`;
    this.mutate((d) => {
      d.sections.push({
        id,
        kind,
        title: meta?.label ?? kind,
        enabled: true,
        align: 'LEFT',
        spacing: 4,
        visibleWhen: null,
        ...(meta?.shape === 'TABLE' ? { columns: [] } : {}),
        ...(meta?.shape === 'FIELD_GRID' ? { fields: [] } : {}),
        ...(meta?.shape === 'TEXT' ? { body: '' } : {}),
      });
    });
    this.selectedId.set(id);
    this.panel.set('SECTIONS');
  }

  protected removeSection(section: TemplateSection): void {
    confirmDialog(this.dialog, {
      title: `Remove ${section.title || section.kind}?`,
      message: 'It can be added again from the section palette.',
      confirmLabel: 'Remove',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.mutate((d) => {
        d.sections = d.sections.filter((s) => s.id !== section.id);
      });
      if (this.selectedId() === section.id) this.selectedId.set(this.sections()[0]?.id ?? null);
    });
  }

  protected setTitle(id: string, title: string): void {
    this.patchSection(id, (s) => { s.title = title; });
  }
  protected setAlign(id: string, align: TemplateAlignment): void {
    this.patchSection(id, (s) => { s.align = align; });
  }
  protected setSpacing(id: string, spacing: number): void {
    this.patchSection(id, (s) => { s.spacing = Math.max(0, Math.min(60, Number(spacing) || 0)); });
  }
  protected setBody(id: string, body: string): void {
    this.patchSection(id, (s) => { s.body = body; });
  }

  // -------------------------------------------------------------- fields
  protected addField(sectionId: string, token: string): void {
    if (!token) return;
    this.patchSection(sectionId, (s) => {
      s.fields ??= [];
      if (!s.fields.some((f) => f.token === token)) s.fields.push({ token });
    });
  }
  protected removeField(sectionId: string, token: string): void {
    this.patchSection(sectionId, (s) => { s.fields = (s.fields ?? []).filter((f) => f.token !== token); });
  }
  protected setFieldLabel(sectionId: string, token: string, label: string): void {
    this.patchSection(sectionId, (s) => {
      const f = (s.fields ?? []).find((x) => x.token === token);
      if (f) f.label = label || undefined;
    });
  }
  protected onFieldDrop(sectionId: string, event: CdkDragDrop<unknown>): void {
    if (event.previousIndex === event.currentIndex) return;
    this.patchSection(sectionId, (s) => {
      if (s.fields) moveItemInArray(s.fields, event.previousIndex, event.currentIndex);
    });
  }

  // -------------------------------------------------------------- columns
  protected addColumn(sectionId: string, token: string): void {
    if (!token) return;
    this.patchSection(sectionId, (s) => {
      s.columns ??= [];
      if (!s.columns.some((c) => c.token === token)) s.columns.push({ token, align: 'LEFT' });
    });
  }
  protected removeColumn(sectionId: string, token: string): void {
    this.patchSection(sectionId, (s) => { s.columns = (s.columns ?? []).filter((c) => c.token !== token); });
  }
  protected setColumnLabel(sectionId: string, token: string, label: string): void {
    this.patchSection(sectionId, (s) => {
      const c = (s.columns ?? []).find((x) => x.token === token);
      if (c) c.label = label || undefined;
    });
  }
  protected setColumnWidth(sectionId: string, token: string, width: number): void {
    this.patchSection(sectionId, (s) => {
      const c = (s.columns ?? []).find((x) => x.token === token);
      if (c) c.width = Math.max(1, Math.min(100, Number(width) || 1));
    });
  }
  protected setColumnAlign(sectionId: string, token: string, align: TemplateAlignment): void {
    this.patchSection(sectionId, (s) => {
      const c = (s.columns ?? []).find((x) => x.token === token);
      if (c) c.align = align;
    });
  }
  protected onColumnDrop(sectionId: string, event: CdkDragDrop<unknown>): void {
    if (event.previousIndex === event.currentIndex) return;
    this.patchSection(sectionId, (s) => {
      if (s.columns) moveItemInArray(s.columns, event.previousIndex, event.currentIndex);
    });
  }

  /** Columns are normalised at render time; this shows the running total so it is obvious when it is off. */
  protected columnWidthTotal(section: TemplateSection): number {
    return (section.columns ?? []).reduce((sum, c) => sum + (c.width ?? 0), 0);
  }

  // -------------------------------------------------------------- conditions (§18)
  protected operatorNeedsValue(op: TemplateConditionOperator): boolean {
    return TEMPLATE_CONDITION_OPERATORS_WITH_VALUE.includes(op);
  }

  protected toggleCondition(section: TemplateSection): void {
    this.patchSection(section.id, (s) => {
      s.visibleWhen = s.visibleWhen ? null : { field: this.conditionFields()[0]?.token ?? 'CustomerName', operator: 'EXISTS' };
    });
  }

  protected setCondition(sectionId: string, patch: Partial<TemplateCondition>): void {
    this.patchSection(sectionId, (s) => {
      if (!s.visibleWhen) return;
      s.visibleWhen = { ...s.visibleWhen, ...patch };
      // A value left over from a previous operator would be silently compared against.
      if (!this.operatorNeedsValue(s.visibleWhen.operator)) s.visibleWhen.value = null;
    });
  }

  protected describeCondition(condition: TemplateCondition | null | undefined): string {
    if (!condition) return '';
    const field = TEMPLATE_FIELD_LIBRARY.find((f) => f.token === condition.field)?.label ?? condition.field;
    const op = TEMPLATE_CONDITION_OPERATOR_LABELS[condition.operator];
    const value = this.operatorNeedsValue(condition.operator) ? ` ${condition.value ?? ''}` : '';
    return `${field} ${op}${value}`;
  }

  // -------------------------------------------------------------- page / styles
  protected patchPage(patch: Partial<TemplateDefinition['page']>): void {
    this.mutate((d) => { d.page = { ...d.page, ...patch }; });
  }
  protected patchMargin(side: keyof TemplateDefinition['page']['margins'], value: number): void {
    this.mutate((d) => { d.page.margins = { ...d.page.margins, [side]: Math.max(0, Math.min(60, Number(value) || 0)) }; });
  }
  protected patchStyles(patch: Partial<TemplateDefinition['styles']>): void {
    this.mutate((d) => { d.styles = { ...d.styles, ...patch }; });
  }
  protected patchBranding(patch: Partial<TemplateDefinition['branding']>): void {
    this.mutate((d) => { d.branding = { ...d.branding, ...patch }; });
  }
  protected patchHeader(patch: Partial<TemplateDefinition['header']>): void {
    this.mutate((d) => { d.header = { ...d.header, ...patch }; });
  }
  protected patchFooter(patch: Partial<TemplateDefinition['footer']>): void {
    this.mutate((d) => { d.footer = { ...d.footer, ...patch }; });
  }

  protected fieldLabel(token: string): string {
    return (
      TEMPLATE_FIELD_LIBRARY.find((f) => f.token === token)?.label ??
      TEMPLATE_LINE_FIELD_LIBRARY.find((f) => f.token === token)?.label ??
      token
    );
  }

  protected sectionHint(kind: TemplateSectionKind): string {
    return TEMPLATE_SECTION_LIBRARY.find((m) => m.kind === kind)?.hint ?? '';
  }

  /** The section's own name — never the raw enum, which is what a blank title used to show. */
  protected sectionLabel(kind: TemplateSectionKind): string {
    return TEMPLATE_SECTION_LIBRARY.find((m) => m.kind === kind)?.label ?? kind;
  }

  // -------------------------------------------------------------- preview (§22)
  protected readonly previewDocs = signal<Array<{ id: string; label: string }>>([]);
  protected readonly previewDocId = signal<string>('');
  protected readonly previewHtml = signal<SafeHtml | null>(null);
  protected readonly previewState = signal<'idle' | 'loading' | 'ready' | 'empty' | 'error'>('idle');
  protected readonly previewError = signal<string | null>(null);

  /** A template is only meaningful against real data, so the preview renders a real document. */
  private loadPreviewDocuments(documentType: TemplateDocumentType): void {
    const paths: Record<TemplateDocumentType, string> = {
      QUOTATION: '/sales/quotations',
      SALE_ORDER: '/sales/orders',
      INVOICE: '/sales/invoices',
      // Proposals are priced through the quotation they become, so there is nothing standalone to preview.
      PROPOSAL: '',
      /*
       * Payslips are not listed here. Previewing one means picking an employee
       * and a month, which is a different chooser from "pick a recent document"
       * — and one that would show pay to whoever is editing a template. The
       * payslip preview is reached from the payroll run instead.
       */
      PAYSLIP: '',
    };
    const path = paths[documentType];
    if (!path) {
      this.previewState.set('empty');
      return;
    }
    this.api.get<{ items: Record<string, string>[] }>(path, { pageSize: 15 }).subscribe({
      next: (res) => {
        if (!res.success) return;
        const docs = res.data.items.map((i) => ({
          id: i['id'] ?? '',
          label: i['quotationNumber'] ?? i['orderNumber'] ?? i['invoiceNumber'] ?? i['id'] ?? '',
        }));
        this.previewDocs.set(docs);
        if (docs.length === 0) {
          this.previewState.set('empty');
          return;
        }
        this.previewDocId.set(docs[0]!.id);
        this.refreshPreview();
      },
    });
  }

  protected onPreviewDocChange(id: string): void {
    this.previewDocId.set(id);
    this.refreshPreview();
  }

  /**
   * Saves the draft first, then renders it. The server renders from the stored
   * draft, so previewing unsaved edits would otherwise show the previous state.
   */
  protected refreshPreview(): void {
    const t = this.template();
    const docId = this.previewDocId();
    const definition = this.definition();
    if (!t || !docId || !definition) return;

    this.previewState.set('loading');
    const render = () =>
      this.service.render({ documentType: t.documentType, documentId: docId, templateId: t.id, useDraft: true }).subscribe({
        next: (res) => {
          if (!res.success) {
            this.previewError.set(res.error.message);
            this.previewState.set('error');
            return;
          }
          this.previewHtml.set(this.sanitizer.bypassSecurityTrustHtml(res.data.html));
          this.previewState.set('ready');
        },
        error: (err: unknown) => {
          this.previewError.set(extractApiError(err).message);
          this.previewState.set('error');
        },
      });

    if (!this.dirty()) {
      render();
      return;
    }
    this.service.saveDraft(this.templateId, definition).subscribe({
      next: (res) => {
        if (res.success) this.dirty.set(false);
        render();
      },
      error: () => render(),
    });
  }

  // -------------------------------------------------------------- persistence
  protected save(): void {
    const definition = this.definition();
    if (!definition) return;
    this.saving.set(true);
    this.service.saveDraft(this.templateId, definition).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (!res.success) {
          this.toast.error(res.error.message);
          return;
        }
        this.dirty.set(false);
        this.toast.success('Draft saved');
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected publish(): void {
    const t = this.template();
    const next = (t?.versions.reduce((max, v) => Math.max(max, v.versionNumber), 0) ?? 0) + 1;
    confirmDialog(this.dialog, {
      title: `Publish version ${next}?`,
      message:
        'Documents printed from now on will use this version. Documents already printed keep the version they were generated with and are not affected.',
      confirmLabel: 'Publish',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.saving.set(true);
      // Publishing freezes whatever the draft currently holds, so save first.
      const proceed = () =>
        this.service.publish(this.templateId).subscribe({
          next: (res) => {
            this.saving.set(false);
            if (!res.success) {
              this.toast.error(res.error.message);
              return;
            }
            this.toast.success(`Version ${res.data.versionNumber} published`);
            this.load();
          },
          error: (err: unknown) => {
            this.saving.set(false);
            this.toast.error(extractApiError(err).message);
          },
        });

      if (!this.dirty()) {
        proceed();
        return;
      }
      const definition = this.definition();
      if (!definition) return;
      this.service.saveDraft(this.templateId, definition).subscribe({
        next: (res) => {
          if (!res.success) {
            this.saving.set(false);
            this.toast.error(res.error.message);
            return;
          }
          this.dirty.set(false);
          proceed();
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }
}
