import { NextResponse } from 'next/server';
import type { ZodError } from 'zod';
import type { ApiResponse } from '@pon/shared';

export function ok<T>(data: T, init?: number | ResponseInit): NextResponse<ApiResponse<T>> {
  return NextResponse.json({ success: true, data }, typeof init === 'number' ? { status: init } : init);
}

export class HttpError extends Error {
  constructor(
    public status: number,
    public publicMessage: string,
    public code?: string,
  ) {
    super(publicMessage);
  }
}

export class UnauthorizedError extends HttpError {
  constructor(message = 'Authentication required') {
    super(401, message, 'UNAUTHORIZED');
  }
}

export class ForbiddenError extends HttpError {
  constructor(permission?: string) {
    super(403, 'You do not have permission to perform this action', 'FORBIDDEN');
    this.name = permission ?? 'FORBIDDEN';
  }
}

export class NotFoundError extends HttpError {
  constructor(entity = 'Resource') {
    super(404, `${entity} not found`, 'NOT_FOUND');
  }
}

export class ConflictError extends HttpError {
  constructor(message: string) {
    super(409, message, 'CONFLICT');
  }
}

/**
 * Wraps a route handler so any thrown error becomes a safe, generic JSON
 * response. Real error details are logged server-side only — never leaked
 * to the client (stack traces, DB errors, internal messages).
 */
export function withErrorHandling<A extends unknown[]>(handler: (...args: A) => Promise<NextResponse>) {
  return async (...args: A): Promise<NextResponse> => {
    try {
      return await handler(...args);
    } catch (error) {
      if (error && typeof error === 'object' && 'issues' in error) {
        const zodError = error as ZodError;
        return NextResponse.json(
          {
            success: false,
            error: {
              message: 'Validation failed',
              code: 'VALIDATION_ERROR',
              fieldErrors: zodError.flatten().fieldErrors as Record<string, string[]>,
            },
          },
          { status: 422 },
        );
      }
      if (error instanceof HttpError) {
        return NextResponse.json(
          { success: false, error: { message: error.publicMessage, code: error.code } },
          { status: error.status },
        );
      }
      // 22P02 — a malformed uuid in the path. No row can bear that id, so this
      // is a 404 about the resource, not a 500 about the server.
      if (sqlState(error) === '22P02') {
        return NextResponse.json(
          { success: false, error: { message: 'Resource not found', code: 'NOT_FOUND' } },
          { status: 404 },
        );
      }

      console.error('[unhandled_api_error]', error);
      return NextResponse.json(
        { success: false, error: { message: 'An unexpected error occurred', code: 'INTERNAL_ERROR' } },
        { status: 500 },
      );
    }
  };
}

/**
 * Postgres SQLSTATE for the thrown error, if any.
 *
 * Drizzle wraps driver errors, so the code sits somewhere down the `.cause`
 * chain rather than on the error that was thrown.
 */
function sqlState(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string') return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/**
 * True when the error is a Postgres unique-constraint violation (23505).
 *
 * Sits here beside `sqlState` so a service can turn a race-lost insert into a
 * 409 without each one re-deriving how to dig a SQLSTATE out of a wrapped
 * Drizzle error.
 */
export function isUniqueViolation(error: unknown): boolean {
  return sqlState(error) === '23505';
}

/** True when the error is a Postgres foreign-key violation (23503) — e.g. a reference to an id that does not exist or belongs to another tenant. */
export function isForeignKeyViolation(error: unknown): boolean {
  return sqlState(error) === '23503';
}
