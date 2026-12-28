/**
 * Archival guard: archived companies cannot receive new filings or documents,
 * while historical records remain readable by authorised users.
 */
export class ArchivedResourceError extends Error {
  readonly statusCode = 409;

  constructor(message: string) {
    super(message);
    this.name = "ArchivedResourceError";
  }
}

export function assertCompanyNotArchived(company: {
  id: string;
  archivedAt: Date | null;
}): void {
  if (company.archivedAt !== null) {
    throw new ArchivedResourceError(
      `Company ${company.id} is archived and cannot accept new documents or filings.`,
    );
  }
}
