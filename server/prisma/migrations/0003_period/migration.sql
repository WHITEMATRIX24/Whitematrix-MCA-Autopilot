-- AlterTable
ALTER TABLE "documents" ADD COLUMN     "yearLabel" VARCHAR(7);

-- CreateIndex
CREATE INDEX "documents_company_id_yearLabel_archived_at_idx" ON "documents"("company_id", "yearLabel", "archived_at");

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_company_id_yearLabel_fkey" FOREIGN KEY ("company_id", "yearLabel") REFERENCES "financial_years"("companyId", "label") ON DELETE RESTRICT ON UPDATE CASCADE;
