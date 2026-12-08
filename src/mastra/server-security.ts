import type { MiddlewareHandler } from 'hono';
import type { RuntimeContext } from '@mastra/core/runtime-context';

const CLIENT_MODEL_CONTEXT_KEYS = ['model', 'selectedModel'] as const;

function assertNoUnsafeModelOverride(model: unknown): void {
  if (!model || typeof model !== 'object') {
    return;
  }
  const record = model as Record<string, unknown>;
  if (
    typeof record.url === 'string' ||
    typeof record.apiKey === 'string' ||
    record.headers !== undefined
  ) {
    throw new Error('Client model overrides are not allowed');
  }
}

function rejectClientModelField(fieldName: string, value: unknown): void {
  if (value === undefined) {
    return;
  }
  assertNoUnsafeModelOverride(value);
  throw new Error('Client model overrides are not allowed');
}

/** Remove client-supplied model selection from the request RuntimeContext. */
export function sanitizeRuntimeContext(runtimeContext: RuntimeContext): void {
  for (const key of CLIENT_MODEL_CONTEXT_KEYS) {
    if (!runtimeContext.has(key)) {
      continue;
    }
    rejectClientModelField(key, runtimeContext.get(key));
  }
}

/**
 * Mastra agent handlers only honor client model overrides at these JSON paths
 * (not arbitrary nested `model` keys inside messages, tools, or schemas).
 */
export function assertNoClientModelOverridesInBody(body: unknown): void {
  if (!body || typeof body !== 'object') {
    return;
  }
  const record = body as Record<string, unknown>;

  rejectClientModelField('model', record.model);

  const runtimeContext = record.runtimeContext;
  if (runtimeContext && typeof runtimeContext === 'object') {
    const nested = runtimeContext as Record<string, unknown>;
    for (const key of CLIENT_MODEL_CONTEXT_KEYS) {
      rejectClientModelField(`runtimeContext.${key}`, nested[key]);
    }
  }

  const structuredOutput = record.structuredOutput;
  if (structuredOutput && typeof structuredOutput === 'object') {
    const nested = structuredOutput as Record<string, unknown>;
    rejectClientModelField('structuredOutput.model', nested.model);
  }

  if (record.memory !== undefined) {
    rejectClientModelFieldsUnder(record.memory, 'memory');
  }
}

/** Client `memory` options (e.g. threads.generateTitle.model) can override LLM routing. */
function rejectClientModelFieldsUnder(value: unknown, pathPrefix: string): void {
  if (!value || typeof value !== 'object') {
    return;
  }

  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index++) {
      rejectClientModelFieldsUnder(value[index], `${pathPrefix}[${index}]`);
    }
    return;
  }

  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const path = `${pathPrefix}.${key}`;
    if (key === 'model' || key === 'selectedModel') {
      rejectClientModelField(path, child);
    }
    rejectClientModelFieldsUnder(child, path);
  }
}

/** Match Mastra default `server.bodySizeLimit` (4.5 MiB). */
const MAX_REQUEST_BODY_BYTES = Math.floor(4.5 * 1024 * 1024);

class RequestBodyTooLargeError extends Error {
  constructor() {
    super('Request body too large');
    this.name = 'RequestBodyTooLargeError';
  }
}

function shouldInspectBodyForClientModels(path: string, method: string): boolean {
  if (method !== 'POST' && method !== 'PUT') {
    return false;
  }
  // All JSON API mutations; bounded read below aligns with Mastra bodyLimit.
  return path.startsWith('/api/');
}

function concatUint8Arrays(chunks: Uint8Array[], totalBytes: number): Uint8Array {
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

/** Parse JSON body regardless of Content-Type, capped before route bodyLimit runs. */
async function readJsonBody(request: Request): Promise<unknown | undefined> {
  const contentLength = request.headers.get('content-length');
  if (contentLength !== null) {
    const length = Number(contentLength);
    if (!Number.isNaN(length) && length > MAX_REQUEST_BODY_BYTES) {
      throw new RequestBodyTooLargeError();
    }
  }

  const readable = request.clone().body;
  if (!readable) {
    return undefined;
  }

  const reader = readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      totalBytes += value.byteLength;
      if (totalBytes > MAX_REQUEST_BODY_BYTES) {
        throw new RequestBodyTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  if (totalBytes === 0) {
    return undefined;
  }

  const bytes =
    chunks.length === 1 ? chunks[0]! : concatUint8Arrays(chunks, totalBytes);
  const text = new TextDecoder().decode(bytes);
  if (!text.trim()) {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function getBearerOrQueryApiKey(c: {
  req: {
    header: (name: string) => string | undefined;
    query: (name: string) => string | undefined;
  };
}): string | null {
  const authHeader = c.req.header('Authorization');
  const bearer = authHeader?.replace(/^Bearer\s+/i, '').trim();
  if (bearer) {
    return bearer;
  }
  return c.req.query('apiKey') ?? null;
}

function requiresApiKeyWhenConfigured(path: string): boolean {
  if (path.startsWith('/api/')) {
    return true;
  }
  if (path.startsWith('/a2a/')) {
    return true;
  }
  return /^\/\.well-known\/[^/]+\/agent-card\.json$/.test(path);
}

/** POST routes that mutate in-memory agent config (playground / dev control plane). */
const DISABLED_AGENT_MUTATION_POST = [
  /^\/api\/agents\/[^/]+\/model$/,
  /^\/api\/agents\/[^/]+\/models\/reorder$/,
  /^\/api\/agents\/[^/]+\/models\/[^/]+$/,
  /^\/api\/agents\/[^/]+\/instructions$/,
  /^\/api\/agents\/[^/]+\/instructions\/enhance$/,
] as const;

/** Mastra dev surfaces this workshop does not expose to anonymous callers. */
function isDisabledMastraSurfaceRoute(path: string, method: string): boolean {
  if (path.startsWith('/api/agent-builder')) {
    return true;
  }
  if (path.startsWith('/a2a/')) {
    return true;
  }
  if (/^\/\.well-known\/[^/]+\/agent-card\.json$/.test(path)) {
    return true;
  }
  if (method === 'POST') {
    return DISABLED_AGENT_MUTATION_POST.some((pattern) => pattern.test(path));
  }
  return false;
}

/**
 * When MASTRA_API_KEY is set, require it on agent HTTP surfaces (/api/*, A2A, agent-card).
 * Unlike Mastra experimental_auth, does not honor the dev-playground header bypass.
 */
function enforceConfiguredApiKey(c: {
  req: { path: string; header: (name: string) => string | undefined; query: (name: string) => string | undefined };
  json: (data: unknown, status?: number) => Response;
}): Response | undefined {
  const configuredKey = process.env.MASTRA_API_KEY;
  if (!configuredKey || !requiresApiKeyWhenConfigured(c.req.path)) {
    return undefined;
  }
  const token = getBearerOrQueryApiKey(c);
  if (!token || token !== configuredKey) {
    return c.json({ error: 'Authentication required' }, 401);
  }
  return undefined;
}

/**
 * Mastra mounts built-in agent-builder workflows on every server. This workshop
 * does not use them; leaving the routes reachable allows unauthenticated RCE.
 */
export const hardenMastraServerMiddleware: MiddlewareHandler = async (c, next) => {
  const authFailure = enforceConfiguredApiKey(c);
  if (authFailure) {
    return authFailure;
  }

  if (isDisabledMastraSurfaceRoute(c.req.path, c.req.method)) {
    return c.json({ error: 'Not found' }, 404);
  }

  try {
    sanitizeRuntimeContext(c.get('runtimeContext'));

    if (shouldInspectBodyForClientModels(c.req.path, c.req.method)) {
      const body = await readJsonBody(c.req.raw);
      if (body !== undefined) {
        assertNoClientModelOverridesInBody(body);
      }
    }
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return c.json({ error: error.message }, 413);
    }
    const message =
      error instanceof Error ? error.message : 'Invalid runtime context';
    return c.json({ error: message }, 400);
  }

  return next();
};

export function buildServerConfig(): {
  middleware: MiddlewareHandler;
} {
  return {
    middleware: hardenMastraServerMiddleware,
  };
}