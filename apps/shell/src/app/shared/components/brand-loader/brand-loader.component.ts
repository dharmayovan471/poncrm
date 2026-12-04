import { Component, Input, signal } from '@angular/core';

let nextId = 0;

/**
 * The SkyThinks loader: the "S" mark held still in a white disc, ringed by a
 * blue-to-purple orbit with a glowing satellite that travels round it.
 * Optionally a caption, an indeterminate progress bar and the brand tagline
 * (the full-page wait uses all three; inline waits only the ring).
 */
@Component({
  selector: 'app-brand-loader',
  template: `
    <div class="loader" role="status" aria-live="polite" [attr.aria-label]="message || 'Loading'">
      <div class="orb" [style.width.px]="size()" [style.height.px]="size()">
        <svg class="orbit" viewBox="0 0 100 100" aria-hidden="true">
          <defs>
            <linearGradient [attr.id]="ringId" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0" stop-color="#a855f7" />
              <stop offset="0.55" stop-color="#2563eb" />
              <stop offset="1" stop-color="#22d3ee" />
            </linearGradient>
            <radialGradient [attr.id]="ballId" cx="0.35" cy="0.35" r="0.7">
              <stop offset="0" stop-color="#93c5fd" />
              <stop offset="0.6" stop-color="#2563eb" />
              <stop offset="1" stop-color="#1e3a8a" />
            </radialGradient>
          </defs>
          <circle class="track" cx="50" cy="50" r="44" />
          <!-- 230 of the 276.5 circumference, leaving a gap where the satellite leads. -->
          <circle class="arc" cx="50" cy="50" r="44" [attr.stroke]="'url(#' + ringId + ')'" />
          <circle class="glow" cx="71.7" cy="11.7" r="9" />
          <circle cx="71.7" cy="11.7" r="6" [attr.fill]="'url(#' + ballId + ')'" />
        </svg>
        <div class="core">
          <img src="skythinks-ai-mark.png" alt="" />
        </div>
      </div>
      @if (message) {
        <span class="caption">{{ message }}</span>
      }
      @if (bar) {
        <span class="bar" aria-hidden="true"><span></span></span>
      }
      @if (tagline) {
        <span class="tagline">{{ tagline }}</span>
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
        gap: 1rem;
      }

      .orb {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .orbit {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        overflow: visible;
        animation: orbit-turn 1.3s linear infinite;
      }

      .track {
        fill: none;
        stroke: rgb(148 163 184 / 0.18);
        stroke-width: 5;
      }

      .arc {
        fill: none;
        stroke-width: 5;
        stroke-linecap: round;
        stroke-dasharray: 230 46.5;
      }

      .glow {
        fill: #60a5fa;
        opacity: 0.35;
        filter: blur(2px);
      }

      .core {
        width: 66%;
        height: 66%;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 9999px;
        background: #fff;
        box-shadow:
          0 0 0 1px rgb(99 102 241 / 0.08),
          0 8px 24px rgb(124 58 237 / 0.18);
      }

      .core img {
        width: 68%;
        height: 68%;
        object-fit: contain;
      }

      .caption {
        font-size: 0.9375rem;
        font-weight: 600;
        letter-spacing: 0.18em;
        color: #1e1b4b;
        padding-left: 0.18em;
      }

      .bar {
        position: relative;
        width: 12rem;
        height: 0.375rem;
        overflow: hidden;
        border-radius: 9999px;
        background: rgb(148 163 184 / 0.2);
      }

      .bar span {
        position: absolute;
        inset: 0 auto 0 0;
        width: 45%;
        border-radius: 9999px;
        background: linear-gradient(90deg, #22d3ee, #2563eb, #a855f7);
        animation: bar-slide 1.4s cubic-bezier(0.65, 0, 0.35, 1) infinite;
      }

      .tagline {
        font-size: 0.75rem;
        letter-spacing: 0.14em;
        color: #64748b;
      }

      :host-context(.dark-mode) .core {
        background: #0f172a;
      }

      :host-context(.dark-mode) .caption {
        color: #e2e8f0;
      }

      @keyframes orbit-turn {
        to {
          transform: rotate(360deg);
        }
      }

      @keyframes bar-slide {
        0% {
          transform: translateX(-100%);
        }
        100% {
          transform: translateX(230%);
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .orbit {
          animation-duration: 4s;
        }
        .bar span {
          animation-duration: 3s;
        }
      }
    `,
  ],
})
export class BrandLoaderComponent {
  /** Diameter of the ring. 40–56 inline, 96+ for a full-page wait. */
  @Input() set size$(value: number) {
    this.size.set(value);
  }

  @Input() set pixelSize(value: number) {
    this.size.set(value);
  }

  /** Caption under the ring ("Loading..."). */
  @Input() message = '';
  /** Show the sliding progress bar under the caption. */
  @Input() bar = false;
  /** Optional line under everything ("Brighter Tech • Bigger Possibilities"). */
  @Input() tagline = '';

  protected readonly size = signal(56);
  /** Gradient ids must be unique per instance or two loaders on one page share (and break) them. */
  private readonly uid = ++nextId;
  protected readonly ringId = `stk-ring-${this.uid}`;
  protected readonly ballId = `stk-ball-${this.uid}`;
}
