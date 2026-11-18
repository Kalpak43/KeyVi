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
