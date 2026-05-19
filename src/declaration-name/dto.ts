export type ResolveInput = {
  name: string;
  nameEng: string;
  shipmentItemId?: number;
};

export type ResolveRequest = {
  items: ResolveInput[];
  createMissing?: boolean;
};

export type GenerateRequest = {
  items: ResolveInput[];
};

export type ApproveRequest = {
  declarationName?: string;
  customsDeclarationNameEng?: string;
  approvedBy: string;
};

export type RejectRequest = {
  rejectedBy: string;
  reason: string;
};

export type WritebackRequest = {
  mappingIds?: number[];
  shipmentItemIds?: number[];
  requestedBy: string;
  includeDeclarationItems?: boolean;
};
