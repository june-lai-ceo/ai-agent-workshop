# AI Agent Workshop

A hands-on workshop project demonstrating how to build, evaluate, and orchestrate AI agents using the [Mastra](https://mastra.ai) framework. The project features a **Weather Agent** that retrieves real-time weather data via the Open-Meteo API, performs mathematical calculations, suggests location-aware activities through a multi-step workflow, and evaluates its own output quality using a suite of built-in scorers.

---

## Features

- **Conversational Weather Agent** — An LLM-powered agent that answers weather questions, translates non-English location names, and suggests activities based on current conditions
- **Custom Tools** — Two purpose-built tools registered on the agent:
  - `weatherTool` — Geocodes a city name via Open-Meteo's geocoding API, then fetches current temperature, humidity, wind speed, gusts, and weather conditions from the Open-Meteo forecast API
  - `calculatorTool` — Evaluates mathematical expressions supporting arithmetic, exponentiation, square roots, trigonometric functions, logarithms, and constants (π, e)
- **Multi-Step Workflow** — A `weatherWorkflow` that chains two steps: `fetchWeather` (retrieves forecast data) → `planActivities` (invokes the weather agent to generate structured, location-specific activity recommendations)
- **Evaluation Scorers** — Three scorers registered both globally on the Mastra instance and on the agent itself:
  - `toolCallAppropriatenessScorer` — Code-based scorer (via `createToolCallAccuracyScorerCode`) that checks whether the agent correctly invoked `weatherTool` when expected
  - `completenessScorer` — Code-based scorer (via `createCompletenessScorer`) that measures whether the agent's response fully addresses the user's request
  - `translationScorer` — Custom LLM-judged scorer built with `createScorer` that uses a multi-step pipeline (preprocess → analyze → generateScore → generateReason) to evaluate whether non-English location names are correctly translated in the agent's response
- **Conversation Memory** — Persistent per-agent memory backed by LibSQL (`file:../mastra.db`), allowing the agent to retain context across conversation turns
- **Observability** — AI tracing enabled via Mastra's `DefaultExporter`; structured logging via Pino at `info` level
- **Multi-Provider LLM Support** — Configured for Ollama (via `ollama-ai-provider-v2`) out of the box; the agent model and scorer judge model both read from the same `OLLAMA_API_URL` and `MODEL_NAME_AT_ENDPOINT` environment variables. Easily swap in any AI SDK-compatible provider (Anthropic, OpenAI, Google, XAI, etc.)

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Runtime | Node.js ≥ 20.9.0 |
| Language | TypeScript 5.x |
| Agent Framework | `@mastra/core` ^0.23.3 |
| Evaluations | `@mastra/evals` ^0.14.2 |
| Storage | `@mastra/libsql` ^0.16.1 — file-based SQLite |
| Logging | `@mastra/loggers` ^0.10.18 (Pino) |
| Memory | `@mastra/memory` ^0.15.10 |
| Schema Validation | `zod` ^4.1.12 |
| LLM Provider | `ollama-ai-provider-v2` ^1.5.2 |
| Build / Dev CLI | `mastra` ^0.17.7 (devDependency) |

---

## Prerequisites

- **Node.js** >= 20.9.0 (see [nodejs.org](https://nodejs.org))
- **npm** (ships with Node.js)
- An **Ollama-compatible API endpoint** — either a local [Ollama](https://ollama.ai) instance or a remote provider such as Nosana. Alternatively, swap in any AI SDK-compatible provider by installing the corresponding package and updating the agent configuration.

---

## Getting Started

1. **Clone the repository**

   ```bash
   git clone <repository-url>
   cd ai-agent-workshop
   ```

2. **Install dependencies**

   ```bash
   npm install
   ```

3. **Configure environment variables**

   Copy the example env file and fill in your values:

   ```bash
   cp .env.example .env
   ```

   Then edit `.env` — see [Configuration](#configuration) for full details.

4. **Start the development server**

   ```bash
   npm run dev
   ```

   This launches the Mastra dev server with the interactive **Playground UI**, where you can chat with the weather agent, trigger the weather workflow, and inspect traces and scorer results.

---

## Available Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start the Mastra development server with the Playground UI |
| `npm run build` | Build the project for production |
| `npm run start` | Run the production build |

---

## Project Structure

```
ai-agent-workshop/
├── src/mastra/
│   ├── index.ts                      # Root Mastra instance — registers the agent, workflow, all three scorers,
│   │                                 # LibSQL storage, Pino logger, and observability (default exporter enabled)
│   ├── agents/
│   │   └── weather-agent.ts          # Weather Agent — LLM agent with weatherTool + calculatorTool,
│   │                                 # three scorers (ratio-sampled at 100%), and LibSQL-backed conversation memory
│   ├── tools/
│   │   ├── weather-tool.ts           # Geocodes city → lat/lon via Open-Meteo geocoding API,
│   │                                 # then fetches current weather from Open-Meteo forecast API
│   │   └── calculator-tool.ts        # Evaluates math expressions (arithmetic, pow, sqrt, trig, log, etc.)
│   ├── workflows/
│   │   └── weather-workflow.ts       # Two-step workflow:
│   │                                 #   1. fetchWeather — retrieves forecast (hourly temps, precipitation probability)
│   │                                 #   2. planActivities — calls weatherAgent to generate structured activity plans
│   └── scorers/
│       └── weather-scorer.ts         # Three evaluators:
│                                     #   • toolCallAppropriatenessScorer — code-based tool-call accuracy
│                                     #   • completenessScorer — code-based response completeness
│                                     #   • translationScorer — LLM-judged translation quality (preprocess → analyze
│                                     #     → generateScore → generateReason pipeline)
├── .mastra/                          # Mastra build output and local LibSQL database (auto-generated)
├── Dockerfile                        # Docker configuration for containerized development
├── .env.example                      # Template for required environment variables
├── tsconfig.json                     # TypeScript configuration
└── package.json                      # Dependencies and scripts
```

---

## Architecture

### Agent → Tool Flow

When a user asks the **Weather Agent** a question, the agent decides which tool(s) to invoke based on its instructions:

```
User: "What's the weather in Tokyo?"
  │
  ▼
Weather Agent (LLM decides to call weatherTool)
  │
  ├─ weatherTool("Tokyo")
  │    ├─ GET geocoding-api.open-meteo.com → lat/lon for Tokyo
  │    └─ GET api.open-meteo.com → current temperature, humidity, wind, conditions
  │
  └─ Agent composes a response using the tool output

User: "What is 2^10 + sqrt(144)?"
  │
  ▼
Weather Agent (LLM decides to call calculatorTool)
  │
  └─ calculatorTool("2^10 + sqrt(144)") → { result: 1036, expression: "2^10 + sqrt(144)" }
```

### Workflow Pipeline

The `weatherWorkflow` orchestrates a two-step pipeline:

```
Input: { city: "Barcelona" }
  │
  ▼
Step 1: fetchWeather
  ├─ Geocode "Barcelona" → lat/lon
  ├─ Fetch hourly forecast from Open-Meteo
  └─ Output: { date, maxTemp, minTemp, precipitationChance, condition, location }
  │
  ▼
Step 2: planActivities
  ├─ Retrieves weatherAgent via mastra.getAgent('weatherAgent')
  ├─ Streams a structured prompt with forecast data to the agent
  └─ Output: { activities: "<formatted activity recommendations>" }
```

### Scorer Evaluation

All three scorers are registered on the agent with `ratio` sampling at 100% (every response is scored):

| Scorer | Type | What It Measures |
|--------|------|------------------|
| `toolCallAppropriatenessScorer` | Code-based (`createToolCallAccuracyScorerCode`) | Whether the agent invoked `weatherTool` when the user asked about weather (non-strict mode) |
| `completenessScorer` | Code-based (`createCompletenessScorer`) | Whether the agent's response fully addresses all aspects of the user's request |
| `translationScorer` | LLM-judged (`createScorer` pipeline) | Whether non-English location names are correctly translated. Uses a 4-stage pipeline: preprocess (extract user/assistant text) → analyze (LLM detects language and translation adequacy, outputs confidence score) → generateScore (0 if untranslated, 0.7–1.0 if translated) → generateReason |

---

## Configuration

Environment variables are defined in `.env`. The template is provided in `.env.example`:

| Variable | Required | Description | Default / Example |
|----------|----------|-------------|-------------------|
| `OLLAMA_API_URL` | Yes | Base URL of your Ollama-compatible API endpoint. Used by both the agent model and the translation scorer's judge model | `https://your-nosana-url.node.k8s.prd.nos.ci/api` |
| `MODEL_NAME_AT_ENDPOINT` | Yes | Model identifier served by the endpoint. Used for `ollama(modelName)` in both the agent and the scorer judge | `gpt-oss:20b` |
| `MASTRA_JWT_SECRET` | Yes | HMAC secret for JWT authentication on the Mastra Studio and `/api/*` routes. In Studio, add header `Authorization: Bearer <jwt>` signed with this secret | (generate a strong random string) |

### Storage

The project uses **LibSQL** (file-based SQLite) for all persistence:

- **Mastra instance storage** (`src/mastra/index.ts`): `file:../mastra.db` — stores observability traces and scorer results
- **Agent memory** (`src/mastra/agents/weather-agent.ts`): `file:../mastra.db` — stores conversation history for context retention

Paths are relative to the `.mastra/output` directory (where the built agent runs from).

### Using a Different AI Provider

The agent and scorer are configured with Ollama via `ollama-ai-provider-v2`, but Mastra supports any [AI SDK-compatible provider](https://sdk.vercel.ai/providers). To switch:

1. Install the provider package (e.g. `npm i @ai-sdk/anthropic`, `npm i @ai-sdk/openai`)
2. Update `src/mastra/agents/weather-agent.ts` to import and use the new provider for the agent `model`
3. Update `src/mastra/scorers/weather-scorer.ts` to use the same provider for the translation scorer's `judge.model`
4. Add any required API keys to your `.env` (e.g. `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`)

---

## Docker

A `Dockerfile` is included for containerized development and deployment.

**Build the image:**

```bash
docker build -t ai-agent-workshop .
```

**Run the container:**

```bash
docker run -p 3000:3000 -p 4111:4111 --env-file .env ai-agent-workshop
```

The container exposes two ports:

| Port | Service |
|------|---------|
| `3000` | API server |
| `4111` | Mastra Playground UI |

The base image is `node:20-alpine`. The container runs `npm run dev` with `HOST=0.0.0.0` and `PORT=4111` so the Playground is accessible from outside the container. Pass your `.env` file with `--env-file` to provide `OLLAMA_API_URL` and `MODEL_NAME_AT_ENDPOINT`.

---

## License

ISC
