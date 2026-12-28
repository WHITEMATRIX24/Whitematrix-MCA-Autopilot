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
