import { Injectable } from '@nestjs/common';
import OpenAI from 'openai';
import { config } from '../config';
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
7. 不要输出 HS Code，不要输出解释性长句。`;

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
  private readonly client = new OpenAI({ apiKey: config.openai.apiKey });

  async generate(input: {
    name: string;
    nameEng: string;
    history?: HistoricalVariants;
  }): Promise<GeneratedDeclaration> {
    if (!config.openai.apiKey) {
      throw new Error('OPENAI_API_KEY is required for generation');
    }

    const response = await this.client.responses.create({
      model: config.openai.model,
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
      throw new Error('OpenAI response did not include output_text');
    }

    const parsed = JSON.parse(output) as GeneratedDeclaration;
    return {
      declarationName: parsed.declarationName.trim(),
      customsDeclarationNameEng: parsed.customsDeclarationNameEng.trim().toUpperCase(),
      confidence: parsed.confidence,
      reviewRequired: parsed.reviewRequired,
      reviewReason: parsed.reviewReason.trim(),
    };
  }
}
