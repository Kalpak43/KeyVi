import type { NextConfig } from 'next';

const config: NextConfig = {
  output: 'standalone',
  // NEXT_PUBLIC_BASE_PATH=/keyvi serves the app under kalpak.fyi/keyvi; empty locally
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || undefined,
  agentRules: false,
  // the dev indicator floats over the composer / editor controls
  devIndicators: false,
  // keep native/optional driver deps out of the bundle
  serverExternalPackages: ['pg'],
  // files read from disk at runtime (migrations, kit, runtime, music, guides, prompts)
  outputFileTracingIncludes: {
    '/**': [
      './drizzle/**/*',
      './kit/**/*',
      './runtime/**/*',
      './audio-library/**/*',
      './docs/video-pipeline/**/*',
      './src/lib/studio/harness/prompts/**/*',
    ],
  },
};

export default config;
