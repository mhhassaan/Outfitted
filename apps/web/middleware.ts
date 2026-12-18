import { NextResponse, type NextRequest } from 'next/server';

/**
 * Credentials never belong in a URL. If a sign-in form ever falls back to a native GET submit (script not loaded, blocked or
 * failed), the browser would put the email and password in the address bar, history, server logs and Referer headers.
 * This answers such a request with a redirect to the same path without those parameters, so they leave the address bar,
 * history and later Referer values at once, and the form is shown again.
 */
const SENSITIVE = ['password', 'pass', 'passwd', 'pwd', 'currentpassword', 'newpassword', 'confirm', 'confirmpassword', 'current_password', 'new_password'];

export function middleware(req: NextRequest) {
  const url = req.nextUrl.clone();
  let stripped = false;
  for (const key of [...url.searchParams.keys()]) {
    if (SENSITIVE.includes(key.toLowerCase())) {
      url.searchParams.delete(key);
      stripped = true;
    }
  }
  if (!stripped) return NextResponse.next();
  // The email was typed together with the password in the same GET, so drop it too.
  url.searchParams.delete('email');
  const res = NextResponse.redirect(url, 303);
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };
