import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE } from '@/lib/session';

// Presence check only — no SDK import here (it would drag the whole SDK
// into the edge bundle). Pages still validate the key server-side via
// requireSession(); this just short-circuits obviously signed-out visits.
export function middleware(req: NextRequest) {
  if (!req.cookies.get(SESSION_COOKIE)?.value) {
    const url = new URL('/sign-in', req.url);
    url.searchParams.set('next', req.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    '/notes/:path*',
    '/messages/:path*',
    '/agents/:path*',
    '/upload/:path*',
    '/sandbox/:path*',
    '/feed/:path*',
  ],
};
