import { config } from '../config';
import { GeneratedDeclaration } from './types';

const forcedReviewWords = [
  '电池',
  '充电器',
  '刀片',
  '液体',
  '喷雾',
  '配件',
  'battery',
  'charger',
  'blade',
  'liquid',
  'spray',
  'parts',
];

export type ReviewDecision = {
  status: 'APPROVED' | 'REVIEW_REQUIRED';
  reviewRequired: boolean;
  reviewReason: string;
};

export function applyReviewRules(input: {
  name: string;
  nameEng: string;
  generated: GeneratedDeclaration;
}): ReviewDecision {
  const generated = input.generated;
  const reasons: string[] = [];
  const combinedText = [
    input.name,
    input.nameEng,
    generated.declarationName,
    generated.customsDeclarationNameEng,
  ]
    .join(' ')
    .toLowerCase();

  if (!generated.declarationName || !generated.customsDeclarationNameEng) {
    reasons.push('中英文报关名不能为空');
  }

  if (generated.customsDeclarationNameEng !== generated.customsDeclarationNameEng.toUpperCase()) {
    reasons.push('英文报关名必须全大写');
  }

  if (generated.confidence < config.autoApproveConfidence) {
    reasons.push(`模型置信度低于 ${config.autoApproveConfidence}`);
  }

  if (generated.reviewRequired && generated.reviewReason) {
    reasons.push(generated.reviewReason);
  }

  if (forcedReviewWords.some((word) => combinedText.includes(word))) {
    reasons.push('命中强制复核品类关键词');
  }

  if (generated.declarationName.length > 100 || generated.customsDeclarationNameEng.length > 100) {
    reasons.push('报关名长度超限');
  }

  if (reasons.length > 0) {
    return {
      status: 'REVIEW_REQUIRED',
      reviewRequired: true,
      reviewReason: Array.from(new Set(reasons)).join('；'),
    };
  }

  return {
    status: 'APPROVED',
    reviewRequired: false,
    reviewReason: '',
  };
}
