from unittest import TestCase
from openpyxl import Workbook
from app.pipeline.evidence import extract
from inventory import schedules, bind, report_notes, FIELDS
from io import BytesIO
import json

class InventoryTest(TestCase):
    def test_labels_only(self):
        self.assertEqual([r["id"] for r in FIELDS],list(range(1,565)))
        self.assertTrue(all(set(x)=={"id","field","section"} for x in FIELDS))

    def test_moved_columns_alternate_year_and_wrong_period(self):
        w=Workbook()
        s=w.active
        s.title="Capital history"
        s.append(["","","","As at 31 March 2031"])
        s.append(["Particulars","","","Equity shares","","Preference shares"])
        s.append(["","","","Number","Rs.","Number","Rs."])
        s.append(["Shares outstanding at the beginning of the year","","",47,2350,11,110])
        r={x["inventoryId"]:x for x in schedules(w,w,2031,"2030-31")}
        self.assertEqual([r[n]["value"] for n in (197,198,271,272)],["47","2350","11","110"])
        self.assertEqual(r[198]["location"],"Capital history!E4")
        self.assertFalse(schedules(w,w,2032,"2031-32"))
        s["E4"]=None
        self.assertNotIn(198,{x["inventoryId"] for x in schedules(w,w,2031,"2030-31")})

    def test_attendance(self):
        def row(x):
            return dict(field="meetingRecord",value=x,location="Table 2",origin="word")
        data=[row("03-10-2030 | 4 | 3"),row("08.05.2030 | 3 | 2")]
        r={x.get("inventoryId"):x["value"] for x in bind(data)}
        self.assertEqual((r[476],r[479],r[483]),("2030-05-08","66.67%","75.00%"))
        self.assertEqual(len(bind([row("09/10/2030 | 2 | 3")])),1)
        self.assertEqual(len(bind([data[0],data[0]])),2)

    def test_scans_do_not_apply_an_unrelated_date(self):
        data=[(7,1,"Notes to Statement of Profit and Loss"),(7,2,"DIN-12345678"),(7,3,"Date: 15-03-2031")]
        self.assertEqual(report_notes(data,"scan","2030-31"),[])
        data[0]=(7,1,"Balance Sheet as at 31 March 2031")
        r=report_notes(data,"scan","2030-31")
        self.assertEqual([(x["inventoryId"],x["value"]) for x in r],[(13,"12345678"),(16,"2031-03-15")])

    def test_unrelated_company_and_missing_evidence(self):
        text="NEW BUSINESS PRIVATE LIMITED\nCIN: U12345KA2030PTC999999\nDIRECTORS REPORT\nThe company has no intangible assets as on 31/03/2031."
        def read(year):
            return extract("pdf",year,BytesIO(json.dumps([dict(text=text,pageNumber=1,method="tesseract_ocr")]).encode()))
        self.assertEqual(next(x["value"] for x in read("2030-31") if x["field"]=="cin"),"U12345KA2030PTC999999")
        self.assertFalse(any(x.get("inventoryId")==93 for x in read("2030-31")))
        self.assertFalse(report_notes([(1,2,text)],"word","2029-30"))

    def test_eps_requires_explicit_zero(self):
        a=dict(field="basicDilutedEPS",raw="8.741",value="8.74",page=7,origin="statement",location="Income!G19")
        b=dict(field="extraordinaryItems",raw="0",value="0",page=7,origin="statement",location="Income!G9")
        self.assertEqual([r["value"] for r in bind([a,b]) if r.get("inventoryId")==356],["8.741"])
        for rows in [[a],[a,dict(b,raw="12")],[a,dict(b,page=8)]]:
            self.assertNotIn(356,[r.get("inventoryId") for r in bind(rows)])
