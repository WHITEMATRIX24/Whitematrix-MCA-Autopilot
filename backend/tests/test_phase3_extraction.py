from io import BytesIO
from unittest import TestCase
from openpyxl import Workbook
from docx import Document
from app.pipeline.evidence import extract
from app.pipeline.statements import (
    extract_trial_balance,
    merged_cell_value,
    parse_indian_number,
)


class Phase3ExtractionTest(TestCase):
    def test_indian_number_formatting_and_zero_vs_blank(self):
        self.assertEqual(str(parse_indian_number("(1,25,000.50)")), "-125000.50")
        self.assertEqual(str(parse_indian_number("₹ 10,00,000")), "1000000")
        self.assertEqual(str(parse_indian_number("Rs. 25,000.00")), "25000.00")
        self.assertEqual(str(parse_indian_number(0)), "0")
        self.assertIsNone(parse_indian_number(""))
        self.assertIsNone(parse_indian_number("-"))
        self.assertIsNone(parse_indian_number(None))

    def test_merged_cells_and_trial_balance_with_hidden_row_warning(self):
        wb = Workbook()
        ws = wb.active
        ws.title = "Trial Balance"
        ws.merge_cells("A1:D1")
        ws["A1"] = "Trial Balance as at 31 March 2026"
        self.assertEqual(merged_cell_value(ws, 1, 3), "Trial Balance as at 31 March 2026")
        ws.append(["Particulars", "Debit", "Credit", "Closing Balance"])
        ws.append(["Cash in Hand", 15000, 0, 15000])
        ws.append(["Hidden Reserve Adjustment", 0, 5000, -5000])
        ws.row_dimensions[4].hidden = True

        rows = extract_trial_balance(wb, wb, "2025-26")
        by_label = {r["label"]: r for r in rows}
        self.assertEqual(by_label["Cash in Hand (debit)"]["value"], "15000.00")
        self.assertEqual(by_label["Cash in Hand (credit)"]["value"], "0.00")
        self.assertEqual(by_label["Hidden Reserve Adjustment (credit)"]["warning"], "Hidden row")

        buf = BytesIO()
        wb.save(buf)
        extracted = extract("xlsx", "2025-26", BytesIO(buf.getvalue()))
        self.assertTrue(any(r["field"] == "trialBalanceLine" for r in extracted))

    def test_word_preserves_exact_key_audit_matters_wording(self):
        doc = Document()
        doc.add_paragraph("Key Audit Matters")
        doc.add_paragraph("Revenue recognition was assessed as a key audit matter.")
        doc.add_paragraph("Other Information")
        buf = BytesIO()
        doc.save(buf)
        rows = extract("docx", "2025-26", BytesIO(buf.getvalue()))
        kam = [r for r in rows if r["field"] == "keyAuditMatters"]
        self.assertEqual(len(kam), 1)
        self.assertEqual(kam[0]["value"], "Revenue recognition was assessed as a key audit matter.")
        self.assertEqual(kam[0]["location"], "Paragraphs 2–2")
