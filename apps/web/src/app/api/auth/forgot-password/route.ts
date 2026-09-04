import type { NextRequest } from 'next/server';
import { forgotPasswordSchema } from '@pon/shared';
import { requestPasswordReset } from '@/server/services/auth.service';
import { ok, withErrorHandling } from '@/lib/http';

export const POST = withErrorHandling(async (req: NextRequest) => {
  const body = forgotPasswordSchema.parse(await req.json());
  await requestPasswordReset(body.email);
  // Always the same response, whether or not the email exists.
  return ok({ message: 'If that email is registered, a reset link has been sent.' });
});
