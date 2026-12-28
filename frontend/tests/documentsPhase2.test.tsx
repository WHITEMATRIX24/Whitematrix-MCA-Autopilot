import { describe, expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { CompanyDocumentsPage } from "../src/pages/CompanyDocumentsPage.js";

describe("Phase 2 — Guided Document Upload Page", () => {
  it("shows multi-label checklist, missing docs, manual confirmation flag, and Extract & Map Data button", () => {
    const onProceed = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(
        <CompanyDocumentsPage
          companies={[
            {
              id: "c-1",
              name: "Alpha Pvt Ltd",
              cin: "U72900MH2020PTC000001",
              companyType: "Private Limited",
              archivedAt: null,
            },
          ]}
          selectedCompanyId="c-1"
          financialYear="2025-26"
          onSelectCompany={vi.fn()}
          documents={[
            {
              id: "d-1",
              companyId: "c-1",
              filename: "combined_scan_001.pdf",
              fileType: "pdf",
              docType: "financial_statement",
              detectedLabels: ["financial_statement", "auditor_report"],
              detectedFormat: "scanned_pdf",
              requiresManualConfirmation: false,
              fileSizeBytes: 51200,
              pageCount: 5,
              scanStatus: "clean",
              processingStatus: "awaiting_review",
              uploadedAt: "2026-12-28T10:00:00Z",
              uploadedBy: "CA Staff",
              pages: [],
            },
            {
              id: "d-2",
              companyId: "c-1",
              filename: "mystery.jpg",
              fileType: "jpg",
              docType: "unclassified",
              detectedLabels: ["unclassified"],
              detectedFormat: "jpg",
              requiresManualConfirmation: true,
              fileSizeBytes: 12400,
              pageCount: 1,
              scanStatus: "clean",
              processingStatus: "awaiting_review",
              uploadedAt: "2026-12-28T10:05:00Z",
              uploadedBy: "CA Staff",
              pages: [],
            },
          ]}
          dataMode="live"
          onCreateCompany={vi.fn()}
          onUploadDocument={vi.fn()}
          onTriggerExtraction={vi.fn()}
          onOpenInReview={vi.fn()}
          onProceedToExtraction={onProceed}
        />,
      );
    });

    expect(container.textContent).toContain("Financial statements");
    expect(container.textContent).toContain("Auditor's report");
    expect(container.textContent).toContain("Board's report");
    expect(container.textContent).toContain("Missing (required)");
    expect(container.textContent).toContain("SCANNED PDF");
    expect(container.textContent).toContain("Manual confirmation needed");

    const proceedBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Extract & Map Data"),
    );
    expect(proceedBtn).toBeDefined();
    act(() => {
      proceedBtn!.click();
    });
    expect(onProceed).toHaveBeenCalledTimes(1);

    act(() => {
      root.unmount();
    });
    container.remove();
  });
});
