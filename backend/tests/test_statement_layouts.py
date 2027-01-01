"""Headings and tables the way accountants usually write them."""
from io import BytesIO
import json
from unittest import TestCase
from docx import Document
from openpyxl import Workbook
from app.pipeline.evidence import extract
from app.pipeline.statements import year_end

BALANCE = [
    ("EQUITY AND LIABILITIES",), ("Share capital", 2, 1000000, 900000), ("(b) Reserves & Surplus", 3, 4250000, 2750000),
    ("Other long term liabilities", 4, 40000, 0), ("Long-term provisions", 4, 100000, 80000),
    ("Trade payables",),
    ("(A) Total outstanding dues of micro enterprises and small enterprises; and", 5, 200000, 150000),
    ("(B) Total outstanding dues of creditors other than micro enterprises and small enterprises", 5, 800000, 700000),
    ("TOTAL", "", 6390000, 4580000), ("II. ASSETS",), ("Cash and Bank Balances", 6, 6390000, 4580000), ("TOTAL", "", 6390000, 4580000)]
PROFIT = [
    ("I. Revenue from operations (net)", 7, 12000000, 10000000), ("III. Total Income (I + II)", "", 12200000, 10150000),
    ("Purchases of Stock-in-Trade", 8, 1000000, 800000), ("Employee benefits expenses", 9, 3000000, 2600000),
    ("Depreciation and amortisation expense", 10, 400000, 380000), ("Profit/(Loss) for the year", "", -1500000, 890000),
    ("Basic (₹)", "", 15.25, 8.9), ("Diluted (₹)", "", 15.25, 8.9)]


def indian(n):
    if n == "" or isinstance(n, float):
        return str(n)
    s = str(abs(n))
    head, parts = s[:-3], [s[-3:]]
    while head:
        parts.insert(0, head[-2:])
        head = head[:-2]
    return f"({','.join(parts)})" if n < 0 else ",".join(parts)


def workbook(now, before, unit="(Amount in ₹)"):
    wb = Workbook()
    for i, (name, title, rows) in enumerate([("BS", "Balance Sheet as at 31st March, 2026", BALANCE),
                                             ("P&L AC", "Profit & Loss Account for the year ended 31st March, 2026", PROFIT)]):
        ws = wb.create_sheet() if i else wb.active
        ws.title = name
        for row in (["TEST CO PRIVATE LIMITED"], [title], [unit], ["Particulars", "Note No.", now, before], *rows):
            ws.append(row)
    return wb


def book(wb, year="2025-26"):
    stream = BytesIO()
    wb.save(stream)
    return {r["field"]: r for r in extract("xlsx", year, BytesIO(stream.getvalue()))}


def pdf(*pages, year="2025-26", method="pdf_text"):
    data = [dict(text=t, pageNumber=n, method=method) for n, t in enumerate(pages, 1)]
    return extract("pdf", year, BytesIO(json.dumps(data).encode()))


def page(title, rows, header="Particulars   Note   As at March 31, 2026   As at March 31, 2025", unit="(Amount in Rs.)"):
    lines = ["TEST CO PRIVATE LIMITED", "CIN: U12345KA2020PTC123456", title, unit, header]
    return "\n".join(lines + ["   ".join([r[0], str(r[1]), indian(r[2]), indian(r[3])] if len(r) > 1 else r) for r in rows])


class StatementLayoutTest(TestCase):
    def test_year_headings(self):
        for text in ["31st March, 2026", "As at March 31, 2026", "As at 31.03.2026", "For the year ended 31st March 2026",
                     "Year ended on 31-Mar-26", "As at 31st March, 2026 (₹)", "2025-26", "Figures as at 31/03/2026"]:
            self.assertEqual(year_end(text), 2026, text)
        for text in ["30 September 2026", "Balance Sheet as at 31st March, 2026", "31", "March", "2026"]:
            self.assertIsNone(year_end(text), text)

    def check(self, rows):
        expected = dict(shareCapital="1000000.00", reserves="4250000.00", otherNonCurrentLiabilities="40000.00", longProvisions="100000.00",
                        msmePayables="200000.00", otherPayables="800000.00", cashEquivalents="6390000.00", totalAssets="6390000.00",
                        combinedTotal="6390000.00", turnover="12000000.00", totalIncome="12200000.00", stockPurchases="1000000.00",
                        employeeBenefits="3000000.00", depreciationExpense="400000.00", profitAfterTax="-1500000.00",
                        basicEPS="15.25", dilutedEPS="15.25")
        self.assertEqual({k: rows[k]["value"] for k in expected if k in rows}, expected)
        self.assertEqual([rows[k].get("inventoryId") for k in ("otherNonCurrentLiabilities", "longProvisions", "msmePayables",
                          "otherPayables", "depreciationExpense", "basicEPS", "dilutedEPS")], [84, 85, 87, 88, 341, 380, 381])

    def test_workbook(self):
        rows = book(workbook("As at 31st March, 2026", "As at 31st March, 2025"))
        self.check(rows)
        self.assertEqual(rows["shareCapital"]["location"], "BS!C6")
        # The older year can come first.
        swapped = book(workbook("As at 31st March, 2025", "As at 31st March, 2026"))
        self.assertEqual(swapped["shareCapital"]["value"], "900000.00")

    def test_heading_split_over_two_rows(self):
        wb = workbook("As at", "As at")
        for ws in wb:
            ws.insert_rows(5)
            ws["C5"], ws["D5"] = "31st March, 2026", "31st March, 2025"
        self.check(book(wb))

    def test_eps_is_not_scaled(self):
        rows = book(workbook("31-03-2026", "31-03-2025", "(₹ in lakhs)"))
        self.assertEqual((rows["basicEPS"]["value"], rows["totalIncome"]["value"]), ("15.25", "1220000000000.00"))

    def test_pdf_tables(self):
        rows = {r["field"]: r for r in pdf(page("Balance Sheet as at March 31, 2026", BALANCE),
                page("Statement of Profit and Loss for the year ended March 31, 2026", PROFIT) + "\nAsha Rao, Director, DIN: 08123456")}
        self.check(rows)
        self.assertEqual((rows["shareCapital"]["location"], rows["shareCapital"]["page"]), ("Page 1, line 7", 1))
        self.assertEqual((rows["turnover"]["page"], rows["turnover"]["previous"]), (2, "1,00,00,000"))
        self.assertEqual(rows["directorDin"]["value"], "08123456")
        scanned = {r["field"]: r for r in pdf(page("Balance Sheet as at March 31, 2026", BALANCE), method="tesseract_ocr")}
        self.assertEqual((scanned["reserves"]["value"], scanned["reserves"]["origin"]), ("4250000.00", "scan"))

    def test_pdf_year_order_and_gaps(self):
        older_first = "Particulars   Note   31.03.2025   31.03.2026"
        rows = {r["field"]: r["value"] for r in pdf(page("Balance Sheet as at 31.03.2026", [
            ("Share capital", 2, 900000, 1000000), ("Reserves and surplus", 3, 4250000, ""), ("Inventories", "", 5, 70000)], older_first))}
        self.assertEqual(rows["shareCapital"], "1000000.00")
        # One amount and a note number, or a possible note number, does not say which year it belongs to.
        self.assertNotIn("reserves", rows)
        self.assertNotIn("inventories", rows)

    def test_pdf_ignores_notes_consolidated_and_other_years(self):
        row = [("Share capital", 2, 1000000, 900000)]
        for title in ["Notes to the Balance Sheet as at March 31, 2026", "Consolidated Balance Sheet as at March 31, 2026"]:
            self.assertNotIn("shareCapital", [r["field"] for r in pdf(page(title, row))], title)
        self.assertNotIn("shareCapital", [r["field"] for r in pdf(page("Balance Sheet as at March 31, 2026", row), year="2023-24")])

    def test_auditor_signature(self):
        doc = Document()
        for t in ["INDEPENDENT AUDITOR’S REPORT", "Opinion", "True and fair.", "Basis for Opinion", "Standards.", "For Iyer & Associates",
                  "Chartered Accountants", "Firm Registration No.: 012345S", "S. Iyer", "Partner", "Membership No.: 234567", "Date: 20/08/2026"]:
            doc.add_paragraph(t)
        stream = BytesIO()
        doc.save(stream)
        text = "\n".join(p.text for p in doc.paragraphs)
        for rows in (extract("docx", "2025-26", BytesIO(stream.getvalue())), pdf(text)):
            got = {r["field"]: (r["value"], r.get("inventoryId")) for r in rows}
            self.assertEqual(got["auditorName"], ("Iyer & Associates", 48))
            self.assertEqual(got["auditorFrn"], ("012345S", 47))
            self.assertEqual(got["membershipNumber"], ("234567", 58))
            self.assertEqual(got["inventory30"], ("2026-08-20", 30))

    def test_agm_notice(self):
        rows = {r["field"]: r for r in pdf("TEST CO PRIVATE LIMITED\nCIN: U12345KA2020PTC123456\nRegistered Office: 12 MG Road, Bengaluru 560001\n"
                "NOTICE\nthe Annual General Meeting of the Company will be held on\nFriday, 25th September, 2026 at 11:00 a.m.")}
        self.assertEqual(rows["agmDate"]["value"], "2026-09-25")
        self.assertIn("confirm", rows["agmDate"]["warning"])
        self.assertNotIn("agmHeld", rows)
        self.assertEqual(rows["registeredOffice"]["value"], "12 MG Road, Bengaluru 560001")

    def test_scan_noise(self):
        text = page("Balance Sheet as at March 31, 2026", [("Cash and cash equivalents", "Fad", 1500000, 1000000)])
        rows = {r["field"]: r["value"] for r in pdf(text.replace("PTC123456", "PTC 123456"), method="tesseract_ocr")}
        self.assertEqual((rows["cin"], rows["cashEquivalents"]), ("U12345KA2020PTC123456", "1500000.00"))
