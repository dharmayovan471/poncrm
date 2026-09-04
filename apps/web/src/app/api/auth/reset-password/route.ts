import type { NextRequest } from 'next/server';
import { resetPasswordSchema } from '@pon/shared';
import { resetPassword } from '@/server/services/auth.service';
import { ok, withErrorHandling } from '@/lib/http';

export const POST = withErrorHandling(async (req: NextRequest) => {
  const body = resetPasswordSchema.parse(await req.json());
  await resetPassword(body.token, body.password);
  return ok({ message: 'Password updated. You can now log in with your new password.' });
});
