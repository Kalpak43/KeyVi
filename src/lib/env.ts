/** Environment, read lazily so `next build` does not need the services. */
const trim = (u: string) => u.replace(/\/+$/, '');

export const env = {
  get databaseUrl() {
    return process.env.DATABASE_URL ?? 'postgres://s2v:s2v@localhost:5432/s2v';
  },
  /** S3 endpoint the server talks to. */
  get s3Endpoint() {
    return process.env.S3_ENDPOINT ?? 'http://localhost:9000';
  },
  get s3Region() {
    return process.env.S3_REGION ?? 'us-east-1';
  },
  get s3AccessKey() {
    return process.env.S3_ACCESS_KEY ?? 'minioadmin';
  },
  get s3SecretKey() {
    return process.env.S3_SECRET_KEY ?? 'minioadmin';
  },
  get bucket() {
    return process.env.S3_BUCKET ?? 's2v';
  },
  /** Bucket links handed to the model and the browser, e.g. http://localhost:9000/s2v */
  get publicBucketUrl() {
    return trim(process.env.PUBLIC_BUCKET_URL ?? 'http://localhost:9000/s2v');
  },
  /** The bucket as the s2v container sees it (for /frames videoUrl). */
  get internalBucketUrl() {
    return trim(process.env.S2V_BUCKET_URL ?? 'http://minio:9000/s2v');
  },
  get publicAppUrl() {
    return trim(process.env.PUBLIC_APP_URL ?? 'http://localhost:3000');
  },
  get s2vUrl() {
    return trim(process.env.S2V_URL ?? 'http://localhost:8080');
  },
  /** Bearer token sent on every call to S2V_URL (needed when it is the render gateway; the bare s2v service ignores it). */
  get s2vToken() {
    return process.env.S2V_TOKEN?.trim() || '';
  },
  /**
   * 'direct' (default): render requests wait for the s2v service and store its output themselves (no gateway).
   * 'queue': renders become jobs in Postgres (render_jobs), run by the render gateway (services/render-gateway),
   * which uploads the output straight to the bucket. docs/HOSTING.md.
   */
  get renderMode(): 'direct' | 'queue' {
    return process.env.RENDER_MODE?.trim().toLowerCase() === 'queue' ? 'queue' : 'direct';
  },
  /** The render gateway; defaults to S2V_URL (the gateway also proxies the plain s2v API). */
  get renderGatewayUrl() {
    return trim(process.env.RENDER_GATEWAY_URL?.trim() || this.s2vUrl);
  },
  get renderGatewayToken() {
    return process.env.RENDER_GATEWAY_TOKEN?.trim() || this.s2vToken;
  },
  /** Base URL the gateway uses to report job events back to this app; defaults to PUBLIC_APP_URL. */
  get renderCallbackUrl() {
    return trim(process.env.RENDER_CALLBACK_URL?.trim() || this.publicAppUrl);
  },
  /** How long render / patch_render / get_render wait for a queued render before answering "still rendering". */
  get renderWaitSeconds() {
    const n = Number(process.env.RENDER_WAIT_SECONDS);
    return Number.isFinite(n) && n >= 0 ? n : 40;
  },
  /** Protects /api/render-jobs/tick (Vercel Cron sends it as a bearer token). */
  get cronSecret() {
    return process.env.CRON_SECRET?.trim() || '';
  },
  /** The Python runner that executes generators (services/pyrunner); generated code never runs in this process. */
  get generatorUrl() {
    return trim(process.env.GENERATOR_URL?.trim() || 'http://localhost:8890');
  },
  get generatorToken() {
    return process.env.GENERATOR_TOKEN?.trim() || '';
  },
  /** The in-app studio agent is off unless STUDIO_AGENT=on (it is not ready to ship). MCP rendering does not need it. */
  get studioAgent() {
    return process.env.STUDIO_AGENT?.trim().toLowerCase() === 'on';
  },
  /** Studio's agent provider: LLM_PROVIDER, else the first with a key (gemini, anthropic, openai). */
  get llmProvider() {
    return (process.env.LLM_PROVIDER?.trim().toLowerCase() || '') as '' | 'gemini' | 'anthropic' | 'openai' | 'fake';
  },
  get llmModel() {
    return process.env.LLM_MODEL?.trim() || '';
  },
  get geminiApiKey() {
    return process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || '';
  },
  get anthropicApiKey() {
    return process.env.ANTHROPIC_API_KEY?.trim() || '';
  },
  get openaiApiKey() {
    return process.env.OPENAI_API_KEY?.trim() || '';
  },
};
