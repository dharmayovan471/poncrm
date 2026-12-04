import { Component, Input, signal } from '@angular/core';

/**
 * Loading mark: the SkyThings "S" turning gently, with an optional caption.
 * Uses the same transparent asset as the app bar (`public/skythings-mark.png`).
 */
@Component({
  selector: 'app-brand-loader',
  template: `
    <div class="loader" role="status" [attr.aria-label]="message || 'Loading'">
      <img src="skythings-mark.png" alt="" [style.width.px]="size()" [style.height.px]="size()" class="mark" />
      @if (message) {
        <span class="loader-message">{{ message }}</span>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
      }

      .loader {
        display: inline-flex;
        flex-direction: column;
        align-items: center;
        gap: 0.75rem;
      }

      .mark {
        object-fit: contain;
        animation: mark-spin 1.6s cubic-bezier(0.45, 0, 0.55, 1) infinite;
      }

      @keyframes mark-spin {
        0% { transform: rotate(0deg) scale(1); }
        50% { transform: rotate(180deg) scale(0.92); }
        100% { transform: rotate(360deg) scale(1); }
      }

      @media (prefers-reduced-motion: reduce) {
        .mark { animation: none; }
      }

      .loader-message {
        font-size: 0.8125rem;
        color: #64748b;
      }
    `,
  ],
})
export class BrandLoaderComponent {
  /** Pixel size of the square mark. 32 suits an inline row, 64+ a full-screen wait. */
  @Input() set size$(value: number) {
    this.size.set(value);
  }

  @Input() set pixelSize(value: number) {
    this.size.set(value);
  }

  /** Optional caption rendered under the mark. */
  @Input() message = '';

  protected readonly size = signal(48);
}
