import { NextResponse, type NextRequest } from 'next/server';
import { jwtVerify } from 'jose';
import { ACCESS_TOKEN_COOKIE } from '@/server/auth/cookies';

/**
 * Edge-level UX guard only — redirects unauthenticated/non-super-admin
 * visitors away from /admin pages. Real enforcement always happens
 * server-side in withAuth() on the API routes; this just avoids a flash
 * of protected UI before the client-side fetch would 401.
 */
export async function middleware(req: NextRequest) {
  if (req.nextUrl.pathname === '/admin/login') {
    return NextResponse.next();
  }

  const token = req.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  const loginUrl = new URL('/admin/login', req.url);

  if (!token) {
    return NextResponse.redirect(loginUrl);
  }

  try {
    const secret = process.env.JWT_ACCESS_SECRET;
    if (!secret) throw new Error('JWT_ACCESS_SECRET missing');
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret));
    if (payload.actorType !== 'SUPER_ADMIN') {
      return NextResponse.redirect(loginUrl);
    }
  } catch {
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*'],
};
