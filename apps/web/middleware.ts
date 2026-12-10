import { NextRequest, NextResponse } from 'next/server';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || '/api';

function isPublicPath(pathname: string) {
  return (
    pathname === '/' ||
    pathname === '/login' ||
    pathname === '/register' ||
    pathname === '/privacy' ||
    pathname === '/terms' ||
    pathname === '/companion-factory' ||
    pathname.startsWith('/companion-factory/')
  );
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();

  const token = request.cookies.get('auth_token')?.value;
  if (!token) {
    return NextResponse.redirect(new URL('/companion-factory', request.url));
  }

  const apiUrl = new URL(
    `${API_BASE.replace(/\/$/, '')}/auth/me`,
    request.url,
  );

  try {
    const response = await fetch(apiUrl, {
      headers: { Authorization: `Bearer ${decodeURIComponent(token)}` },
      cache: 'no-store',
    });
    if (!response.ok) {
      const redirect = NextResponse.redirect(new URL('/companion-factory', request.url));
      redirect.cookies.delete('auth_token');
      return redirect;
    }

    const data = await response.json() as { user?: { role?: string } };
    if (data.user?.role !== 'admin') {
      return NextResponse.redirect(new URL('/companion-factory', request.url));
    }

    return NextResponse.next();
  } catch {
    // Fail closed: if the API cannot verify the session, do not expose internal pages.
    return NextResponse.redirect(new URL('/companion-factory', request.url));
  }
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)'],
};
