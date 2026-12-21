import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createMcpServer } from '@/mcp/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// 300 s is the Vercel Hobby ceiling; in queue mode a render call waits at most RENDER_WAIT_SECONDS (40 s)
export const maxDuration = 300;

/** Stateless Streamable HTTP: a fresh server and transport per request. */
async function handle(req: Request): Promise<Response> {
  const server = createMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  const res = await transport.handleRequest(req);
  // JSON mode: the body is already complete, so the per-request server can go
  void server.close().catch(() => {});
  return res;
}

export const POST = handle;
// Stateless: no server-to-client stream and no sessions to end.
const notAllowed = () =>
  Response.json(
    { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed: this server is stateless, use POST.' }, id: null },
    { status: 405, headers: { Allow: 'POST' } },
  );
export const GET = notAllowed;
export const DELETE = notAllowed;
