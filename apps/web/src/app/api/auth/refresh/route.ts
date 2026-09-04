import { NextResponse, type NextRequest } from 'next/server';
import { refreshSession } from '@/server/services/auth.service';
import { getClientIp } from '@/server/middleware/with-auth';
import { REFRESH_TOKEN_COOKIE } from '@/server/auth/cookies';
import { ok, UnauthorizedError, withErrorHandling } from '@/lib/http';
import { clearSessionCookies, setSessionCookies } from '@/lib/session-cookies';

export const POST = withErrorHandling(async (req: NextRequest) => {
  const rawRefreshToken = req.cookies.get(REFRESH_TOKEN_COOKIE)?.value;
  if (!rawRefreshToken) throw new UnauthorizedError('No active session');

  const ip = getClientIp(req);
  const userAgent = req.headers.get('user-agent') ?? '';

  try {
    const { accessToken, refreshToken } = await refreshSession(rawRefreshToken, ip, userAgent);
    const res = ok({ refreshed: true }) as NextResponse;
    setSessionCookies(res, { accessToken, refreshToken });
    return res;
  } catch {
    const res = NextResponse.json(
      { success: false, error: { message: 'Session expired, please log in again', code: 'SESSION_EXPIRED' } },
      { status: 401 },
    );
    clearSessionCookies(res);
    return res;
  }
});
