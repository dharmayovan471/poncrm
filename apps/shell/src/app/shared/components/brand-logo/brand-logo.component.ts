import { Component, Input, computed, signal } from '@angular/core';

/**
 * The SAARC Cases mark: a solid cloud with an orbiting ring.
 *
 * Deliberately built from solid shapes with no strokes thinner than ~1.5 units
 * at a 32-unit viewBox, so it survives being scaled to 24px in the nav bar and
 * printed in flat black on an invoice. `currentColor` on the cloud lets it
 * inherit whatever the surrounding text colour is, which is what makes it work
 * on the dark app bar, the light login page and a mono printout without three
 * separate assets.
 */
@Component({
  selector: 'app-brand-logo',
  template: `
    <svg
      [attr.width]="size()"
      [attr.height]="size()"
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      [attr.aria-label]="label ? 'SAARC Cases' : null"
      [attr.role]="label ? 'img' : 'presentation'"
      [attr.aria-hidden]="label ? null : 'true'"
    >
      <!-- Orbit ring. Tilted so it reads as an orbit rather than a circle,
           and drawn behind the cloud so the cloud stays the dominant shape. -->
      <ellipse
        cx="16"
        cy="19.5"
        rx="13.4"
        ry="5.6"
        transform="rotate(-14 16 19.5)"
        [attr.stroke]="accent()"
        stroke-width="1.9"
        opacity="0.9"
      />

      <!-- The cloud, one solid path so it never breaks up at small sizes. -->
      <path
        d="M10.6 18.6a4.9 4.9 0 0 1-.35-9.79A6.6 6.6 0 0 1 22.6 9.9a4.35 4.35 0 0 1-.5 8.7H10.6Z"
        fill="currentColor"
      />

      <!-- The orbiting "thing". Sits on the ring's path, in the accent colour
           so there is a single point of emphasis. -->
      <circle [attr.cx]="27.1" [attr.cy]="15.4" r="2.65" [attr.fill]="accent()" />
    </svg>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        flex-shrink: 0;
        line-height: 0;
      }
    `,
  ],
})
export class BrandLogoComponent {
  /** Pixel size of the square mark. 24–28 suits a nav bar, 40+ a login page. */
  @Input() set pixelSize(value: number) {
    this.size.set(value);
  }

  /**
   * Colour of the ring and orbiting dot. Defaults to the theme accent so the
   * mark shifts with the user's chosen colour; pass a fixed value (or
   * `currentColor`) where a single flat colour is required, e.g. print.
   */
  @Input() set accentColor(value: string) {
    this.accentInput.set(value);
  }

  /** Set false for a purely decorative instance sitting next to the wordmark. */
  @Input() label = true;

  protected readonly size = signal(28);
  private readonly accentInput = signal<string | null>(null);

  protected readonly accent = computed(() => this.accentInput() ?? 'var(--app-accent)');
}
