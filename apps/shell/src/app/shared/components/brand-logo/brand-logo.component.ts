import { Component, Input, signal } from '@angular/core';

/**
 * The SkyThinks mark (the "S" with its orbit), served from
 * `public/skythinks-ai-mark.png`, on a small white tile.
 */
@Component({
  selector: 'app-brand-logo',
  template: `
    <span class="tile" [style.width.px]="size()" [style.height.px]="size()">
      <img
        src="skythinks-ai-mark.png"
        [attr.alt]="label ? 'SkyThinks' : ''"
        [attr.aria-hidden]="label ? null : 'true'"
      />
    </span>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        flex-shrink: 0;
        line-height: 0;
      }

      /* A white tile keeps the mark's own colours true on any app-bar theme. */
      .tile {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 0.5rem;
        background: #fff;
        box-shadow: 0 1px 2px rgb(15 23 42 / 0.18);
      }

      img {
        width: 84%;
        height: 84%;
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
