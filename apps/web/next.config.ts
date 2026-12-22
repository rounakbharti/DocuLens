import { existsSync } from 'node:fs';
import path from 'node:path';
import { MAX_FILE_BYTES } from '@doculens/shared';
import type { NextConfig } from 'next';
import { apiUrl } from './src/lib/api-url';

// Both apps share the .env at the repo root.
const rootEnv = path.resolve(process.cwd(), '../../.env');
if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

const isDev = process.env.NODE_ENV === 'development';

/** Next.js puts small scripts in its pages, so inline ones can't be forbidden. */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  `connect-src 'self'${isDev ? ' ws:' : ''}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const nextConfig: NextConfig = {
  poweredByHeader: false,
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    // Longer requests to /api are cut off. Leaves room for a file of the maximum size plus its form.
    proxyClientMaxBodySize: MAX_FILE_BYTES + 1024 * 1024,
  },
  async headers() {
    return [
      {
        // The API sets its own.
        source: '/((?!api/).*)',
        headers: [
          { key: 'Content-Security-Policy', value: contentSecurityPolicy },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          // Browsers ignore this on http, so it doesn't get in the way on localhost.
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
    ];
  },
  // Proxying keeps the session cookie on the web app's own origin.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiUrl()}/:path*` }];
  },
};

export default nextConfig;
