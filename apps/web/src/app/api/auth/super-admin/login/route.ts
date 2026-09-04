import { NextResponse, type NextRequest } from 'next/server';
import { loginSchema } from '@pon/shared';
import { superAdminLogin } from '@/server/services/auth.service';
import { getClientIp } from '@/server/middleware/with-auth';
import { ok, withErrorHandling } from '@/lib/http';
import { setSessionCookies } from '@/lib/session-cookies';

export const POST = withErrorHandling(async (req: NextRequest) => {
  const body = loginSchema.parse(await req.json());
  const ip = getClientIp(req);
  const userAgent = req.headers.get('user-agent') ?? '';

  const { accessToken, refreshToken, admin } = await superAdminLogin(body.email, body.password, ip, userAgent);

  const res = ok({ admin }) as NextResponse;
  setSessionCookies(res, { accessToken, refreshToken });
  return res;
});
