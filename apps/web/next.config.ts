import { existsSync } from 'node:fs';
import path from 'node:path';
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
  experimental: { agentUpgrade: false },
  // Proxying keeps the session cookie on the web app's own origin.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiUrl()}/:path*` }];
  },
};

export default nextConfig;
