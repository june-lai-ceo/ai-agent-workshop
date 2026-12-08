const CLIENT_MODEL_OVERRIDE_ERROR = 'client model overrides are not allowed';

const AGENT_EXECUTION_PATH =
  /^\/api\/agents\/[^/]+\/(generate(?:-legacy)?(?:\/vnext)?|stream(?:-legacy)?(?:\/vnext)?|network|approve-tool-call|decline-tool-call)$/;

function modelOverrideCandidates(body: Record<string, unknown>): unknown[] {
  const structuredOutput = body.structuredOutput;
  const memory = body.memory;
  const memoryOptions =
    memory && typeof memory === 'object'
      ? (memory as Record<string, unknown>).options
      : undefined;
  const threads =
    memoryOptions && typeof memoryOptions === 'object'
      ? (memoryOptions as Record<string, unknown>).threads
      : undefined;
  const generateTitle =
    threads && typeof threads === 'object'
      ? (threads as Record<string, unknown>).generateTitle
      : undefined;

  return [
    body.model,
    structuredOutput && typeof structuredOutput === 'object'
      ? (structuredOutput as Record<string, unknown>).model
      : undefined,
    generateTitle && typeof generateTitle === 'object'
      ? (generateTitle as Record<string, unknown>).model
      : undefined,
  ];
}

function isOpenAiCompatibleModelOverride(model: unknown): boolean {
  if (!model || typeof model !== 'object') {
    return false;
  }
  const record = model as Record<string, unknown>;
  return Boolean(record.url || record.headers || record.apiKey);
}

/** Reject client-supplied OpenAI-compatible model endpoint overrides. */
export function assertSafeGenerateBody(body: unknown): void {
  if (!body || typeof body !== 'object') {
    return;
  }
  for (const model of modelOverrideCandidates(body as Record<string, unknown>)) {
    if (isOpenAiCompatibleModelOverride(model)) {
      throw new Error(CLIENT_MODEL_OVERRIDE_ERROR);
    }
  }
}

/** Remove client-controlled model selections before Mastra spreads the JSON body. */
export function stripClientModelOverrides(body: Record<string, unknown>): void {
  delete body.model;

  if (body.structuredOutput && typeof body.structuredOutput === 'object') {
    delete (body.structuredOutput as Record<string, unknown>).model;
  }

  const memory = body.memory;
  if (!memory || typeof memory !== 'object') {
    return;
  }

  const options = (memory as Record<string, unknown>).options;
  if (!options || typeof options !== 'object') {
    return;
  }

  const threads = (options as Record<string, unknown>).threads;
  if (!threads || typeof threads !== 'object') {
    return;
  }

  const generateTitle = (threads as Record<string, unknown>).generateTitle;
  if (!generateTitle || typeof generateTitle !== 'object') {
    return;
  }

  delete (generateTitle as Record<string, unknown>).model;
}

export function isAgentExecutionApiPath(pathname: string): boolean {
  return AGENT_EXECUTION_PATH.test(pathname);
}

export async function blockClientModelOverridesMiddleware(
  c: {
    req: {
      method: string;
      url: string;
      header: (name: string) => string | undefined;
      json: () => Promise<unknown>;
      raw: Request;
      bodyCache: Record<string, unknown>;
    };
    json: (object: unknown, status?: number) => Response;
  },
  next: () => Promise<void>,
): Promise<void | Response> {
  if (c.req.method !== 'POST') {
    await next();
    return;
  }

  const pathname = new URL(c.req.url).pathname;
  if (!isAgentExecutionApiPath(pathname)) {
    await next();
    return;
  }

  const contentType = c.req.header('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    await next();
    return;
  }

  try {
    const body = await c.req.json();
    if (body && typeof body === 'object') {
      const record = body as Record<string, unknown>;
      assertSafeGenerateBody(record);
      stripClientModelOverrides(record);

      c.req.raw = new Request(c.req.raw.url, {
        method: c.req.raw.method,
        headers: c.req.raw.headers,
        body: JSON.stringify(record),
        signal: c.req.raw.signal,
      });
      c.req.bodyCache = {};
    }
  } catch (error) {
    if (error instanceof Error && error.message === CLIENT_MODEL_OVERRIDE_ERROR) {
      return c.json({ error: error.message }, 400);
    }
    throw error;
  }

  await next();
}