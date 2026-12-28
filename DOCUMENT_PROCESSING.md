> Historical baseline. See [the AOC-4 pilot guide](AOC4_PILOT.md) for the active workflow and limitations.

# MCA document processing

Select a company and target filing in Company Documents. Choose multiple files or drop a batch. The live workspace processes them in sequence. Choose the same company and target in Extraction & Review to compare values. Uploading again creates a new document record.

The existing upload endpoint accepts optional multipart fields `formType` and `formVersion`. The extraction-review endpoint accepts those names as query parameters. Omitting them selects the current DIR-12 profile. The worker records the target in the processing job. It reconciles documents against the newest unarchived filing for that company, form and version. Use one reporting period and one director event at a time. Different directors or periods may appear as conflicts. The system does not infer which event or year the user intends.

## Evidence and review

- Digital PDF pages use embedded text. Pages without text and JPG/PNG images use packaged English Tesseract OCR locally. A page with a digital header and a scanned body can require a separate image upload.
- DOCX reads body paragraphs and tables. XLSX reads worksheet values and cached formula results. CSV expects UTF-8 and comma-separated values. Office images, Excel display formats and complex multi-level headers may require manual review. The source number indicates a PDF page, a worksheet in sheet-file order, or one logical section for DOCX, CSV and single images.
- Classification and extraction use text patterns. Confidence scores are heuristic review indicators. Blank or unmatched mapped fields stay missing. Check the source and units before approving financial values.
- A CA partner or associate must select a candidate or enter a correction. Only reviewed valid fields are available for filling. Promotion to company facts remains a separate operation. Conflicting new evidence reopens the field. Reload the extension after review changes.
- DIR-12 retains its versioned pilot mapping. AOC-4, MGT-7 and MGT-7A contain draft review fields only. They support reviewing and copying verified values in the extension. They do not enable automatic form filling. Attachments, authentication, signing and submission remain manual.

## Verification

Run `npm run build` followed by `npm run test:all`. For database integration, run `sh server/scripts/test-isolated.sh` as a non-root user with PostgreSQL 16 tools available. It initializes a temporary socket-only cluster with synthetic records, applies the initial SQL there and stops it on exit. It leaves the temporary files under /tmp. No deployment migration is required for the new fields.
