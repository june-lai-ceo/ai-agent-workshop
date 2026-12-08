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
 * Agent generate/stream handlers merge `body.runtimeContext` again and pass
 * top-level `body.model` into `agent.generate` — outside Hono runtimeContext.
 */
export function assertNoClientModelOverridesInBody(body: unknown): void {
  if (!body || typeof body !== 'object') {
    return;
  }
  const record = body as Record<string, unknown>;

  rejectClientModelField('model', record.model);

  const nestedRuntimeContext = record.runtimeContext;
  if (!nestedRuntimeContext || typeof nestedRuntimeContext !== 'object') {
    return;
  }
  const nested = nestedRuntimeContext as Record<string, unknown>;
  for (const key of CLIENT_MODEL_CONTEXT_KEYS) {
    rejectClientModelField(key, nested[key]);
  }
}

/**
 * Mastra mounts built-in agent-builder workflows on every server. This workshop
 * does not use them; leaving the routes reachable allows unauthenticated RCE.
 */
export const hardenMastraServerMiddleware: MiddlewareHandler = async (c, next) => {
  if (c.req.path.startsWith('/api/agent-builder')) {
    return c.json({ error: 'Not found' }, 404);
  }

  try {
    sanitizeRuntimeContext(c.get('runtimeContext'));

    if (c.req.method === 'POST' || c.req.method === 'PUT') {
      const contentType = c.req.header('content-type');
      if (contentType?.includes('application/json')) {
        const body = await c.req.raw.clone().json();
        assertNoClientModelOverridesInBody(body);
      }
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Invalid runtime context';
    return c.json({ error: message }, 400);
  }

  return next();
};

function buildExperimentalAuth():
  | {
      authenticateToken: (token: string) => Promise<{ id: string } | null>;
    }
  | undefined {
  const apiKey = process.env.MASTRA_API_KEY;
  if (!apiKey) {
    return undefined;
  }

  return {
    async authenticateToken(token: string) {
      return token === apiKey ? { id: 'api-client' } : null;
    },
  };
}

export function buildServerConfig(): {
  middleware: MiddlewareHandler;
  experimental_auth?: ReturnType<typeof buildExperimentalAuth>;
} {
  const experimental_auth = buildExperimentalAuth();
  return {
    middleware: hardenMastraServerMiddleware,
    ...(experimental_auth ? { experimental_auth } : {}),
  };
}