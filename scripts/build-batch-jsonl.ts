import fs from 'node:fs/promises';
import path from 'node:path';
import { parseCsv } from './csv';

const provider = (process.env.BATCH_PROVIDER ?? process.env.LLM_PROVIDER ?? 'openai').toLowerCase();
const modelByProvider: Record<string, string> = {
  openai: process.env.OPENAI_MODEL ?? 'gpt-4.1',
  kimi: process.env.KIMI_MODEL ?? process.env.MOONSHOT_MODEL ?? 'kimi-k2-0711-preview',
  minimax: process.env.MINIMAX_MODEL ?? 'MiniMax-M2.7',
};

const declarationSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    declarationName: { type: 'string' },
    customsDeclarationNameEng: { type: 'string' },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
    reviewRequired: { type: 'boolean' },
    reviewReason: { type: 'string' },
  },
  required: [
    'declarationName',
    'customsDeclarationNameEng',
    'confidence',
    'reviewRequired',
    'reviewReason',
  ],
};

const systemPrompt =
  '你是跨境电商/外贸报关品名标准化助手。输出统一后的中英文报关品名，英文全大写，低置信或敏感品类必须标记复核。只返回 JSON，不要输出 Markdown。';

function jsonlLine(row: Record<string, string>, index: number) {
  const inputId = row.input_id || String(index + 1);
  const userContent = JSON.stringify({
    name: row.name,
    nameEng: row.name_eng,
    existingDeclarationVariants: row.existing_declaration_variants,
    existingEngVariants: row.existing_eng_variants,
    rowCount: Number(row.row_count || 0),
  });

  if (provider === 'minimax') {
    return {
      custom_id: `declaration-name-${inputId}`,
      method: 'POST',
      url: '/v1/messages',
      body: {
        model: modelByProvider.minimax,
        max_tokens: 1000,
        temperature: 0.1,
        system: `${systemPrompt}\n字段固定为 declarationName, customsDeclarationNameEng, confidence, reviewRequired, reviewReason。`,
        messages: [{ role: 'user', content: userContent }],
      },
    };
  }

  if (provider === 'kimi') {
    return {
      custom_id: `declaration-name-${inputId}`,
      method: 'POST',
      url: '/v1/chat/completions',
      body: {
        model: modelByProvider.kimi,
        messages: [
          {
            role: 'system',
            content: systemPrompt,
          },
          { role: 'user', content: userContent },
        ],
        temperature: 0,
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'declaration_name_result',
            strict: true,
            schema: declarationSchema,
          },
        },
      },
    };
  }

  return {
    custom_id: `declaration-name-${inputId}`,
    method: 'POST',
    url: '/v1/responses',
    body: {
      model: modelByProvider.openai,
      input: [
        {
          role: 'system',
          content: systemPrompt,
        },
        {
          role: 'user',
          content: userContent,
        },
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'declaration_name_result',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              declarationName: { type: 'string' },
              customsDeclarationNameEng: { type: 'string' },
              confidence: { type: 'number', minimum: 0, maximum: 1 },
              reviewRequired: { type: 'boolean' },
              reviewReason: { type: 'string' },
            },
            required: [
              'declarationName',
              'customsDeclarationNameEng',
              'confidence',
              'reviewRequired',
              'reviewReason',
            ],
          },
        },
      },
    },
  };
}

async function main() {
  if (!modelByProvider[provider]) {
    throw new Error(`Unsupported BATCH_PROVIDER: ${provider}`);
  }

  const csvPath = process.argv[2] ?? path.resolve(process.cwd(), 'dms_declaration_mapping_template.csv');
  const outputPath = process.argv[3] ?? path.resolve(process.cwd(), 'declaration_name_batch.jsonl');
  const rows = parseCsv(await fs.readFile(csvPath, 'utf8'));
  const content = rows.map((row, index) => JSON.stringify(jsonlLine(row, index))).join('\n') + '\n';
  await fs.writeFile(outputPath, content, 'utf8');
  console.log(`Wrote ${rows.length} ${provider} batch requests to ${outputPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
