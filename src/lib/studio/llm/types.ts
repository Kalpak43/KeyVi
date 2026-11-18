/** Vendor-neutral types the agent loop is written against. */

export type LlmTextPart = { type: 'text'; text: string; providerData?: unknown };
export type LlmImagePart = { type: 'image'; mediaType: string; data: string /* base64 */ };
export type LlmToolCallPart = { type: 'tool_call'; id: string; name: string; input: Record<string, unknown>; providerData?: unknown };
export type LlmToolResultPart = {
  type: 'tool_result';
  id: string;
  name: string;
  content: (LlmTextPart | LlmImagePart)[];
  isError?: boolean;
};
export type LlmPart = LlmTextPart | LlmImagePart | LlmToolCallPart | LlmToolResultPart;

export interface LlmMessage {
  role: 'user' | 'assistant';
  content: LlmPart[];
}

export interface LlmTool {
  name: string;
  description: string;
  /** JSON Schema (type: object) */
  inputSchema: Record<string, unknown>;
}

export type LlmStop = 'tool_use' | 'end' | 'max_tokens' | 'refusal' | 'other';

export interface LlmTurnRequest {
  system: string;
  messages: LlmMessage[];
  tools: LlmTool[];
  signal: AbortSignal;
  onText(delta: string): void;
}
export interface LlmTurnResult {
  /** assistant content: text and tool_call parts (provider data attached where the vendor needs it back) */
  content: LlmPart[];
  stop: LlmStop;
  /** human-readable detail for refusal / other stops */
  detail?: string;
  /** tokens billed for this call, when the provider reports them */
  usage?: LlmUsage;
}

/** Tokens of one model call. `input` includes `cached`; `output` excludes `thoughts` (both are billed as output). */
export interface LlmUsage {
  input: number;
  cached: number;
  output: number;
  thoughts: number;
}

export type ProviderId = 'gemini' | 'anthropic' | 'openai' | 'fake';

export interface LlmProvider {
  id: ProviderId;
  model: string;
  runTurn(req: LlmTurnRequest): Promise<LlmTurnResult>;
}
