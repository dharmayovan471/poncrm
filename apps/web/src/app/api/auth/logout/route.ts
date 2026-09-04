import { NextResponse, type NextRequest } from 'next/server';
import { logout } from '@/server/services/auth.service';
import { REFRESH_TOKEN_COOKIE } from '@/server/auth/cookies';
import { ok, withErrorHandling } from '@/lib/http';
import { clearSessionCookies } from '@/lib/session-cookies';

export const POST = withErrorHandling(async (req: NextRequest) => {
  const rawRefreshToken = req.cookies.get(REFRESH_TOKEN_COOKIE)?.value ?? null;
  await logout(rawRefreshToken);

  const res = ok({ loggedOut: true }) as NextResponse;
  clearSessionCookies(res);
  return res;
});
