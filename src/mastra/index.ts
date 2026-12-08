
import { MastraJwtAuth } from '@mastra/auth';
import { Mastra } from '@mastra/core/mastra';
import { PinoLogger } from '@mastra/loggers';
import { LibSQLStore } from '@mastra/libsql';
import { weatherWorkflow } from './workflows/weather-workflow';
import { weatherAgent } from './agents/weather-agent';
import { toolCallAppropriatenessScorer, completenessScorer, translationScorer } from './scorers/weather-scorer';

const mastraJwtSecret = process.env.MASTRA_JWT_SECRET ?? process.env.JWT_AUTH_SECRET;
if (!mastraJwtSecret) {
  throw new Error(
    'MASTRA_JWT_SECRET (or JWT_AUTH_SECRET) is required so the Mastra Studio/API is not exposed without authentication.',
  );
}

export const mastra = new Mastra({
  bundler: {
    externals: ['@mastra/auth'],
  },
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
    experimental_auth: new MastraJwtAuth({
      secret: mastraJwtSecret,
      mapUserToResourceId: (payload) => {
        if (typeof payload.sub === 'string') return payload.sub;
        if (typeof payload.id === 'string') return payload.id;
        return undefined;
      },
    }),
  },
});
