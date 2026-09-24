import type { AbstractControl, AsyncValidatorFn, ValidationErrors } from '@angular/forms';
import { of, type Observable } from 'rxjs';
import { catchError, debounceTime, map, switchMap } from 'rxjs/operators';
import type { ApiResponse } from '@pon/shared';

/**
 * Live "does this manually-typed number already exist?" check for the Lead/
 * Opportunity/Customer Add & Edit screens — debounced so it doesn't fire on
 * every keystroke, and silently passes on a network error rather than
 * blocking the user from saving (the real, authoritative check is the DB's
 * own unique index at save time; this is a convenience check only).
 *
 * A blank value is always valid here — "required" is a separate, ordinary
 * sync validator, kept independent so the two error states never conflict.
 *
 * `entityLabel` names the field in the message shown ("Lead number",
 * "Opportunity number", "Customer code"), matching each screen's own
 * terminology.
 */
export function uniqueNumberValidator(
  check: (value: string) => Observable<ApiResponse<{ available: boolean }>>,
  entityLabel: string,
): AsyncValidatorFn {
  return (control: AbstractControl): Observable<ValidationErrors | null> => {
    const value = (control.value ?? '').toString().trim();
    if (!value) return of(null);

    return of(value).pipe(
      debounceTime(400),
      switchMap((v) => check(v)),
      map((res) =>
        res.success && !res.data.available
          ? { duplicateNumber: `${entityLabel} already exists. Please enter a different number.` }
          : null,
      ),
      catchError(() => of(null)),
    );
  };
}
