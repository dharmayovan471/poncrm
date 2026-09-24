import { Directive, ElementRef, HostListener, inject } from '@angular/core';
import { NgControl } from '@angular/forms';

/**
 * Control/id/name substrings that mean casing is meaningful (codes, credentials,
 * system-generated numbers) — these opt out of auto-capitalization automatically
 * so callers don't have to annotate every field by hand. `appNoAutoCapitalize`
 * remains as an explicit escape hatch for anything this heuristic misses.
 */
const EXCLUDED_NAME_PATTERN =
  /email|password|passwd|username|login|api[-_]?key|secret|token|website|url|sku|mpn|hsn|sac|gst|pan\b|ifsc|swift|upi|pincode|postal|zip|otp|captcha|slug|hex|(^|[a-z])code$|(^|[a-z])number$|(^|[a-z])no$/i;

/**
 * Auto-uppercases only the first character as the user types, on any plain text
 * input/textarea in the app — importing this directive is the only per-screen
 * step required. It never touches text set programmatically (patchValue, API
 * data) since it only reacts to the native `input` event, never text after the
 * first character, and skips fields whose name looks like a code/credential.
 */
@Directive({
  selector:
    'input[type=text]:not([appNoAutoCapitalize]), input:not([type]):not([appNoAutoCapitalize]), textarea:not([appNoAutoCapitalize])',
})
export class AutoCapitalizeDirective {
  private readonly elementRef = inject<ElementRef<HTMLInputElement | HTMLTextAreaElement>>(ElementRef);
  private readonly ngControl = inject(NgControl, { optional: true, self: true });

  @HostListener('input', ['$event'])
  protected onInput(event: Event): void {
    if (this.isExcludedField()) return;

    const target = event.target as HTMLInputElement | HTMLTextAreaElement;
    const value = target.value;
    if (!value) return;

    const firstChar = value.charAt(0);
    const upperFirstChar = firstChar.toUpperCase();
    if (firstChar === upperFirstChar) return;

    const selectionStart = target.selectionStart;
    const selectionEnd = target.selectionEnd;
    const nextValue = upperFirstChar + value.slice(1);

    target.value = nextValue;
    if (selectionStart !== null) target.setSelectionRange(selectionStart, selectionEnd ?? selectionStart);
    // DefaultValueAccessor's own `input` listener may run before or after this one;
    // pushing the corrected value explicitly keeps the FormControl in sync either way.
    this.ngControl?.control?.setValue(nextValue, { emitEvent: false });
  }

  private isExcludedField(): boolean {
    const element = this.elementRef.nativeElement;
    const candidates = [
      this.ngControl?.name?.toString(),
      element.getAttribute('formcontrolname'),
      element.getAttribute('id'),
      element.getAttribute('name'),
      element.getAttribute('autocomplete'),
    ];
    return candidates.some((candidate) => !!candidate && EXCLUDED_NAME_PATTERN.test(candidate));
  }
}
