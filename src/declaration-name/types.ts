export type MappingStatus = 'PENDING' | 'GENERATING' | 'APPROVED' | 'REVIEW_REQUIRED' | 'REJECTED' | 'FAILED';

export type DeclarationMapping = {
  id: number;
  normalized_name: string;
  normalized_name_eng: string;
  raw_name: string;
  raw_name_eng: string;
  declaration_name: string | null;
  customs_declaration_name_eng: string | null;
  confidence: string | number | null;
  review_required: 0 | 1;
  review_reason: string | null;
  status: MappingStatus;
  prompt_version: string | null;
  model_version: string | null;
};

export type GeneratedDeclaration = {
  declarationName: string;
  customsDeclarationNameEng: string;
  confidence: number;
  reviewRequired: boolean;
  reviewReason: string;
  provider?: string;
  model?: string;
};

export type HistoricalVariants = {
  existingDeclarationVariants?: string;
  existingEngVariants?: string;
  rowCount?: number;
};
