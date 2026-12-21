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

const nextConfig: NextConfig = {
  poweredByHeader: false,
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    // Longer requests to /api are cut off. Leaves room for a file of the maximum size plus its form.
    proxyClientMaxBodySize: MAX_FILE_BYTES + 1024 * 1024,
  },
  // Proxying keeps the session cookie on the web app's own origin.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiUrl()}/:path*` }];
  },
};

export default nextConfig;
