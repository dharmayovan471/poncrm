import { Component, DestroyRef, ElementRef, HostListener, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { Subject, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, map, switchMap } from 'rxjs/operators';

import type { Employee } from '../../../features/hrms/models/employee.models';
import { EmployeeService } from '../../../features/hrms/services/employee.service';

const MIN_SEARCH_LENGTH = 2;
const MAX_RESULTS = 15;
const DEBOUNCE_MS = 300;

/**
 * Server-side, debounced Employee picker — the reusable replacement for a
 * plain `<select>` of employees anywhere in HRMS (reporting manager, bulk
 * "assign manager", approvals, etc.). Tenants can have hundreds of
 * employees, so this never loads the full list; it only fetches the
 * up-to-{@link MAX_RESULTS} rows matching what's typed, searching employee
 * code, name, mobile and email at once. Mirrors `CustomerSearchComponent`.
 */
@Component({
  selector: 'app-employee-search',
  imports: [MatIconModule],
  template: `
    <div class="employee-search">
      @if (current(); as e) {
        <div class="employee-search-selected">
          <div class="employee-search-selected-info">
            <span class="employee-search-code">{{ e.employeeCode }}</span>
            <span class="employee-search-name">{{ e.displayName || e.firstName }}</span>
          </div>
          <button type="button" class="btn-tertiary btn-sm" (click)="clear()">Change</button>
        </div>
      } @else {
        <div class="employee-search-input-wrap">
          <mat-icon class="employee-search-icon">search</mat-icon>
          <input
            type="text"
            class="form-input employee-search-input"
            [placeholder]="placeholder()"
            [value]="term()"
            (input)="onInput($any($event.target).value)"
            (focus)="open.set(true)"
          />
          @if (open()) {
            <div class="employee-search-panel">
              @if (loading()) {
                <p class="employee-search-hint">Searching…</p>
              } @else if (term().trim().length < MIN_SEARCH_LENGTH) {
                <p class="employee-search-hint">Type at least {{ MIN_SEARCH_LENGTH }} characters to search.</p>
              } @else if (results().length === 0) {
                <p class="employee-search-hint">No employees found.</p>
              } @else {
                @for (r of results(); track r.id) {
                  <button type="button" class="employee-search-option" (click)="select(r)">
                    <span class="employee-search-code">{{ r.employeeCode }}</span>
                    <span class="employee-search-name">{{ r.displayName || r.firstName }}</span>
                  </button>
                }
              }
            </div>
          }
        </div>
      }
    </div>
  `,
  styleUrl: './employee-search.component.scss',
})
export class EmployeeSearchComponent {
  private readonly elementRef = inject(ElementRef);
  private readonly employeeService = inject(EmployeeService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchTerms = new Subject<string>();

  protected readonly MIN_SEARCH_LENGTH = MIN_SEARCH_LENGTH;

  /** The currently-selected employee id, or null/empty for none. Set this from the caller's model on load (edit mode). */
  readonly employeeId = input<string | null>(null);
  /** Optional preloaded employee to render immediately, avoiding a round trip just to show what's already chosen. */
  readonly selectedEmployee = input<Employee | null>(null);
  readonly placeholder = input('Search Employee No / Name / Mobile / Email');
  /** Excludes this id from results — used when picking a manager for this same employee. */
  readonly excludeId = input<string | null>(null);

  readonly employeeIdChange = output<string | null>();
  readonly employeeSelected = output<Employee | null>();

  protected readonly term = signal('');
  protected readonly results = signal<Employee[]>([]);
  protected readonly loading = signal(false);
  protected readonly open = signal(false);
  protected readonly current = signal<Employee | null>(null);

  constructor() {
    effect(() => {
      const preload = this.selectedEmployee();
      if (preload) this.current.set(preload);
    });

    this.searchTerms
      .pipe(
        debounceTime(DEBOUNCE_MS),
        distinctUntilChanged(),
        switchMap((term) => {
          const trimmed = term.trim();
          if (trimmed.length < MIN_SEARCH_LENGTH) return of<Employee[]>([]);
          this.loading.set(true);
          return this.employeeService.list({ search: trimmed, pageSize: MAX_RESULTS }).pipe(
            map((res) => (res.success ? res.data.items.filter((e) => e.id !== this.excludeId()) : [])),
            catchError(() => of<Employee[]>([])),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((items) => {
        this.results.set(items);
        this.loading.set(false);
      });
  }

  protected onInput(value: string): void {
    this.term.set(value);
    this.open.set(true);
    this.searchTerms.next(value);
  }

  protected select(employee: Employee): void {
    this.current.set(employee);
    this.open.set(false);
    this.term.set('');
    this.results.set([]);
    this.employeeIdChange.emit(employee.id);
    this.employeeSelected.emit(employee);
  }

  protected clear(): void {
    this.current.set(null);
    this.term.set('');
    this.results.set([]);
    this.employeeIdChange.emit(null);
    this.employeeSelected.emit(null);
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(event: MouseEvent): void {
    if (this.open() && !this.elementRef.nativeElement.contains(event.target)) this.open.set(false);
  }
}
