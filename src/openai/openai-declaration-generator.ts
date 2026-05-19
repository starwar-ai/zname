import { Injectable } from '@nestjs/common';
import OpenAI from 'openai';
import { config, LlmProviderConfig } from '../config';
import { GeneratedDeclaration, HistoricalVariants } from '../declaration-name/types';

const systemPrompt = `你是跨境电商/外贸报关品名标准化助手。

任务：根据中文销售名 name、英文销售名 nameEng、历史中文报关候选、历史英文报关候选，输出统一后的中英文报关品名。

规则：
1. 输出品类名，不输出完整销售标题。
2. 删除尺寸、容量、电压、功率、颜色、包装数量、营销词、型号、FSC、规格参数。
3. 保留核心品类、用途和必要材质，例如“塑料工具箱”“园林喷壶”“LED灯”“花园水管”。
4. 零件/耗材/替换件要带上主机品类，例如“碎枝机配件 / GARDEN SHREDDER PARTS”“打草机线包 / GRASS TRIMMER SPOOL”。
5. 英文统一大写，尽量 2-5 个词，中英文语义一致。
6. name 与 nameEng 矛盾、历史候选冲突、看起来像公司名/品牌名时，reviewRequired=true。
7. 不要输出 HS Code，不要输出解释性长句。
8. 必须输出 JSON，不要输出 Markdown。`;

const jsonPromptSuffix = `只返回一个 JSON 对象，字段固定为：
{
  "declarationName": "中文报关品名",
  "customsDeclarationNameEng": "ENGLISH DECLARATION NAME",
  "confidence": 0.95,
  "reviewRequired": false,
  "reviewReason": ""
}`;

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
} as const;

@Injectable()
export class OpenAiDeclarationGenerator {
  async generate(input: {
    name: string;
    nameEng: string;
    history?: HistoricalVariants;
  }): Promise<GeneratedDeclaration> {
    const errors: string[] = [];

    for (const providerName of config.llm.providerOrder) {
      const provider = config.llm.providers[providerName];
      if (!provider) {
        errors.push(`${providerName}: provider is not configured`);
        continue;
      }

      if (!provider.apiKey) {
        errors.push(`${providerName}: api key is not configured`);
        continue;
      }

      try {
        const generated = await this.generateWithProvider(provider, input);
        return {
          ...generated,
          provider: provider.provider,
          model: provider.model,
        };
      } catch (error) {
        errors.push(`${providerName}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    throw new Error(`all llm providers failed: ${errors.join(' | ')}`);
  }

  private async generateWithProvider(
    provider: LlmProviderConfig,
    input: {
      name: string;
      nameEng: string;
      history?: HistoricalVariants;
    },
  ): Promise<GeneratedDeclaration> {
    if (provider.mode === 'responses') {
      return this.generateWithResponses(provider, input);
    }

    if (provider.mode === 'anthropic-json-prompt') {
      return this.generateWithAnthropicMessages(provider, input);
    }

    return this.generateWithChat(provider, input);
  }

  private async generateWithResponses(
    provider: LlmProviderConfig,
    input: {
      name: string;
      nameEng: string;
      history?: HistoricalVariants;
    },
  ): Promise<GeneratedDeclaration> {
    const client = new OpenAI({ apiKey: provider.apiKey, baseURL: provider.baseUrl });
    const response = await client.responses.create({
      model: provider.model,
      input: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: JSON.stringify({
            name: input.name,
            nameEng: input.nameEng,
            existingDeclarationVariants: input.history?.existingDeclarationVariants ?? '',
            existingEngVariants: input.history?.existingEngVariants ?? '',
            rowCount: input.history?.rowCount ?? 0,
          }),
        },
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'declaration_name_result',
          strict: true,
          schema: declarationSchema,
        },
      },
    });

    const output = response.output_text;
    if (!output) {
      throw new Error('response did not include output_text');
    }

    return this.normalizeGenerated(output);
  }

  private async generateWithChat(
    provider: LlmProviderConfig,
    input: {
      name: string;
      nameEng: string;
      history?: HistoricalVariants;
    },
  ): Promise<GeneratedDeclaration> {
    const client = new OpenAI({ apiKey: provider.apiKey, baseURL: provider.baseUrl });
    const userContent = JSON.stringify({
      name: input.name,
      nameEng: input.nameEng,
      existingDeclarationVariants: input.history?.existingDeclarationVariants ?? '',
      existingEngVariants: input.history?.existingEngVariants ?? '',
      rowCount: input.history?.rowCount ?? 0,
    });

    const responseFormat =
      provider.mode === 'chat-json-schema'
        ? {
            type: 'json_schema',
            json_schema: {
              name: 'declaration_name_result',
              strict: true,
              schema: declarationSchema,
            },
          }
        : undefined;

    const response = await client.chat.completions.create({
      model: provider.model,
      messages: [
        {
          role: 'system',
          content: systemPrompt,
        },
        { role: 'user', content: userContent },
      ],
      temperature: provider.temperature ?? 0,
      ...(responseFormat ? { response_format: responseFormat } : {}),
    } as any);

    const output = response.choices[0]?.message?.content;
    if (!output) {
      throw new Error('chat completion did not include message content');
    }

    return this.normalizeGenerated(output);
  }

  private async generateWithAnthropicMessages(
    provider: LlmProviderConfig,
    input: {
      name: string;
      nameEng: string;
      history?: HistoricalVariants;
    },
  ): Promise<GeneratedDeclaration> {
    const baseUrl = (provider.baseUrl ?? 'https://api.minimax.io/anthropic').replace(/\/$/, '');
    const authHeaders: Record<string, string> = provider.apiKey.startsWith('sk-cp-')
      ? { authorization: `Bearer ${provider.apiKey}` }
      : { 'x-api-key': provider.apiKey };
    const response = await fetch(`${baseUrl}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'anthropic-version': '2023-06-01',
        ...authHeaders,
      },
      body: JSON.stringify({
        model: provider.model,
        max_tokens: 1000,
        temperature: provider.temperature ?? 0.1,
        system: `${systemPrompt}\n\n${jsonPromptSuffix}`,
        messages: [
          {
            role: 'user',
            content: JSON.stringify({
              name: input.name,
              nameEng: input.nameEng,
              existingDeclarationVariants: input.history?.existingDeclarationVariants ?? '',
              existingEngVariants: input.history?.existingEngVariants ?? '',
              rowCount: input.history?.rowCount ?? 0,
            }),
          },
        ],
      }),
    });

    const body = await response.text();
    if (!response.ok) {
      throw new Error(`anthropic messages request failed: ${response.status} ${body}`);
    }

    const parsed = JSON.parse(body) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const output = parsed.content?.find((item) => item.type === 'text' || item.text)?.text;
    if (!output) {
      throw new Error('anthropic messages response did not include text content');
    }

    return this.normalizeGenerated(output);
  }

  private normalizeGenerated(output: string): GeneratedDeclaration {
    const parsed = JSON.parse(this.extractJson(output)) as GeneratedDeclaration;
    const confidence = Number(parsed.confidence);

    if (!parsed.declarationName || !parsed.customsDeclarationNameEng || !Number.isFinite(confidence)) {
      throw new Error('llm output failed declaration schema validation');
    }

    return {
      declarationName: parsed.declarationName.trim(),
      customsDeclarationNameEng: parsed.customsDeclarationNameEng.trim().toUpperCase(),
      confidence,
      reviewRequired: Boolean(parsed.reviewRequired),
      reviewReason: (parsed.reviewReason ?? '').trim(),
    };
  }

  private extractJson(output: string): string {
    const trimmed = output.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      return trimmed;
    }

    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return this.extractJson(fenced[1]);
    }

    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return trimmed.slice(firstBrace, lastBrace + 1);
    }

    throw new Error('llm output did not contain a JSON object');
  }
}
