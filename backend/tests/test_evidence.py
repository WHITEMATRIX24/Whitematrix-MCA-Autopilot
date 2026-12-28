from io import BytesIO
from tempfile import TemporaryDirectory
from pathlib import Path
from unittest import TestCase
from app.pipeline.evidence import extract, amount
from app.pipeline.sample import generate

class EvidenceTest(TestCase):
    def test_workflow(self):
        with TemporaryDirectory() as tmp:
            folder=Path(tmp)
            generate(folder)
            self.assertEqual(len(list(folder.iterdir())),5)
            def rows(name,year="2025-26"):
                return extract(name.split(".")[1],year,BytesIO((folder/name).read_bytes()))
            assets=rows("accounts.xlsx")[0]
            self.assertEqual((assets["location"],assets["value"]),("BS!C3","12500000"))
            self.assertEqual(rows("accounts.xlsx","2024-25")[0]["value"],"10500000")
            with self.assertRaises(ValueError):
                rows("accounts.xlsx","2023-24")
            self.assertEqual(rows("auditor.docx")[0]["location"],"Paragraph 2")
            self.assertEqual(rows("board.docx")[0]["field"],"boardMeetingCount")

    def test_units(self):
        self.assertEqual(amount("(1.25)","lakhs"),"-125000.00")
        self.assertEqual(amount("1,25,000","inr"),"125000")
        with self.assertRaises(ValueError):
            amount("1,2,3","inr")

    def test_comparative_periods_and_linked_reports(self):
        from openpyxl import Workbook
        from docx import Document
        from datetime import date
        wb=Workbook()
        ws=wb.active
        ws.append([None,"Particulars","31.03.2024",date(2025,3,31)])
        ws.append([1,"Employee benefits expense",25,30])
        ws.append([2,"Depreciation and amortisation expense",2,3])
        for i in range(10):
            wb.create_sheet()
        stream=BytesIO()
        wb.save(stream)
        rows=extract("xlsx","2024-25",BytesIO(stream.getvalue()))
        self.assertEqual([(r['field'],r['value'],r['location']) for r in rows],
                         [('employeeBenefits','30','Sheet!D2'),('depreciationExpense','3','Sheet!D3')])
        doc=Document()
        doc.add_heading("Opinion")
        doc.add_paragraph("Example opinion.")
        doc.add_heading("Basis for Opinion")
        doc.add_paragraph("Excluded basis.")
        t=doc.add_table(rows=3,cols=2)
        for i,v in enumerate(["Date of board meeting","05/05/2024","12/01/2025"]):
            t.cell(i,0).text=v
        stream=BytesIO()
        doc.save(stream)
        rows=extract("docx","2024-25",BytesIO(stream.getvalue()))
        self.assertEqual([r['value'] for r in rows],["Example opinion.","2024-05-05, 2025-01-12","2"])
