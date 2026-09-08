import { Component, Input, signal } from '@angular/core';

/**
 * The SAARC Cases mark — the company's own logo asset, served from
 * `public/saarc-logo.png` rather than hotlinked from saarccases.com so the app
 * keeps working if that site is down or moves the file.
 *
 * The source asset is a small (50×47) raster, so it is only ever rendered at
 * or below its natural size; a light backing plate keeps the red mark legible
 * on the dark app bar as well as on a white login page.
 */
@Component({
  selector: 'app-brand-logo',
  template: `
    <img
      src="saarc-logo.png"
      [attr.width]="size()"
      [attr.height]="size()"
      [attr.alt]="label ? 'SAARC Cases' : ''"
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
        border-radius: 50%;
        background: rgba(255, 255, 255, 0.95);
        padding: 1px;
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
   * Kept for API compatibility with the previous inline-SVG mark, which tinted
   * its ring from the theme accent. A raster logo has fixed brand colours, so
   * this input no longer affects rendering.
   */
  @Input() accentColor?: string;

  /** Set false for a purely decorative instance sitting next to the wordmark. */
  @Input() label = true;

  protected readonly size = signal(28);
}
