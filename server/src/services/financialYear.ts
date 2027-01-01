/** The database row for a year such as 2025-26: 1 April to 31 March. */
export function financialYearRow(companyId: string, label: string) {
  const year = Number(label.slice(0, 4));
  return { companyId, label, start: new Date(Date.UTC(year, 3, 1)), end: new Date(Date.UTC(year + 1, 2, 31)) };
}
