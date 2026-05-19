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
  openai: {
    apiKey: string;
    model: string;
    promptVersion: string;
  };
  autoApproveConfidence: number;
  maxBatchResolve: number;
};

function numberFromEnv(name: string, fallback: number): number {
  const value = process.env[name];
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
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
  openai: {
    apiKey: process.env.OPENAI_API_KEY ?? '',
    model: process.env.OPENAI_MODEL ?? 'gpt-4.1',
    promptVersion: process.env.PROMPT_VERSION ?? 'v1',
  },
  autoApproveConfidence: numberFromEnv('AUTO_APPROVE_CONFIDENCE', 0.9),
  maxBatchResolve: numberFromEnv('MAX_BATCH_RESOLVE', 100),
};
