import 'dotenv/config';

export type AppConfig = {
  port: number;
  mysql: {
    host: string;
    port: number;
    user: string;
    password: string;
    database: string;
  };
  llm: {
    providerOrder: string[];
    promptVersion: string;
    providers: Record<string, LlmProviderConfig>;
  };
  autoApproveConfidence: number;
  maxBatchResolve: number;
};

export type LlmProviderConfig = {
  provider: string;
  apiKey: string;
  model: string;
  baseUrl?: string;
  mode: 'responses' | 'chat-json-schema' | 'anthropic-json-prompt';
  temperature?: number;
};

function numberFromEnv(name: string, fallback: number): number {
  const value = process.env[name];
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function providerOrderFromEnv(): string[] {
  const value = process.env.LLM_PROVIDER_ORDER ?? process.env.LLM_PROVIDER ?? 'openai';
  return value
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export const config: AppConfig = {
  port: numberFromEnv('PORT', 3007),
  mysql: {
    host: process.env.MYSQL_HOST ?? '127.0.0.1',
    port: numberFromEnv('MYSQL_PORT', 3306),
    user: process.env.MYSQL_USER ?? 'root',
    password: process.env.MYSQL_PASSWORD ?? '',
    database: process.env.MYSQL_DATABASE ?? 'foreign_trade',
  },
  llm: {
    providerOrder: providerOrderFromEnv(),
    promptVersion: process.env.PROMPT_VERSION ?? 'v1',
    providers: {
      openai: {
        provider: 'openai',
        apiKey: process.env.OPENAI_API_KEY ?? '',
        model: process.env.OPENAI_MODEL ?? 'gpt-4.1',
        mode: 'responses',
      },
      kimi: {
        provider: 'kimi',
        apiKey: process.env.KIMI_API_KEY ?? process.env.MOONSHOT_API_KEY ?? '',
        model: process.env.KIMI_MODEL ?? process.env.MOONSHOT_MODEL ?? 'kimi-k2-0711-preview',
        baseUrl: process.env.KIMI_BASE_URL ?? process.env.MOONSHOT_BASE_URL ?? 'https://api.moonshot.cn/v1',
        mode: 'chat-json-schema',
        temperature: numberFromEnv('KIMI_TEMPERATURE', 1),
      },
      minimax: {
        provider: 'minimax',
        apiKey: process.env.MINIMAX_API_KEY ?? '',
        model: process.env.MINIMAX_MODEL ?? 'MiniMax-M2.7',
        baseUrl: process.env.MINIMAX_BASE_URL ?? 'https://api.minimax.io/anthropic',
        mode: 'anthropic-json-prompt',
        temperature: numberFromEnv('MINIMAX_TEMPERATURE', 0.1),
      },
    },
  },
  autoApproveConfidence: numberFromEnv('AUTO_APPROVE_CONFIDENCE', 0.9),
  maxBatchResolve: numberFromEnv('MAX_BATCH_RESOLVE', 100),
};
