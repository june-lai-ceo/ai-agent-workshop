/**
 * Reject client-controlled structured-output model configs that Mastra would
 * turn into outbound HTTP (OpenAI-compatible baseURL overrides).
 */
export class UnsafeGenerateBodyError extends Error {
  readonly status = 400;

  constructor(message: string) {
    super(message);
    this.name = 'UnsafeGenerateBodyError';
  }
}

function hasClientModelOverrides(model: Record<string, unknown>): boolean {
  return model.url !== undefined || model.headers !== undefined || model.apiKey !== undefined;
}

export function assertSafeAgentGenerateBody(body: unknown): void {
  if (body === null || typeof body !== 'object') {
    return;
  }

  const structuredOutput = (body as Record<string, unknown>).structuredOutput;
  if (structuredOutput === null || typeof structuredOutput !== 'object') {
    return;
  }

  const model = (structuredOutput as Record<string, unknown>).model;
  if (model === undefined) {
    return;
  }

  if (typeof model === 'string') {
    return;
  }

  if (typeof model === 'object' && model !== null) {
    if (hasClientModelOverrides(model as Record<string, unknown>)) {
      throw new UnsafeGenerateBodyError('structuredOutput.model overrides are not allowed');
    }
    throw new UnsafeGenerateBodyError(
      'structuredOutput.model must be a provider/model id string',
    );
  }

  throw new UnsafeGenerateBodyError('structuredOutput.model must be a provider/model id string');
}

export function isAgentExecutionRequest(method: string, path: string): boolean {
  if (method !== 'POST' || !path.startsWith('/api/agents/')) {
    return false;
  }
  // Playground-only model routes; they do not accept structuredOutput bodies.
  if (/\/(model|models\/)/.test(path)) {
    return false;
  }
  return true;
}