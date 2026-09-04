import { NextResponse, type NextRequest } from 'next/server';
import { tenantLoginSchema } from '@pon/shared';
import { tenantLogin } from '@/server/services/auth.service';
import { getClientIp } from '@/server/middleware/with-auth';
import { ok, withErrorHandling } from '@/lib/http';
import { setSessionCookies } from '@/lib/session-cookies';

export const POST = withErrorHandling(async (req: NextRequest) => {
  const body = tenantLoginSchema.parse(await req.json());
  const ip = getClientIp(req);
  const userAgent = req.headers.get('user-agent') ?? '';

  const { accessToken, refreshToken, user, tenant } = await tenantLogin(body.tenantCode, body.email, body.password, ip, userAgent);

  const res = ok({ user, tenant }) as NextResponse;
  setSessionCookies(res, { accessToken, refreshToken });
  return res;
});
