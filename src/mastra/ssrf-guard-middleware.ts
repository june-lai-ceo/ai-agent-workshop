import type { Context, Next } from 'hono';
import {
  assertSafeA2ARequest,
  assertSafeMessages,
  shouldValidateAgentRequestPath,
} from './block-remote-asset-urls';

async function readJsonBody(request: Request): Promise<unknown> {
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    return undefined;
  }
  try {
    const cloned = request.clone();
    return await cloned.json();
  } catch {
    return undefined;
  }
}

export async function blockRemoteAssetUrlsMiddleware(c: Context, next: Next): Promise<Response | void> {
  if (c.req.method !== 'POST') {
    return next();
  }

  const path = c.req.path;
  const shouldCheckAgent = shouldValidateAgentRequestPath(path);
  const shouldCheckA2a = path.startsWith('/a2a/');
  if (!shouldCheckAgent && !shouldCheckA2a) {
    return next();
  }

  try {
    const body = await readJsonBody(c.req.raw);
    if (shouldCheckAgent && body && typeof body === 'object') {
      assertSafeMessages((body as { messages?: unknown }).messages);
    }
    if (shouldCheckA2a) {
      assertSafeA2ARequest(body);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'invalid request body';
    return c.json({ error: message }, 400);
  }

  return next();
}