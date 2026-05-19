import fs from 'node:fs/promises';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { config } from '../src/config';

async function main() {
  const migrationPath =
    process.argv[2] ?? path.resolve(process.cwd(), 'sql/migrations/001_declaration_name_service.sql');
  const sql = await fs.readFile(migrationPath, 'utf8');
  const connection = await mysql.createConnection({
    ...config.mysql,
    multipleStatements: true,
    charset: 'utf8mb4',
  });

  await connection.query(sql);
  await connection.end();
  console.log(`Applied migration: ${migrationPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
