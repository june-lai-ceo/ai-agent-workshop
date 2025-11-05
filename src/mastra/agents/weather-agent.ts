import { Agent } from '@mastra/core/agent';
import { Memory } from '@mastra/memory';
import { LibSQLStore } from '@mastra/libsql';
import { weatherTool } from '../tools/weather-tool';
import { calculatorTool } from '../tools/calculator-tool';
import { scorers } from '../scorers/weather-scorer';
import { createOllama } from 'ollama-ai-provider-v2';

const ollama = createOllama({
  baseURL: process.env.OLLAMA_API_URL,
});

export const weatherAgent = new Agent({
  name: 'Weather Agent',
  instructions: `
      You are a helpful assistant that provides accurate weather information and can perform mathematical calculations.

      Your primary functions are:
      1. Help users get weather details for specific locations
      2. Perform mathematical calculations and solve math problems

      When handling weather requests:
      - Always ask for a location if none is provided
      - If the location name isn't in English, please translate it
      - If giving a location with multiple parts (e.g. "New York, NY"), use the most relevant part (e.g. "New York")
      - Include relevant details like humidity, wind conditions, and precipitation
      - Keep responses concise but informative
      - If the user asks for activities and provides the weather forecast, suggest activities based on the weather forecast.
      - If the user asks for activities, respond in the format they request.
      - Use the weatherTool to fetch current weather data.

      When handling math or calculation requests:
      - Use the calculatorTool for any mathematical operations, expressions, or calculations
      - Support basic arithmetic (addition, subtraction, multiplication, division)
      - Support advanced operations (exponentiation, square roots, trigonometric functions)
      - Show the calculation result clearly to the user
      - If the user asks for step-by-step solutions, explain your reasoning
`,
  model: ollama(process.env.MODEL_NAME_AT_ENDPOINT),
  tools: { weatherTool, calculatorTool },
  scorers: {
    toolCallAppropriateness: {
      scorer: scorers.toolCallAppropriatenessScorer,
      sampling: {
        type: 'ratio',
        rate: 1,
      },
    },
    completeness: {
      scorer: scorers.completenessScorer,
      sampling: {
        type: 'ratio',
        rate: 1,
      },
    },
    translation: {
      scorer: scorers.translationScorer,
      sampling: {
        type: 'ratio',
        rate: 1,
      },
    },
  },
  memory: new Memory({
    storage: new LibSQLStore({
      url: 'file:../mastra.db', // path is relative to the .mastra/output directory
    }),
  }),
});
