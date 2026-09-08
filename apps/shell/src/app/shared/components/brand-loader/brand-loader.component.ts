import { Component, Input, signal } from '@angular/core';

/**
 * The SAARC Cases loading mark: two counter-rotating gears, echoing the
 * company's own gears-and-lightbulb graphic.
 *
 * Drawn from primitives (a body circle, eight teeth, a hub) rather than a
 * raster so it stays crisp at any size and takes its colour from the live
 * theme accent. The two gears turn in opposite directions at a 3:2 speed
 * ratio, which is what makes them read as meshed rather than as two spinners
 * that happen to sit next to each other.
 */
@Component({
  selector: 'app-brand-loader',
  template: `
    <div class="loader" [style.--gear-size.px]="size()">
      <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 48 48" fill="none" role="img" [attr.aria-label]="message || 'Loading'">
        <!-- Large gear -->
        <g class="gear gear-lg" style="transform-origin: 18px 20px">
          <g transform="translate(18 20)">
            @for (angle of teeth; track angle) {
              <rect x="-1.9" y="-13.4" width="3.8" height="5" rx="1.1" [attr.transform]="'rotate(' + angle + ')'" fill="currentColor" />
            }
            <circle r="9.4" fill="currentColor" />
            <circle r="3.6" class="hub" />
          </g>
        </g>

        <!-- Small gear, meshed at the lower right -->
        <g class="gear gear-sm" style="transform-origin: 34px 32px">
          <g transform="translate(34 32)">
            @for (angle of teeth; track angle) {
              <rect x="-1.4" y="-9.2" width="2.8" height="3.6" rx="0.8" [attr.transform]="'rotate(' + angle + ')'" fill="currentColor" />
            }
            <circle r="6.2" fill="currentColor" />
            <circle r="2.4" class="hub" />
          </g>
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
        color: var(--app-accent, #ef4444);
      }

      /* The hub punches a hole through the tooth colour so the gear reads as a
         ring, whatever surface it sits on. */
      .hub {
        fill: var(--app-surface, #ffffff);
      }

      .gear {
        animation: gear-turn 2.4s linear infinite;
      }

      /* Counter-rotation, faster on the smaller gear — the ratio of the two
         radii, so the teeth appear to stay meshed. */
      .gear-sm {
        animation-name: gear-turn-reverse;
        animation-duration: 1.6s;
      }

      .loader-message {
        font-size: 0.8125rem;
        color: #64748b;
      }

      @keyframes gear-turn {
        to {
          transform: rotate(360deg);
        }
      }

      @keyframes gear-turn-reverse {
        to {
          transform: rotate(-360deg);
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .gear {
          animation-duration: 6s;
        }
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

  /** Optional caption rendered under the gears. */
  @Input() message = '';

  protected readonly size = signal(48);
  protected readonly teeth = [0, 45, 90, 135, 180, 225, 270, 315];
}
