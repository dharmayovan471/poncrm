import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, type OnInit, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { StatusChipComponent } from '../../../shared/components/status-chip/status-chip.component';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import type {
  ResolvedStructureItem,
  SalaryHistory,
  SalaryStructure,
  SalaryStructureDetail,
} from '../models/salary.models';
import { SalaryStructureService } from '../services/salary-structure.service';
import { SalaryStructureDialogComponent, type SalaryStructureDialogData } from './salary-structure-dialog.component';

type LoadState = 'loading' | 'ready' | 'error';

/**
 * An employee's pay: what they are on now, what they were on before, and the
 * trail of revisions between (spec §21–22).
 *
 * Nothing here is editable. A change of pay opens the structure dialog, which
 * writes a new structure — the rows on this screen are historical record.
 */
@Component({
  selector: 'app-salary-tab',
  imports: [DatePipe, MatIconModule, MatProgressSpinnerModule, MoneyPipe, StatusChipComponent],
  templateUrl: './salary-tab.component.html',
})
export class SalaryTabComponent implements OnInit {
  readonly employeeId = input.required<string>();
  readonly employeeName = input.required<string>();

  private readonly service = inject(SalaryStructureService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly permissions = inject(PermissionService);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly history = signal<SalaryHistory | null>(null);

  /** Lines of whichever structure is expanded, keyed so a reopen is free. */
  protected readonly expandedId = signal<string | null>(null);
  protected readonly expandedItems = signal<Record<string, ResolvedStructureItem[]>>({});
  protected readonly expanding = signal(false);

  protected readonly canManage = computed(() => this.permissions.has(PERMISSIONS.SALARY_STRUCTURE_MANAGE));

  protected readonly current = computed(() => this.history()?.structures.find((s) => s.status === 'ACTIVE') ?? null);
  protected readonly past = computed(() => this.history()?.structures.filter((s) => s.status !== 'ACTIVE') ?? []);
  protected readonly revisions = computed(() => this.history()?.revisions ?? []);

  /** Annual CTC, since that is the figure an offer or an increment is quoted in. */
  protected readonly annualCtc = computed(() => Number(this.current()?.ctc ?? 0) * 12);

  // Not the constructor: the required inputs are not bound until after it runs.
  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.service.history(this.employeeId()).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.history.set(res.data);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected toggle(structure: SalaryStructure): void {
    if (this.expandedId() === structure.id) {
      this.expandedId.set(null);
      return;
    }
    this.expandedId.set(structure.id);
    if (this.expandedItems()[structure.id]) return;

    this.expanding.set(true);
    this.service.get(structure.id).subscribe({
      next: (res) => {
        this.expanding.set(false);
        if (!res.success) {
          this.toast.error(res.error.message);
          return;
        }
        const detail: SalaryStructureDetail = res.data;
        this.expandedItems.update((map) => ({ ...map, [structure.id]: detail.items }));
      },
      error: (err: unknown) => {
        this.expanding.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  /**
   * How payroll will treat this line, as a single sentence.
   *
   * Joined here rather than in the template so the separators fall between the
   * flags that are actually set — a template that prefixes each one produces a
   * leading "· " whenever the first flag is off.
   */
  protected treatmentOf(item: ResolvedStructureItem): string {
    const flags: string[] = [];
    if (item.isEmployerContribution) flags.push('employer cost');
    if (item.partOfPfWages) flags.push('PF wages');
    if (item.partOfEsiWages) flags.push('ESI wages');
    if (!item.proRataOnLop) flags.push('not pro-rated on LOP');
    return flags.join(' · ') || '—';
  }

  protected itemsFor(structureId: string): ResolvedStructureItem[] {
    return this.expandedItems()[structureId] ?? [];
  }

  protected openDialog(): void {
    const data: SalaryStructureDialogData = {
      employeeId: this.employeeId(),
      employeeName: this.employeeName(),
      current: this.current(),
    };
    this.dialog
      .open(SalaryStructureDialogComponent, { data, width: '900px', maxWidth: '96vw', autoFocus: false })
      .afterClosed()
      .subscribe((saved?: SalaryStructure) => {
        if (!saved) return;
        this.toast.success(
          saved.revisionNumber
            ? `Salary revised — ${saved.revisionNumber}, effective ${saved.effectiveFrom}`
            : `Salary structure set, effective ${saved.effectiveFrom}`,
        );
        // Reloaded rather than patched in: the save also closed the previous
        // structure, and that row has to come back from the server.
        this.load();
      });
  }
}
