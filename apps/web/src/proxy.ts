import { NextResponse, type NextRequest } from 'next/server';
import { apiUrl } from './lib/api-url';

export const config = { matcher: ['/app/:path*', '/login', '/signup'] };

/**
 * Sends visitors to the right side of the login. The session is checked here, not only in the
 * app layout, because a layout cannot pass the API's renewed cookie on to the browser.
 */
export async function proxy(request: NextRequest) {
  const wantsApp = request.nextUrl.pathname.startsWith('/app');
  const redirectTo = (path: string) => NextResponse.redirect(new URL(path, request.url));

  if (!request.cookies.has('dl_session')) {
    return wantsApp ? redirectTo('/login') : NextResponse.next();
  }

  let me: Response;
  try {
    me = await fetch(`${apiUrl()}/auth/me`, {
      headers: { cookie: request.headers.get('cookie') ?? '' },
      cache: 'no-store',
    });
  } catch {
    // The API is unreachable. Let the page load and show its own error.
    return NextResponse.next();
  }

  let response = NextResponse.next();
  if (me.ok && !wantsApp) response = redirectTo('/app');
  if (me.status === 401 && wantsApp) response = redirectTo('/login');

  for (const cookie of me.headers.getSetCookie()) {
    response.headers.append('set-cookie', cookie);
  }
  return response;
}
