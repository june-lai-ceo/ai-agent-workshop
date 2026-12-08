const REMOTE_HTTP_URL_PATTERN = /^(https?:)?\/\//i;

/**
 * Remote image/file URLs in user messages are fetched server-side during prompt
 * construction (SSRF). Data URIs and in-band bytes are allowed.
 */
export function isRemoteHttpAssetUrl(value: unknown): boolean {
  if (value instanceof URL) {
    return value.protocol === 'http:' || value.protocol === 'https:';
  }
  if (typeof value !== 'string' || value.length === 0) {
    return false;
  }
  if (value.startsWith('data:')) {
    return false;
  }
  if (REMOTE_HTTP_URL_PATTERN.test(value)) {
    return true;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function assertPartHasNoRemoteAssetUrl(part: unknown): void {
  if (!part || typeof part !== 'object') {
    return;
  }
  const record = part as Record<string, unknown>;
  const candidates = [
    record.image,
    record.data,
    record.url,
    (record.file as Record<string, unknown> | undefined)?.uri,
  ];
  for (const candidate of candidates) {
    if (isRemoteHttpAssetUrl(candidate)) {
      throw new Error('remote image/file URLs are not allowed');
    }
  }
}

export function assertSafeMessages(messages: unknown): void {
  if (!Array.isArray(messages)) {
    return;
  }
  for (const message of messages) {
    if (!message || typeof message !== 'object') {
      continue;
    }
    const content = (message as { content?: unknown }).content;
    if (Array.isArray(content)) {
      for (const part of content) {
        assertPartHasNoRemoteAssetUrl(part);
      }
    }
  }
}

/** A2A JSON-RPC bodies (message/send, message/stream). */
export function assertSafeA2ARequest(body: unknown): void {
  if (!body || typeof body !== 'object') {
    return;
  }
  const record = body as Record<string, unknown>;
  const method = record.method;
  if (method !== 'message/send' && method !== 'message/stream') {
    return;
  }
  const params = record.params;
  if (!params || typeof params !== 'object') {
    return;
  }
  const message = (params as { message?: unknown }).message;
  if (!message || typeof message !== 'object') {
    return;
  }
  const parts = (message as { parts?: unknown }).parts;
  if (!Array.isArray(parts)) {
    return;
  }
  for (const part of parts) {
    if (!part || typeof part !== 'object') {
      continue;
    }
    const kind = (part as { kind?: unknown }).kind;
    if (kind === 'file') {
      const file = (part as { file?: unknown }).file;
      if (file && typeof file === 'object' && 'uri' in file) {
        if (isRemoteHttpAssetUrl((file as { uri?: unknown }).uri)) {
          throw new Error('remote image/file URLs are not allowed');
        }
      }
    }
  }
}

const AGENT_MESSAGE_ROUTE =
  /^\/api\/agents\/[^/]+\/(generate|stream|network)(?:-legacy|\/vnext(?:\/ui)?|\/ui)?$/;

export function shouldValidateAgentRequestPath(pathname: string): boolean {
  return AGENT_MESSAGE_ROUTE.test(pathname);
}