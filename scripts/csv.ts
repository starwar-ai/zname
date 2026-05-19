export type CsvRow = Record<string, string>;

export function parseCsv(content: string): CsvRow[] {
  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;

  for (let index = 0; index < content.length; index += 1) {
    const char = content[index];
    const next = content[index + 1];

    if (char === '"' && inQuotes && next === '"') {
      field += '"';
      index += 1;
      continue;
    }

    if (char === '"') {
      inQuotes = !inQuotes;
      continue;
    }

    if (char === ',' && !inQuotes) {
      row.push(field);
      field = '';
      continue;
    }

    if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && next === '\n') index += 1;
      row.push(field);
      field = '';
      if (row.some((value) => value.length > 0)) rows.push(row);
      row = [];
      continue;
    }

    field += char;
  }

  row.push(field);
  if (row.some((value) => value.length > 0)) rows.push(row);

  const [headers, ...dataRows] = rows;
  if (!headers) return [];

  const normalizedHeaders = headers.map((header) => header.replace(/^\uFEFF/, '').trim());

  return dataRows.map((values) => {
    const record: CsvRow = {};
    normalizedHeaders.forEach((header, index) => {
      record[header] = values[index] ?? '';
    });
    return record;
  });
}
