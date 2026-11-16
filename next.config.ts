import type { NextConfig } from 'next';

const config: NextConfig = {
  output: 'standalone',
  agentRules: false,
  // keep native/optional driver deps out of the bundle
  serverExternalPackages: ['pg'],
  // the migrations folder is read at runtime by instrumentation.ts
  outputFileTracingIncludes: { '/': ['./drizzle/**/*'] },
};

export default config;
