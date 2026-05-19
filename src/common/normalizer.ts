export function normalizeName(value: string | null | undefined): string {
  if (!value) return '';

  return value
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[，。；：、]+/g, ',')
    .toLowerCase();
}

export function mappingKey(name: string, nameEng: string): string {
  return `${normalizeName(name)}::${normalizeName(nameEng)}`;
}
