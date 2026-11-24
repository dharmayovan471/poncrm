import type { NextResponse } from 'next/server';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE, accessTokenMaxAgeSeconds, refreshTokenMaxAgeSeconds } from '@/server/auth/cookies';

const isProd = process.env.NODE_ENV === 'production';

export function setSessionCookies(res: NextResponse, tokens: { accessToken: string; refreshToken: string }): void {
  const domain = process.env.COOKIE_DOMAIN || undefined;
  res.cookies.set(ACCESS_TOKEN_COOKIE, tokens.accessToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    domain,
    maxAge: accessTokenMaxAgeSeconds(),
  });
  res.cookies.set(REFRESH_TOKEN_COOKIE, tokens.refreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    domain,
    maxAge: refreshTokenMaxAgeSeconds(),
  });
}

export function clearSessionCookies(res: NextResponse): void {
  const domain = process.env.COOKIE_DOMAIN || undefined;
  res.cookies.set(ACCESS_TOKEN_COOKIE, '', { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/', domain, maxAge: 0 });
  res.cookies.set(REFRESH_TOKEN_COOKIE, '', { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/', domain, maxAge: 0 });
}
