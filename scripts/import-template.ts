import fs from 'node:fs/promises';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { config } from '../src/config';
import { normalizeName } from '../src/common/normalizer';
import { parseCsv } from './csv';

async function main() {
  const csvPath = process.argv[2] ?? path.resolve(process.cwd(), 'dms_declaration_mapping_template.csv');
  const content = await fs.readFile(csvPath, 'utf8');
  const rows = parseCsv(content);
  const pool = mysql.createPool({ ...config.mysql, charset: 'utf8mb4' });

  let imported = 0;
  for (const row of rows) {
    const name = row.name?.trim();
    const nameEng = row.name_eng?.trim();
    if (!name || !nameEng) continue;

    await pool.execute(
      `INSERT INTO declaration_name_mapping
         (normalized_name, normalized_name_eng, raw_name, raw_name_eng, row_count,
          existing_declaration_variants, existing_eng_variants, source, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'template', 'PENDING')
       ON DUPLICATE KEY UPDATE
          row_count = VALUES(row_count),
          existing_declaration_variants = VALUES(existing_declaration_variants),
          existing_eng_variants = VALUES(existing_eng_variants),
          updated_at = NOW()`,
      [
        normalizeName(name),
        normalizeName(nameEng),
        name,
        nameEng,
        Number(row.row_count || 0),
        row.existing_declaration_variants || null,
        row.existing_eng_variants || null,
      ],
    );
    imported += 1;
  }

  await pool.end();
  console.log(`Imported ${imported} declaration name mappings from ${csvPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
