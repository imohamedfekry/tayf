import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const isDevelopment = process.env.NODE_ENV === 'development';
  const serverOrigin = new URL(
    process.env.NEXT_PUBLIC_SERVER_URL ?? 'http://localhost:3001',
  ).origin;
  const socketOrigin = serverOrigin.replace(/^http/, 'ws');
  const contentSecurityPolicy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDevelopment ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'nonce-${nonce}'`,
    // BoardUI components set CSS custom properties inline (spinner arcs,
    // textarea auto-grow); allow style attributes without allowing new
    // inline <style> elements, which still need the nonce.
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' blob: data: https://flagcdn.com",
    "media-src 'self' blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${serverOrigin} ${socketOrigin} https://api.country.is https://ipwho.is`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', contentSecurityPolicy);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.headers.set('Content-Security-Policy', contentSecurityPolicy);

  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!api|_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
