import type { NextConfig } from 'next';

const config: NextConfig = {
  output: 'standalone',
  agentRules: false,
  // the dev indicator floats over the composer / editor controls
  devIndicators: false,
  // keep native/optional driver deps out of the bundle
  serverExternalPackages: ['pg'],
  // the migrations folder is read at runtime by instrumentation.ts
  outputFileTracingIncludes: { '/': ['./drizzle/**/*'] },
};

export default config;
