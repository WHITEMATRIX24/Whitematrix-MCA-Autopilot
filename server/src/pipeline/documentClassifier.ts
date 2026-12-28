import type { AllowedFileType } from "../services/storageService.js";

export type DocumentCategoryLabel =
  | "previous_roc_filing"
  | "balance_sheet"
  | "profit_and_loss"
  | "trial_balance"
  | "financial_schedules"
  | "cash_flow_statement"
  | "auditor_report"
  | "board_report"
  | "fixed_asset_schedule"
  | "tax_calculation"
  | "company_master"
  | "director_auditor_info"
  | "statutory_supporting"
  // Legacy aliases retained for full backward compatibility with existing UI/tests
  | "financial_statement"
  | "trial_balance_schedule"
  | "agm_notice"
  | "board_resolution"
  | "director_appointment"
  | "unclassified";

export type DetectedDocumentFormat =
  | "digital_pdf"
  | "scanned_pdf"
  | "mixed_pdf"
  | "xlsx"
  | "docx"
  | "jpg"
  | "png"
  | "csv";

export interface DocumentSegmentClassification {
  index: number;
  kind: "page" | "worksheet" | "section";
  label?: string;
  method?: "pdf_text" | "office_text" | "tesseract_ocr";
  primaryType: DocumentCategoryLabel;
  categories: DocumentCategoryLabel[];
  confidence: number;
}

export interface ContentClassificationResult {
  detectedFormat: DetectedDocumentFormat;
  primaryType: DocumentCategoryLabel;
  labels: DocumentCategoryLabel[];
  categories: DocumentCategoryLabel[];
  confidence: number;
  requiresManualConfirmation: boolean;
  reasons: string[];
  segments: DocumentSegmentClassification[];
}

interface RuleDef {
  label: Exclude<DocumentCategoryLabel, "unclassified">;
  patterns: RegExp[];
  minMatches: number;
  confidence: number;
  reason: string;
}

const CONTENT_RULES: RuleDef[] = [
  {
    label: "previous_roc_filing",
    patterns: [
      /\bform\s+(?:no\.?\s*)?aoc[- ]4\b/i,
      /\beform\s+service\s+request\s+number\b/i,
      /\bcorporate\s+identity\s+number\b/i,
      /\bsrn\s+of\s+form\s+adt[- ]1\b/i,
      /\badt[- ]1\s+srn\b/i,
      /\bdirector\s+din\b/i,
      /\bauditor\s+frn\b/i,
    ],
    minMatches: 2,
    confidence: 0.94,
    reason: "Matched MCA Form AOC-4 layout headers",
  },
  {
    label: "balance_sheet",
    patterns: [
      /\bbalance\s+sheet\b/i,
      /\bequity\s+and\s+liabilities\b/i,
      /\bshareholders['’]?\s+funds\b/i,
      /\bnon[- ]current\s+(?:liabilities|assets)\b/i,
      /\bcurrent\s+(?:liabilities|assets)\b/i,
      /\btotal\s+assets\b/i,
      /\btotal\s+equity\b/i,
      /\btotal\s+liabilities\b/i,
    ],
    minMatches: 2,
    confidence: 0.92,
    reason: "Matched Balance Sheet structure",
  },
  {
    label: "profit_and_loss",
    patterns: [
      /\bstatement\s+of\s+profit\s+and\s+loss\b/i,
      /\bprofit\s+(?:and|&)\s+loss\b/i,
      /\brevenue\s+from\s+operations\b/i,
      /\bearnings?\s+per\s+(?:equity\s+)?share\b/i,
      /\bprofit\s+before\s+tax\b/i,
      /\bprofit\s+after\s+tax\b/i,
      /\btotal\s+income\b/i,
      /\btotal\s+expenses\b/i,
      /\bturnover\b/i,
    ],
    minMatches: 2,
    confidence: 0.92,
    reason: "Matched Profit & Loss captions",
  },
  {
    label: "cash_flow_statement",
    patterns: [
      /\bcash\s+flow\s+statement\b/i,
      /\boperating\s+activities\b/i,
      /\binvesting\s+activities\b/i,
      /\bfinancing\s+activities\b/i,
      /\bcash\s+and\s+cash\s+equivalents\b/i,
    ],
    minMatches: 2,
    confidence: 0.91,
    reason: "Matched Cash Flow Statement sections",
  },
  {
    label: "trial_balance",
    patterns: [
      /\btrial\s+balance\b/i,
      /\bopening\s+balance\b/i,
      /\bclosing\s+balance\b/i,
      /\bdebit\b/i,
      /\bcredit\b/i,
    ],
    minMatches: 2,
    confidence: 0.9,
    reason: "Matched Trial Balance debit/credit columns",
  },
  {
    label: "fixed_asset_schedule",
    patterns: [
      /\bfixed\s+assets?\b/i,
      /\bproperty,?\s+plant\s+and\s+equipment\b/i,
      /\bgross\s+block\b/i,
      /\bdepreciation\s+(?:block|for\s+the\s+year)\b/i,
      /\bnet\s+block\b/i,
      /\bwdv\b/i,
    ],
    minMatches: 2,
    confidence: 0.9,
    reason: "Matched Fixed Asset / Depreciation schedule",
  },
  {
    label: "tax_calculation",
    patterns: [
      /\bdeferred\s+tax\b/i,
      /\bcurrent\s+tax\b/i,
      /\bincome\s+tax\s+(?:computation|calculation|provision|expense)\b/i,
      /\bmat\s+credit\b/i,
      /\btax\s+audit\b/i,
    ],
    minMatches: 2,
    confidence: 0.87,
    reason: "Matched tax computation / deferred tax terms",
  },
  {
    label: "financial_schedules",
    patterns: [
      /\bnotes\s+to\s+(?:accounts|financial\s+statements)\b/i,
      /\bnote\s+no\.?\s*\d+\b/i,
      /\bshare\s+capital\s+schedule\b/i,
      /\btrade\s+receivables\s+ageing\b/i,
      /\btrade\s+payables\s+ageing\b/i,
      /\bpl\s+sch\b/i,
    ],
    minMatches: 1,
    confidence: 0.85,
    reason: "Matched Notes to Accounts / supporting financial schedules",
  },
  {
    label: "auditor_report",
    patterns: [
      /\bindependent\s+auditor['’]?s\s+report\b/i,
      /\bbasis\s+for\s+(?:qualified\s+|adverse\s+)?opinion\b/i,
      /\breport\s+on\s+other\s+legal\s+and\s+regulatory\s+requirements\b/i,
      /\bsection\s+143\s*\(\s*3\s*\)/i,
      /\btrue\s+and\s+fair\s+view\b/i,
      /\bauditor\s+opinion\b/i,
      /\budin\b/i,
      /\bcaro\b/i,
    ],
    minMatches: 2,
    confidence: 0.92,
    reason: "Matched Independent Auditor's Report clauses",
  },
  {
    label: "board_report",
    patterns: [
      /\bboard['’]?\s*s?\s+report\b/i,
      /\bdirectors['’]?\s+report\b/i,
      /\bdirectors['’]?\s+responsibility\s+statement\b/i,
      /\bboard\s+meeting\s+(?:count|dates)\b/i,
      /\bconservation\s+of\s+energy\b/i,
      /\btechnology\s+absorption\b/i,
      /\bmaternity\s+benefit\s+act\b/i,
      /\binternal\s+complaints\s+committee\b/i,
    ],
    minMatches: 2,
    confidence: 0.9,
    reason: "Matched Board's / Directors' Report disclosures",
  },
  {
    label: "company_master",
    patterns: [
      /\bcertificate\s+of\s+incorporation\b/i,
      /\bcompany\s+master\s+data\b/i,
      /\bmemorandum\s+of\s+association\b/i,
      /\barticles\s+of\s+association\b/i,
      /\bregistered\s+office\s+address\b/i,
    ],
    minMatches: 1,
    confidence: 0.84,
    reason: "Matched company master / incorporation records",
  },
  {
    label: "director_auditor_info",
    patterns: [
      /\bform\s+dir[- ]2\b/i,
      /\bconsent\s+to\s+act\s+as\s+director\b/i,
      /\bform\s+adt[- ]1\b/i,
      /\bappointment\s+of\s+auditor\b/i,
      /\bdirector\s+identification\s+number\b/i,
      /\bfirm\s+registration\s+number\b/i,
    ],
    minMatches: 1,
    confidence: 0.88,
    reason: "Matched director/auditor statutory information",
  },
  {
    label: "statutory_supporting",
    patterns: [
      /\bnotice\s+of\s+(?:the\s+)?(?:\d+(?:st|nd|rd|th)\s+)?annual\s+general\s+meeting\b/i,
      /\bminutes\s+of\s+(?:the\s+)?(?:annual\s+general|board)\s+meeting\b/i,
      /\bcertified\s+true\s+copy\s+of\s+(?:the\s+)?(?:board\s+)?resolution\b/i,
      /\bresolved\s+(?:further\s+)?that\b/i,
      /\bby\s+order\s+of\s+the\s+board\b/i,
      /\bordinary\s+business\b/i,
    ],
    minMatches: 1,
    confidence: 0.83,
    reason: "Matched AGM notice, minutes, or board resolution wording",
  },
];

// Backward-compatible legacy grouping rules so existing UI/tests still see expected rollup labels
const LEGACY_RULES: RuleDef[] = [
  {
    label: "financial_statement",
    patterns: [
      /\bbalance\s+sheet\b/i,
      /\bstatement\s+of\s+profit\s+and\s+loss\b/i,
      /\bequity\s+and\s+liabilities\b/i,
      /\brevenue\s+from\s+operations\b/i,
      /\bshare\s+capital\b/i,
    ],
    minMatches: 2,
    confidence: 0.91,
    reason: "Matched financial statement headings",
  },
  {
    label: "trial_balance_schedule",
    patterns: [
      /\btrial\s+balance\b/i,
      /\bopening\s+balance\b/i,
      /\bclosing\s+balance\b/i,
      /\bdebit\b/i,
      /\bcredit\b/i,
      /\bnotes\s+to\s+(?:accounts|financial\s+statements)\b/i,
      /\bgross\s+block\b/i,
      /\bdepreciation\s+block\b/i,
    ],
    minMatches: 2,
    confidence: 0.88,
    reason: "Matched trial balance / schedule headings",
  },
  {
    label: "agm_notice",
    patterns: [
      /\bnotice\s+of\s+(?:the\s+)?(?:\d+(?:st|nd|rd|th)\s+)?annual\s+general\s+meeting\b/i,
      /\bminutes\s+of\s+(?:the\s+)?annual\s+general\s+meeting\b/i,
      /\bordinary\s+business\b/i,
    ],
    minMatches: 1,
    confidence: 0.82,
    reason: "Matched AGM notice / minutes wording",
  },
  {
    label: "board_resolution",
    patterns: [
      /\bcertified\s+true\s+copy\s+of\s+(?:the\s+)?(?:board\s+)?resolution\b/i,
      /\bresolved\s+(?:further\s+)?that\b/i,
      /\bby\s+order\s+of\s+the\s+board\b/i,
    ],
    minMatches: 2,
    confidence: 0.87,
    reason: "Matched board resolution wording",
  },
  {
    label: "director_appointment",
    patterns: [
      /\bform\s+dir[- ]2\b/i,
      /\bconsent\s+to\s+act\s+as\s+director\b/i,
      /\bform\s+adt[- ]1\b/i,
      /\bappointment\s+of\s+auditor\b/i,
    ],
    minMatches: 1,
    confidence: 0.88,
    reason: "Matched director/auditor appointment wording",
  },
];

function classifyTextBlock(corpus: string) {
  const matched: Array<{
    label: Exclude<DocumentCategoryLabel, "unclassified">;
    confidence: number;
    reason: string;
  }> = [];

  for (const rule of CONTENT_RULES) {
    const hits = rule.patterns.filter((re) => re.test(corpus)).length;
    if (hits >= rule.minMatches) {
      const score = Math.min(0.99, rule.confidence + (hits - rule.minMatches) * 0.02);
      matched.push({ label: rule.label, confidence: Number(score.toFixed(2)), reason: rule.reason });
    }
  }
  matched.sort((a, b) => b.confidence - a.confidence);
  return matched;
}

/**
 * Content-based multi-label, multi-level document classifier.
 * - Never relies on filename alone — inspects extracted text, pages, sheet names, and OCR method.
 * - Detects `mixed_pdf` when a PDF contains both digital text and scanned OCR pages.
 * - Classifies individual pages / worksheets / sections so combined files retain all categories.
 */
export function classifyDocumentContent(input: {
  fileType: AllowedFileType;
  text: string;
  usedOcr?: boolean;
  sheetNames?: string[];
  pages?: Array<{
    pageNumber: number;
    text: string;
    method?: "pdf_text" | "office_text" | "tesseract_ocr";
  }>;
}): ContentClassificationResult {
  const hasPdfText = Boolean(input.pages?.some((p) => p.method === "pdf_text"));
  const hasOcrText = Boolean(input.usedOcr || input.pages?.some((p) => p.method === "tesseract_ocr"));

  const detectedFormat: DetectedDocumentFormat =
    input.fileType === "pdf"
      ? hasPdfText && hasOcrText
        ? "mixed_pdf"
        : hasOcrText
          ? "scanned_pdf"
          : "digital_pdf"
      : input.fileType;

  // Segment-level (page or worksheet) classification
  const segments: DocumentSegmentClassification[] = [];
  if (input.pages?.length) {
    const kind: DocumentSegmentClassification["kind"] =
      input.fileType === "xlsx" ? "worksheet" : input.fileType === "docx" ? "section" : "page";
    for (const p of input.pages) {
      const segCorpus =
        input.fileType === "xlsx" && input.sheetNames?.[p.pageNumber - 1]
          ? `${input.sheetNames[p.pageNumber - 1]}\n${p.text}`
          : p.text;
      const segHits = classifyTextBlock(segCorpus);
      segments.push({
        index: p.pageNumber,
        kind,
        label: input.fileType === "xlsx" ? input.sheetNames?.[p.pageNumber - 1] : undefined,
        method: p.method,
        primaryType: segHits[0]?.label ?? "unclassified",
        categories: segHits.length ? segHits.map((h) => h.label) : ["unclassified"],
        confidence: segHits[0]?.confidence ?? 0,
      });
    }
  }

  const corpus = [input.text, ...(input.sheetNames ?? [])].join("\n");
  const trimmed = corpus.trim();

  if (trimmed.length < 15) {
    return {
      detectedFormat,
      primaryType: "unclassified",
      labels: ["unclassified"],
      categories: ["unclassified"],
      confidence: 0,
      requiresManualConfirmation: true,
      reasons: ["Insufficient readable text for automatic content classification."],
      segments,
    };
  }

  const matched = classifyTextBlock(corpus);
  const legacyHits = LEGACY_RULES.filter(
    (r) => r.patterns.filter((re) => re.test(corpus)).length >= r.minMatches,
  ).map((r) => r.label);

  if (matched.length === 0 && legacyHits.length === 0) {
    return {
      detectedFormat,
      primaryType: "unclassified",
      labels: ["unclassified"],
      categories: ["unclassified"],
      confidence: 0.2,
      requiresManualConfirmation: true,
      reasons: ["No known AOC-4 document section headings detected in content."],
      segments,
    };
  }

  const categories = [...new Set(matched.map((m) => m.label))];
  const labels = [...new Set<DocumentCategoryLabel>([...categories, ...legacyHits])];
  const top = matched[0];
  const confidence = top?.confidence ?? 0.8;

  return {
    detectedFormat,
    primaryType: top?.label ?? legacyHits[0],
    labels,
    categories,
    confidence: Number(confidence.toFixed(2)),
    requiresManualConfirmation: confidence < 0.7 || categories.length > 4,
    reasons: matched.map((m) => m.reason),
    segments,
  };
}
