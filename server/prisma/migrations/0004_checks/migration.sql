-- CreateTable
CREATE TABLE "filing_checks" (
    "id" UUID NOT NULL,
    "filingId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "trigger" TEXT NOT NULL,
    "actorId" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "automated" JSONB NOT NULL,
    "pending" JSONB NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "filing_checks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "filing_checks_filingId_revision_key" ON "filing_checks"("filingId", "revision");

-- AddForeignKey
ALTER TABLE "filing_checks" ADD CONSTRAINT "filing_checks_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "filing_checks" ADD CONSTRAINT "filing_checks_filingId_fkey" FOREIGN KEY ("filingId") REFERENCES "filings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


CREATE FUNCTION prevent_snapshot_changes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Filing check history is immutable';
END $$;
CREATE TRIGGER preserve_checks BEFORE UPDATE OR DELETE ON filing_checks
 FOR EACH ROW EXECUTE FUNCTION prevent_snapshot_changes();
