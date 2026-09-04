import { HttpErrorResponse } from '@angular/common/http';
import type { ApiFailure } from '@pon/shared';

/** Shape of a normalized API error, regardless of whether it came from a 4xx JSON body or a network failure. */
export interface ApiErrorInfo {
  message: string;
  code?: string;
  fieldErrors?: Record<string, string[]>;
  status?: number;
}

function isApiFailureBody(body: unknown): body is ApiFailure {
  return (
    !!body &&
    typeof body === 'object' &&
    (body as { success?: unknown }).success === false &&
    typeof (body as { error?: unknown }).error === 'object'
  );
}

/**
 * Normalizes any error thrown by an `ApiService` call into a single shape.
 * Prefers the structured `{ success: false, error: { message, fieldErrors } }`
 * body the API always sends for handled failures (400/403/404/409/...); falls
 * back to the transport-level message for network errors or unexpected
 * non-JSON error bodies.
 */
export function extractApiError(err: unknown, fallback = 'Something went wrong. Please try again.'): ApiErrorInfo {
  if (err instanceof HttpErrorResponse) {
    if (isApiFailureBody(err.error)) {
      return {
        message: err.error.error.message,
        code: err.error.error.code,
        fieldErrors: err.error.error.fieldErrors,
        status: err.status,
      };
    }
    return { message: err.message || fallback, status: err.status };
  }
  return { message: fallback };
}
