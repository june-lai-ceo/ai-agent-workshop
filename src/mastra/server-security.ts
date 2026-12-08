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

/** Remove client-supplied model selection; this app configures models in code only. */
export function sanitizeRuntimeContext(runtimeContext: RuntimeContext): void {
  for (const key of CLIENT_MODEL_CONTEXT_KEYS) {
    if (!runtimeContext.has(key)) {
      continue;
    }
    assertNoUnsafeModelOverride(runtimeContext.get(key));
    runtimeContext.delete(key);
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