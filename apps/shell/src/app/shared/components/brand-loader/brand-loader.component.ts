import { Component, Input, signal } from '@angular/core';

/**
 * The SkyThings loading mark: the logo's cloud, with its satellite travelling
 * round the orbit.
 *
 * Same geometry as `public/skythings-logo.svg` (64-unit grid) minus the sky
 * tile, drawn from primitives so it stays crisp at any size and takes its
 * colour from the live theme accent. The orbit and satellite are drawn before
 * the cloud, so the satellite passes behind it on the far side of the orbit.
 */
@Component({
  selector: 'app-brand-loader',
  template: `
    <div class="loader">
      <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 64 64" fill="none" role="img" [attr.aria-label]="message || 'Loading'">
        <g transform="rotate(-16 32 40)">
          <ellipse class="orbit" cx="32" cy="40" rx="25" ry="9" stroke="currentColor" stroke-width="3" />
          <circle r="4.2" fill="currentColor">
            <animateMotion dur="1.8s" repeatCount="indefinite" path="M57 40 A25 9 0 1 0 7 40 A25 9 0 1 0 57 40" />
          </circle>
        </g>

        <g fill="currentColor">
          <circle cx="23" cy="38" r="8" />
          <circle cx="33" cy="31" r="11" />
          <circle cx="43" cy="37" r="8.5" />
          <rect x="23" y="37" width="20" height="9" />
        </g>
      </svg>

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
        color: var(--app-accent, #0ea5e9);
      }

      .orbit {
        opacity: 0.3;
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
