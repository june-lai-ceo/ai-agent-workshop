import type { Context, Next } from 'hono';
import type { RuntimeContext } from '@mastra/core/runtime-context';

function hasUnsafeClientModelOverride(model: unknown): boolean {
  if (!model || typeof model !== 'object') {
    return false;
  }
  const candidate = model as Record<string, unknown>;
  return (
    typeof candidate.url === 'string' ||
    typeof candidate.apiKey === 'string' ||
    (candidate.headers !== undefined && typeof candidate.headers === 'object')
  );
}

export function assertSafeRuntimeContext(runtimeContext: RuntimeContext): void {
  for (const key of ['model', 'selectedModel'] as const) {
    if (hasUnsafeClientModelOverride(runtimeContext.get(key))) {
      throw new Error('Client model overrides are not allowed');
    }
  }
}

/** Blocks agent-builder routes and rejects attacker-controlled model endpoints in runtimeContext. */
export async function apiSecurityMiddleware(c: Context, next: Next): Promise<Response | void> {
  if (c.req.path.startsWith('/api/agent-builder')) {
    return c.json({ error: 'Not found' }, 404);
  }

  try {
    assertSafeRuntimeContext(c.get('runtimeContext'));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid request';
    return c.json({ error: message }, 400);
  }

  return next();
}