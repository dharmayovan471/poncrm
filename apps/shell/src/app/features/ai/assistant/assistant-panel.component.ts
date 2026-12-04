import { Component, computed, inject, signal, viewChild, type ElementRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { AssistantService, type AssistantAnswer, type AssistantSuggestion } from '../services/assistant.service';

interface ChatTurn {
  from: 'user' | 'assistant';
  text: string;
  answer?: AssistantAnswer;
}

/**
 * The CRM assistant: a docked panel that answers questions from this tenant's
 * own data.
 *
 * It has no model behind it. Every answer comes from a fixed set of server-side
 * queries, which is why it can state its source under each reply and why it says
 * "I don't know how to answer that" instead of guessing. That honesty is the
 * point — a confident wrong number about someone's pipeline is worse than no
 * answer at all.
 */
@Component({
  selector: 'app-assistant-panel',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatTooltipModule, RouterLink],
  template: `
    @if (canUse()) {
      @if (!open()) {
        <button
          type="button"
          class="assistant-fab"
          matTooltip="Ask about your CRM data"
          aria-label="Open the CRM assistant"
          (click)="toggle()"
        >
          <mat-icon>forum</mat-icon>
        </button>
      } @else {
        <section class="assistant-panel" role="dialog" aria-label="CRM assistant">
          <header class="assistant-head">
            <div class="flex items-center gap-2">
              <mat-icon class="text-[color:var(--app-accent)]">forum</mat-icon>
              <div>
                <h2 class="text-sm font-semibold leading-tight">Ask SkyThings</h2>
                <p class="text-[11px] opacity-70">Answers from your own records</p>
              </div>
            </div>
            <button mat-icon-button type="button" aria-label="Close the assistant" (click)="toggle()">
              <mat-icon>close</mat-icon>
            </button>
          </header>

          <div class="assistant-body" #scroller>
            @if (turns().length === 0) {
              <p class="text-xs opacity-70">Try one of these:</p>
              <div class="mt-2 flex flex-wrap gap-1.5">
                @for (s of suggestions(); track s.tool) {
                  <button type="button" class="assistant-chip" (click)="askFrom(s.example)">{{ s.example }}</button>
                }
              </div>
            }

            @for (turn of turns(); track $index) {
              @if (turn.from === 'user') {
                <div class="assistant-turn-user">{{ turn.text }}</div>
              } @else {
                <div class="assistant-turn-bot">
                  <p>{{ turn.text }}</p>

                  @if (turn.answer?.rows?.length) {
                    <ul class="mt-2 space-y-1">
                      @for (row of turn.answer!.rows!; track row.label + ($index + '')) {
                        <li class="assistant-row">
                          @if (row.href) {
                            <a [routerLink]="row.href" class="font-medium hover:underline" (click)="toggle()">{{ row.label }}</a>
                          } @else {
                            <span class="font-medium">{{ row.label }}</span>
                          }
                          @if (row.value) {
                            <span class="opacity-70">{{ row.value }}</span>
                          }
                        </li>
                      }
                    </ul>
                  }

                  <!-- Every answer names where its numbers came from. -->
                  @if (turn.answer?.source) {
                    <p class="mt-2 text-[11px] opacity-60">Source: {{ turn.answer!.source }}</p>
                  }

                  @if (turn.answer?.suggestions?.length) {
                    <div class="mt-2 flex flex-wrap gap-1.5">
                      @for (s of turn.answer!.suggestions!; track s) {
                        <button type="button" class="assistant-chip" (click)="askFrom(s)">{{ s }}</button>
                      }
                    </div>
                  }
                </div>
              }
            }

            @if (busy()) {
              <div class="assistant-turn-bot opacity-70">Looking that up…</div>
            }
          </div>

          <form class="assistant-foot" (ngSubmit)="submit()">
            <input
              type="text"
              [(ngModel)]="draft"
              name="question"
              maxlength="300"
              autocomplete="off"
              placeholder="Ask about leads, deals or pipeline…"
              aria-label="Your question"
            />
            <button mat-icon-button type="submit" [disabled]="busy() || !draft.trim()" aria-label="Send">
              <mat-icon>send</mat-icon>
            </button>
          </form>
        </section>
      }
    }
  `,
  styles: [
    `
      :host {
        position: fixed;
        right: 1.25rem;
        bottom: 1.25rem;
        z-index: 900;
      }

      .assistant-fab {
        display: grid;
        place-items: center;
        width: 3.25rem;
        height: 3.25rem;
        border-radius: 999px;
        background: var(--app-accent);
        color: #fff;
        box-shadow: 0 10px 24px -8px color-mix(in oklab, var(--app-accent) 60%, transparent);
        transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
      }
      .assistant-fab:hover {
        transform: translateY(-2px) scale(1.04);
      }

      .assistant-panel {
        display: flex;
        flex-direction: column;
        width: min(24rem, calc(100vw - 2.5rem));
        height: min(32rem, calc(100vh - 6rem));
        border-radius: var(--app-radius);
        border: 1px solid var(--app-card-border);
        background: var(--color-surface);
        color: var(--color-on-surface);
        box-shadow: 0 24px 48px -20px rgb(15 23 42 / 0.45);
        overflow: hidden;
      }

      .assistant-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        padding: 0.75rem 0.5rem 0.75rem 0.875rem;
        border-bottom: 1px solid var(--app-card-border);
      }

      .assistant-body {
        flex: 1;
        overflow-y: auto;
        padding: 0.875rem;
        display: flex;
        flex-direction: column;
        gap: 0.625rem;
        font-size: 0.8125rem;
      }

      .assistant-turn-user {
        align-self: flex-end;
        max-width: 85%;
        padding: 0.5rem 0.75rem;
        border-radius: 0.875rem 0.875rem 0.25rem 0.875rem;
        background: var(--app-accent);
        color: #fff;
      }

      .assistant-turn-bot {
        align-self: flex-start;
        max-width: 92%;
        padding: 0.5rem 0.75rem;
        border-radius: 0.875rem 0.875rem 0.875rem 0.25rem;
        background: var(--color-surface-variant);
      }

      .assistant-row {
        display: flex;
        justify-content: space-between;
        gap: 0.75rem;
        padding: 0.25rem 0;
        border-top: 1px solid color-mix(in oklab, currentColor 12%, transparent);
      }

      .assistant-chip {
        padding: 0.25rem 0.5rem;
        border-radius: 999px;
        border: 1px solid var(--app-card-border);
        font-size: 0.6875rem;
        transition: border-color 0.15s ease;
      }
      .assistant-chip:hover {
        border-color: var(--app-accent);
      }

      .assistant-foot {
        display: flex;
        align-items: center;
        gap: 0.25rem;
        padding: 0.5rem;
        border-top: 1px solid var(--app-card-border);
      }
      .assistant-foot input {
        flex: 1;
        padding: 0.5rem 0.625rem;
        border-radius: 0.5rem;
        border: 1px solid var(--app-card-border);
        background: transparent;
        color: inherit;
        font-size: 0.8125rem;
      }
      .assistant-foot input:focus {
        outline: 2px solid color-mix(in oklab, var(--app-accent) 45%, transparent);
        outline-offset: 1px;
      }

      @media (prefers-reduced-motion: reduce) {
        .assistant-fab {
          transition: none;
        }
      }
    `,
  ],
})
export class AssistantPanelComponent {
  private readonly assistant = inject(AssistantService);
  private readonly permissions = inject(PermissionService);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  protected readonly canUse = computed(() => this.permissions.has(PERMISSIONS.ASSISTANT_USE));
  protected readonly open = signal(false);
  protected readonly busy = signal(false);
  protected readonly turns = signal<ChatTurn[]>([]);
  protected readonly suggestions = signal<AssistantSuggestion[]>([]);
  protected draft = '';

  protected toggle(): void {
    const next = !this.open();
    this.open.set(next);
    if (next && this.suggestions().length === 0) {
      this.assistant.suggestions().subscribe({
        next: (res) => { if (res.success) this.suggestions.set(res.data); },
        error: () => undefined,
      });
    }
  }

  protected askFrom(question: string): void {
    this.draft = question;
    this.submit();
  }

  protected submit(): void {
    const question = this.draft.trim();
    if (!question || this.busy()) return;

    this.turns.update((t) => [...t, { from: 'user', text: question }]);
    this.draft = '';
    this.busy.set(true);
    this.scrollToEnd();

    this.assistant.ask(question).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.turns.update((t) => [...t, { from: 'assistant', text: res.data.answer, answer: res.data }]);
        } else {
          this.turns.update((t) => [...t, { from: 'assistant', text: res.error.message }]);
        }
        this.scrollToEnd();
      },
      error: (err: unknown) => {
        this.busy.set(false);
        // A failure is reported as a failure, never as an empty answer that
        // could be mistaken for "there is no data".
        this.turns.update((t) => [...t, { from: 'assistant', text: extractApiError(err).message }]);
        this.scrollToEnd();
      },
    });
  }

  private scrollToEnd(): void {
    queueMicrotask(() => {
      const el = this.scroller()?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }
}
