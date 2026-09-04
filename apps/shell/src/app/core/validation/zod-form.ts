import type { AbstractControl, FormGroup } from '@angular/forms';
import type { ZodType } from 'zod';

/** Same field-error shape the API returns in `ApiResponse` failures (`error.fieldErrors`). */
export type FieldErrors = Record<string, string[]>;

export type ZodValidateResult<T> = { success: true; data: T } | { success: false; fieldErrors: FieldErrors };

/**
 * Client-side pre-submit validation using the *exact same* Zod schema the
 * backend enforces (imported from `@pon/shared`). This is the actual point
 * of pulling the shared schemas into Angular - not just for the inferred
 * TS types, but to fail fast in the browser with the same rules and the same
 * field-error shape the server would return.
 */
export function zodValidate<T>(schema: ZodType<T>, value: unknown): ZodValidateResult<T> {
  const result = schema.safeParse(value);
  if (result.success) {
    return { success: true, data: result.data };
  }
  return { success: false, fieldErrors: result.error.flatten().fieldErrors as FieldErrors };
}

/**
 * Applies a `fieldErrors` map (from either `zodValidate` or a 4xx API
 * response) onto a `FormGroup`'s controls as a `serverError` validation
 * error, and clears any stale `serverError`s left over from a previous
 * attempt. Pass `undefined` to just clear.
 */
export function applyZodErrors(form: FormGroup, fieldErrors: FieldErrors | undefined): void {
  for (const name of Object.keys(form.controls)) {
    const control = form.get(name);
    if (control) {
      clearServerError(control);
    }
  }

  if (!fieldErrors) return;

  for (const [field, messages] of Object.entries(fieldErrors)) {
    const control = form.get(field);
    if (!control || messages.length === 0) continue;
    control.setErrors({ ...control.errors, serverError: messages[0] });
    control.markAsTouched();
  }
}

function clearServerError(control: AbstractControl): void {
  const errors = control.errors;
  if (!errors || !('serverError' in errors)) return;
  const rest = { ...errors };
  delete rest['serverError'];
  control.setErrors(Object.keys(rest).length > 0 ? rest : null);
}

/**
 * Resolves the single message to display for a control, establishing one
 * reusable `<mat-error>` pattern for every form in the app:
 *
 * ```html
 * <mat-form-field>
 *   <input matInput formControlName="leadName" />
 *   @if (fieldError(form.controls.leadName); as message) {
 *     <mat-error>{{ message }}</mat-error>
 *   }
 * </mat-form-field>
 * ```
 */
export function fieldError(control: AbstractControl | null): string | null {
  if (!control || !control.errors || !(control.dirty || control.touched)) return null;
  const errors = control.errors;
  if (typeof errors['serverError'] === 'string') return errors['serverError'] as string;
  if (errors['required']) return 'This field is required.';
  if (errors['email']) return 'Enter a valid email address.';
  if (errors['maxlength']) {
    const requiredLength = (errors['maxlength'] as { requiredLength: number }).requiredLength;
    return `Too long (max ${requiredLength} characters).`;
  }
  if (errors['min']) return 'Value is too low.';
  return 'Invalid value.';
}
