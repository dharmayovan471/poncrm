import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { SETUP_MODULES, SETUP_MODULE_LABELS, type SetupModule } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { ModuleProgress } from './models/setup-master.models';
import { SetupWizardService } from './services/master-registry.service';
import { ModuleStepComponent } from './steps/module-step.component';

type StepStatus = 'not-started' | 'in-progress' | 'complete';

/**
 * The full-screen "ERP Initial Setup Center" — a single centralised
 * `/settings/setup-master` route with a left step-rail across all 10 module
 * areas, a completion bar, and a right panel hosting `ModuleStepComponent`.
 * Every step reuses existing masters/screens (see the approved plan); this
 * shell only owns navigation and the live completion/resume state.
 */
@Component({
  selector: 'app-setup-master',
  imports: [MatIconModule, BreadcrumbComponent, ModuleStepComponent],
  templateUrl: './setup-master.component.html',
})
export class SetupMasterComponent {
  private readonly wizard = inject(SetupWizardService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly modules = SETUP_MODULES;
  protected readonly moduleLabels = SETUP_MODULE_LABELS;

  protected readonly loading = signal(true);
  protected readonly overall = signal(0);
  protected readonly moduleProgress = signal<Record<string, ModuleProgress>>({});
  protected readonly activeModule = signal<SetupModule>('organization');
  protected readonly saving = signal(false);

  protected readonly activeIndex = computed(() => this.modules.indexOf(this.activeModule()));
  protected readonly isFirst = computed(() => this.activeIndex() === 0);
  protected readonly isLast = computed(() => this.activeIndex() === this.modules.length - 1);

  constructor() {
    this.loadProgress();

    // A direct link — e.g. the HRMS nav's Holidays/Salary Components entries —
    // names the module it wants opened; that always wins over resuming
    // wherever the wizard was last left.
    const requestedModule = this.route.snapshot.queryParamMap.get('module');
    const hasRequestedModule = !!requestedModule && (this.modules as readonly string[]).includes(requestedModule);
    if (hasRequestedModule) {
      this.activeModule.set(requestedModule as SetupModule);
    } else {
      this.wizard.getLastStep().subscribe((res) => {
        const step = res.success ? res.data.step : null;
        if (step && (this.modules as readonly string[]).includes(step)) {
          this.activeModule.set(step as SetupModule);
        }
      });
    }
  }

  protected statusFor(module: SetupModule): StepStatus {
    const progress = this.moduleProgress()[module];
    if (!progress || progress.configured === 0) return 'not-started';
    if (progress.percent >= 100) return 'complete';
    return 'in-progress';
  }

  protected percentFor(module: SetupModule): number {
    return this.moduleProgress()[module]?.percent ?? 0;
  }

  protected goToStep(module: SetupModule): void {
    this.activeModule.set(module);
  }

  protected back(): void {
    const idx = this.activeIndex();
    if (idx > 0) this.activeModule.set(this.modules[idx - 1]!);
  }

  protected saveAndContinue(): void {
    const module = this.activeModule();
    this.saving.set(true);
    this.wizard.setLastStep(module).subscribe({
      next: () => {
        this.saving.set(false);
        this.loadProgress();
        const idx = this.activeIndex();
        if (idx < this.modules.length - 1) this.activeModule.set(this.modules[idx + 1]!);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected finish(): void {
    this.saving.set(true);
    this.wizard.setLastStep(this.activeModule()).subscribe({
      next: () => {
        this.saving.set(false);
        this.toast.success('Setup progress saved.');
        void this.router.navigate(['/dashboard']);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  private loadProgress(): void {
    this.loading.set(true);
    this.wizard.progress().subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) {
          this.overall.set(res.data.overall);
          const byModule: Record<string, ModuleProgress> = {};
          for (const m of res.data.modules) byModule[m.module] = m;
          this.moduleProgress.set(byModule);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
