import { Component, Input, signal } from '@angular/core';

/**
 * The SkyThings mark: a cloud circled by an orbit with a satellite on it,
 * served from `public/skythings-logo.svg`.
 *
 * The asset is a vector with its own rounded sky-blue tile, so it stays crisp
 * at any size and reads on both the dark app bar and a white login page
 * without a backing plate.
 */
@Component({
  selector: 'app-brand-logo',
  template: `
    <img
      src="skythings-logo.svg"
      [attr.width]="size()"
      [attr.height]="size()"
      [attr.alt]="label ? 'SkyThings' : ''"
      [attr.aria-hidden]="label ? null : 'true'"
      [style.width.px]="size()"
      [style.height.px]="size()"
    />
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        flex-shrink: 0;
        line-height: 0;
      }

      img {
        object-fit: contain;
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
   * Kept for API compatibility with the earlier inline-SVG mark, which tinted
   * itself from the theme accent. The logo asset has fixed brand colours, so
   * this input no longer affects rendering.
   */
  @Input() accentColor?: string;

  /** Set false for a purely decorative instance sitting next to the wordmark. */
  @Input() label = true;

  protected readonly size = signal(28);
}
