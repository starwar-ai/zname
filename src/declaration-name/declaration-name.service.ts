import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { MYSQL_POOL } from '../db/mysql.module';
import { config } from '../config';
import { normalizeName } from '../common/normalizer';
import { OpenAiDeclarationGenerator } from '../openai/openai-declaration-generator';
import { applyReviewRules } from './review-rules';
import { ApproveRequest, RejectRequest, ResolveInput, ResolveRequest, WritebackRequest } from './dto';
import { DeclarationMapping } from './types';

type MappingRow = DeclarationMapping & RowDataPacket & {
  row_count: number;
  existing_declaration_variants: string | null;
  existing_eng_variants: string | null;
};

@Injectable()
export class DeclarationNameService {
  constructor(
    @Inject(MYSQL_POOL) private readonly pool: Pool,
    private readonly generator: OpenAiDeclarationGenerator,
  ) {}

  async resolve(request: ResolveRequest) {
    this.assertResolveItems(request.items);
    const mappings = await Promise.all(request.items.map((item) => this.ensureMapping(item)));
    const missing = mappings.filter((mapping) => mapping.status === 'PENDING' || mapping.status === 'FAILED');
    let jobId: number | null = null;

    if (request.createMissing !== false && missing.length > 0) {
      jobId = await this.createJobForMappingIds(missing.map((mapping) => mapping.id));
      void this.processJob(jobId);
    }

    return {
      jobId,
      items: mappings.map((mapping) => this.toResponse(mapping)),
    };
  }

  async createGenerationJob(items: ResolveInput[]) {
    this.assertResolveItems(items);
    const mappings = await Promise.all(items.map((item) => this.ensureMapping(item)));
    const jobId = await this.createJobForMappingIds(mappings.map((mapping) => mapping.id));
    void this.processJob(jobId);
    return { jobId, inputCount: mappings.length };
  }

  async getJob(jobId: number) {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      'SELECT * FROM declaration_name_generation_job WHERE id = ?',
      [jobId],
    );
    if (rows.length === 0) throw new NotFoundException('generation job not found');

    const [items] = await this.pool.query<RowDataPacket[]>(
      `SELECT ji.id, ji.mapping_id, ji.status, ji.error_message, m.raw_name, m.raw_name_eng,
              m.declaration_name, m.customs_declaration_name_eng, m.review_required, m.review_reason
         FROM declaration_name_generation_job_item ji
         JOIN declaration_name_mapping m ON m.id = ji.mapping_id
        WHERE ji.job_id = ?
        ORDER BY ji.id`,
      [jobId],
    );

    return { ...rows[0], items };
  }

  async getReviews(input: { limit: number; offset: number; keyword?: string }) {
    const limit = Math.min(Math.max(input.limit || 50, 1), 200);
    const offset = Math.max(input.offset || 0, 0);
    const params: Array<string | number> = [];
    let where = "WHERE status = 'REVIEW_REQUIRED'";

    if (input.keyword) {
      where += ` AND (raw_name LIKE ? OR raw_name_eng LIKE ? OR review_reason LIKE ?)`;
      const keyword = `%${input.keyword}%`;
      params.push(keyword, keyword, keyword);
    }

    params.push(limit, offset);
    const [rows] = await this.pool.query<MappingRow[]>(
      `SELECT * FROM declaration_name_mapping ${where} ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
      params,
    );

    return { items: rows.map((row) => this.toResponse(row)) };
  }

  async approve(mappingId: number, request: ApproveRequest) {
    const mapping = await this.getMappingOrThrow(mappingId);
    const declarationName = request.declarationName?.trim() || mapping.declaration_name;
    const customsDeclarationNameEng =
      request.customsDeclarationNameEng?.trim().toUpperCase() || mapping.customs_declaration_name_eng;

    if (!declarationName || !customsDeclarationNameEng) {
      throw new BadRequestException('declarationName and customsDeclarationNameEng are required');
    }

    await this.pool.execute(
      `UPDATE declaration_name_mapping
          SET declaration_name = ?,
              customs_declaration_name_eng = ?,
              review_required = 0,
              review_reason = '',
              status = 'APPROVED',
              approved_by = ?,
              approved_at = NOW()
        WHERE id = ?`,
      [declarationName, customsDeclarationNameEng, request.approvedBy, mappingId],
    );

    await this.audit(mappingId, 'APPROVE', request.approvedBy, mapping, {
      declarationName,
      customsDeclarationNameEng,
      status: 'APPROVED',
    });

    return this.getMappingOrThrow(mappingId);
  }

  async reject(mappingId: number, request: RejectRequest) {
    const mapping = await this.getMappingOrThrow(mappingId);
    await this.pool.execute(
      `UPDATE declaration_name_mapping
          SET status = 'REJECTED',
              review_required = 1,
              rejected_by = ?,
              rejected_at = NOW(),
              reject_reason = ?
        WHERE id = ?`,
      [request.rejectedBy, request.reason, mappingId],
    );

    await this.audit(mappingId, 'REJECT', request.rejectedBy, mapping, {
      status: 'REJECTED',
      reason: request.reason,
    });

    return this.getMappingOrThrow(mappingId);
  }

  async writeback(request: WritebackRequest) {
    if ((!request.mappingIds || request.mappingIds.length === 0) && (!request.shipmentItemIds || request.shipmentItemIds.length === 0)) {
      throw new BadRequestException('mappingIds or shipmentItemIds is required');
    }

    const shipmentParams: Array<number | string> = [];
    const mappingFilter = this.inClause('m.id', request.mappingIds, shipmentParams);
    const shipmentFilter = this.inClause('i.id', request.shipmentItemIds, shipmentParams);
    const filters = [mappingFilter, shipmentFilter].filter(Boolean).join(' AND ');

    const [shipmentResult] = await this.pool.execute<ResultSetHeader>(
      `UPDATE dms_shipment_item i
          JOIN declaration_name_mapping m
            ON LOWER(TRIM(i.name)) = m.normalized_name
           AND LOWER(TRIM(i.name_eng)) = m.normalized_name_eng
         SET i.declaration_name = m.declaration_name,
             i.customs_declaration_name_eng = m.customs_declaration_name_eng
       WHERE m.status = 'APPROVED'
         AND m.review_required = 0
         ${filters ? `AND ${filters}` : ''}`,
      shipmentParams,
    );

    let declarationItemsAffected = 0;
    if (request.includeDeclarationItems && request.mappingIds && request.mappingIds.length > 0) {
      const declarationParams: Array<number | string> = [];
      const declarationMappingFilter = this.inClause('m.id', request.mappingIds, declarationParams);
      const [declarationResult] = await this.pool.execute<ResultSetHeader>(
        `UPDATE dms_declaration_item i
            JOIN declaration_name_mapping m
              ON LOWER(TRIM(i.name)) = m.normalized_name
             AND LOWER(TRIM(i.name_eng)) = m.normalized_name_eng
           SET i.declaration_name = m.declaration_name,
               i.customs_declaration_name_eng = m.customs_declaration_name_eng
         WHERE m.status = 'APPROVED'
           AND m.review_required = 0
           ${declarationMappingFilter ? `AND ${declarationMappingFilter}` : ''}`,
        declarationParams,
      );
      declarationItemsAffected = declarationResult.affectedRows;
    }

    await this.pool.execute(
      `INSERT INTO declaration_name_audit_log (mapping_id, action, actor, note, after_json)
       VALUES (NULL, 'WRITEBACK', ?, ?, JSON_OBJECT('shipmentItemsAffected', ?, 'declarationItemsAffected', ?))`,
      [
        request.requestedBy,
        `mappingIds=${request.mappingIds?.join(',') ?? ''}; shipmentItemIds=${request.shipmentItemIds?.join(',') ?? ''}`,
        shipmentResult.affectedRows,
        declarationItemsAffected,
      ],
    );

    return {
      shipmentItemsAffected: shipmentResult.affectedRows,
      declarationItemsAffected,
    };
  }

  private async processJob(jobId: number) {
    await this.pool.execute(
      `UPDATE declaration_name_generation_job SET status = 'RUNNING', started_at = NOW() WHERE id = ?`,
      [jobId],
    );

    const [items] = await this.pool.query<Array<RowDataPacket & { id: number; mapping_id: number }>>(
      `SELECT id, mapping_id FROM declaration_name_generation_job_item WHERE job_id = ? ORDER BY id`,
      [jobId],
    );

    let successCount = 0;
    let failedCount = 0;
    let reviewCount = 0;

    for (const item of items) {
      const mapping = await this.getMappingOrThrow(item.mapping_id);
      try {
        await this.pool.execute(
          `UPDATE declaration_name_mapping SET status = 'GENERATING', error_message = NULL WHERE id = ?`,
          [mapping.id],
        );

        const generated = await this.generator.generate({
          name: mapping.raw_name,
          nameEng: mapping.raw_name_eng,
          history: {
            rowCount: mapping.row_count,
            existingDeclarationVariants: mapping.existing_declaration_variants ?? '',
            existingEngVariants: mapping.existing_eng_variants ?? '',
          },
        });
        const decision = applyReviewRules({
          name: mapping.raw_name,
          nameEng: mapping.raw_name_eng,
          generated,
        });

        await this.pool.execute(
          `UPDATE declaration_name_mapping
              SET declaration_name = ?,
                  customs_declaration_name_eng = ?,
                  confidence = ?,
                  review_required = ?,
                  review_reason = ?,
                  status = ?,
                  prompt_version = ?,
                  model_version = ?
            WHERE id = ?`,
          [
            generated.declarationName,
            generated.customsDeclarationNameEng,
            generated.confidence,
            decision.reviewRequired ? 1 : 0,
            decision.reviewReason,
            decision.status,
            config.llm.promptVersion,
            `${generated.provider ?? 'unknown'}:${generated.model ?? 'unknown'}`,
            mapping.id,
          ],
        );
        await this.pool.execute(
          `UPDATE declaration_name_generation_job_item SET status = 'SUCCESS' WHERE id = ?`,
          [item.id],
        );
        await this.audit(mapping.id, 'MODEL_GENERATE', 'system', mapping, generated);

        successCount += 1;
        if (decision.reviewRequired) reviewCount += 1;
      } catch (error) {
        failedCount += 1;
        const message = this.sanitizeProviderError(error instanceof Error ? error.message : String(error));
        await this.pool.execute(
          `UPDATE declaration_name_mapping SET status = 'FAILED', error_message = ? WHERE id = ?`,
          [message, mapping.id],
        );
        await this.pool.execute(
          `UPDATE declaration_name_generation_job_item SET status = 'FAILED', error_message = ? WHERE id = ?`,
          [message, item.id],
        );
      }
    }

    await this.pool.execute(
      `UPDATE declaration_name_generation_job
          SET status = ?,
              success_count = ?,
              failed_count = ?,
              review_count = ?,
              finished_at = NOW()
        WHERE id = ?`,
      [failedCount > 0 ? 'FAILED' : 'COMPLETED', successCount, failedCount, reviewCount, jobId],
    );
  }

  private assertResolveItems(items: ResolveInput[] | undefined) {
    if (!items || !Array.isArray(items) || items.length === 0) {
      throw new BadRequestException('items is required');
    }
    if (items.length > config.maxBatchResolve) {
      throw new BadRequestException(`items cannot exceed ${config.maxBatchResolve}`);
    }
    for (const item of items) {
      if (!item.name?.trim() || !item.nameEng?.trim()) {
        throw new BadRequestException('name and nameEng are required for every item');
      }
    }
  }

  private async ensureMapping(item: ResolveInput): Promise<MappingRow> {
    const normalizedName = normalizeName(item.name);
    const normalizedNameEng = normalizeName(item.nameEng);
    const [existing] = await this.pool.query<MappingRow[]>(
      `SELECT * FROM declaration_name_mapping WHERE normalized_name = ? AND normalized_name_eng = ?`,
      [normalizedName, normalizedNameEng],
    );

    if (existing.length > 0) return existing[0];

    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO declaration_name_mapping
         (normalized_name, normalized_name_eng, raw_name, raw_name_eng, source, status)
       VALUES (?, ?, ?, ?, 'api', 'PENDING')`,
      [normalizedName, normalizedNameEng, item.name.trim(), item.nameEng.trim()],
    );

    return this.getMappingOrThrow(result.insertId);
  }

  private async createJobForMappingIds(mappingIds: number[]): Promise<number> {
    const uniqueMappingIds = Array.from(new Set(mappingIds));
    const [jobResult] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO declaration_name_generation_job (input_count) VALUES (?)`,
      [uniqueMappingIds.length],
    );

    for (const mappingId of uniqueMappingIds) {
      await this.pool.execute(
        `INSERT IGNORE INTO declaration_name_generation_job_item (job_id, mapping_id) VALUES (?, ?)`,
        [jobResult.insertId, mappingId],
      );
    }

    return jobResult.insertId;
  }

  private async getMappingOrThrow(mappingId: number): Promise<MappingRow> {
    const [rows] = await this.pool.query<MappingRow[]>(
      `SELECT * FROM declaration_name_mapping WHERE id = ?`,
      [mappingId],
    );
    if (rows.length === 0) throw new NotFoundException('mapping not found');
    return rows[0];
  }

  private async audit(
    mappingId: number,
    action: string,
    actor: string,
    before: unknown,
    after: unknown,
    note = '',
  ) {
    await this.pool.execute(
      `INSERT INTO declaration_name_audit_log (mapping_id, action, actor, before_json, after_json, note)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [mappingId, action, actor, JSON.stringify(before), JSON.stringify(after), note],
    );
  }

  private toResponse(mapping: MappingRow) {
    return {
      id: mapping.id,
      name: mapping.raw_name,
      nameEng: mapping.raw_name_eng,
      declarationName: mapping.declaration_name,
      customsDeclarationNameEng: mapping.customs_declaration_name_eng,
      confidence: mapping.confidence === null ? null : Number(mapping.confidence),
      reviewRequired: Boolean(mapping.review_required),
      reviewReason: mapping.review_reason ?? '',
      status: mapping.status,
      promptVersion: mapping.prompt_version,
      modelVersion: mapping.model_version,
    };
  }

  private inClause(column: string, values: number[] | undefined, params: Array<number | string>) {
    if (!values || values.length === 0) return '';
    const cleanValues = values.map(Number).filter(Number.isFinite);
    if (cleanValues.length === 0) return '';
    params.push(...cleanValues);
    return `${column} IN (${cleanValues.map(() => '?').join(',')})`;
  }

  private sanitizeProviderError(message: string): string {
    return message
      .replace(/org-[a-zA-Z0-9]+/g, 'org-<redacted>')
      .replace(/ak-[a-zA-Z0-9]+/g, 'ak-<redacted>')
      .replace(/sk-[a-zA-Z0-9_-]+/g, 'sk-<redacted>');
  }
}
