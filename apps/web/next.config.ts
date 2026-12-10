import fs from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';

// Load monorepo root .env so NEXT_PUBLIC_* variables work without duplicating into apps/web/.env.local
const rootEnvPath = path.resolve(__dirname, '../../.env');
if (fs.existsSync(rootEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnvPath);
}

const nextConfig: NextConfig = {
  transpilePackages: ['@docuchat/shared'],
};

export default nextConfig;
