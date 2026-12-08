
import { Mastra } from '@mastra/core/mastra';
import { PinoLogger } from '@mastra/loggers';
import { LibSQLStore } from '@mastra/libsql';
import type { MiddlewareHandler } from 'hono';
import { weatherWorkflow } from './workflows/weather-workflow';
import { weatherAgent } from './agents/weather-agent';
import { toolCallAppropriatenessScorer, completenessScorer, translationScorer } from './scorers/weather-scorer';
import {
  assertSafeAgentGenerateBody,
  isAgentExecutionRequest,
  UnsafeGenerateBodyError,
} from './safe-generate-body';

const rejectUnsafeAgentGenerateBody: MiddlewareHandler = async (c, next) => {
  if (!isAgentExecutionRequest(c.req.method, c.req.path)) {
    return next();
  }

  const contentType = c.req.header('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    return next();
  }

  try {
    const body = await c.req.json();
    assertSafeAgentGenerateBody(body);
  } catch (error) {
    if (error instanceof UnsafeGenerateBodyError) {
      return c.json({ error: error.message }, 400);
    }
    return c.json({ error: 'Invalid JSON request body' }, 400);
  }

  return next();
};

export const mastra = new Mastra({
  workflows: { weatherWorkflow },
  agents: { weatherAgent },
  scorers: { toolCallAppropriatenessScorer, completenessScorer, translationScorer },
  storage: new LibSQLStore({
    // Persistent file-based storage for observability, scores, etc.
    url: "file:../mastra.db",
  }),
  logger: new PinoLogger({
    name: 'Mastra',
    level: 'info',
  }),
  telemetry: {
    // Telemetry is deprecated and will be removed in the Nov 4th release
    enabled: false, 
  },
  observability: {
    // Enables DefaultExporter and CloudExporter for AI tracing
    default: { enabled: true }, 
  },
  server: {
    middleware: rejectUnsafeAgentGenerateBody,
  },
});
