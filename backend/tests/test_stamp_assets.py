from io import BytesIO
import json
from unittest import TestCase
from openpyxl import Workbook
from app.pipeline.evidence import extract
from asset_evidence import asset_reconciliation
from auditor_stamp import stamp_evidence
from inventory import schedules


class StampAndAssetsTest(TestCase):
    def test_membership_requires_explicit_stamp_text(self):
        page = dict(pageNumber=3,method="tesseract_ocr",text="UDIN: 27268319ABCDEF5678")
        self.assertEqual(stamp_evidence([page]),[])
        page["auditorStampText"]=["CHARTERED ACCOUNTANT\nMembership Number: 268319"]
        result=extract("pdf","2026-27",BytesIO(json.dumps([page]).encode()))
        self.assertEqual([(r["field"],r["inventoryId"],r["value"]) for r in result],
                         [("membershipNumber",47,"268319")])
        page["auditorStampText"]=["Membership No: 268318"]
        self.assertFalse(stamp_evidence([page]))

    def test_alternate_asset_layout_and_closed_period(self):
        w=Workbook()
        s=w.active
        s.title="PPE note"
        s.append(["Asset class","Net carrying amount","Accumulated depreciation","Gross carrying amount"])
        s.append([None,"As at 31 March 2031","Closing 31 March 2031","Closing balance 31 March 2031"])
        s.append(["Total",42000,38000,80000])
        self.assertEqual({r["inventoryId"]:r["value"] for r in schedules(w,w,2031,"2030-31")},
                         {193:"80000",194:"38000"})
        self.assertFalse(schedules(w,w,2030,"2029-30"))

    def test_historical_match_does_not_replace_reported_gross(self):
        w=Workbook()
        s=w.active
        s.title="PPE"
        prior=w.create_sheet("Historical costs")
        for name,price in [("Tools and equipment",80000),("Furniture",20000)]:
            prior.append([name])
            prior.append(["Particulars","Purchase Price"])
            prior.append(["Total",price])
        s.append(["Total",42000,58000,42000])
        ev=asset_reconciliation(w,w,s,1,"2030-31",list(s.rows)[0],[1,2,3],{"tool equipment","furniture"})
        self.assertEqual([(r["field"],r["value"]) for r in ev],[
            ("assetReconciliationDifference","58000.00"),
            ("assetHistoricalGrossReconstruction","100000.00"),
        ])
        self.assertTrue(all("inventoryId" not in r for r in ev))
        self.assertEqual(s["B1"].value,42000)
        self.assertIn("Historical costs!B3",ev[1]["refs"])
