from io import BytesIO
from unittest import TestCase
import json
from openpyxl import Workbook
from docx import Document
from app.pipeline.evidence import extract


def office(item,kind,year="2025-26"):
    data=BytesIO()
    item.save(data)
    return extract(kind,year,BytesIO(data.getvalue()))


class SourcePackTest(TestCase):
    def books(self):
        wb=Workbook()
        a=wb.active
        a.title="Position"
        a.append(["Balance sheet as at 31 March 2026"])
        a.append(["Particulars","31 March 2025","31 March 2026"])
        a.append(["Equity and liabilities"])
        a.append(["Share capital",9,100])
        a.append(["Reserves and surplus",1,10])
        a.append(["Total",20,125])
        a.append(["Assets"])
        a.append(["Total",20,125.17991])
        b=wb.create_sheet("Performance")
        b.append(["Statement of profit and loss"])
        b.append(["Particulars","31 March 2025","31 March 2026"])
        b.append(["Revenue from operations",1,924])
        b.append(["Other expenses",0,24])
        return wb

    def test_period_precision_and_computed_liabilities(self):
        wb=self.books()
        result={x['field']:x for x in office(wb,"xlsx")}
        self.assertEqual(result['totalAssets']['raw'],'125.17991')
        self.assertEqual(result['totalAssets']['value'],'125.18')
        self.assertEqual(result['totalLiabilities']['value'],'15.00')
        self.assertEqual(result['turnover']['location'],'Performance!C3')
        self.assertEqual(result['turnover']['previous'],'1')
        with self.assertRaises(ValueError):
            office(wb,'xlsx','2027-28')
        wb.active['A1']='Balance sheet as at 31 March 2026 in lakhs'
        scaled={x['field']:x for x in office(wb,'xlsx')}
        self.assertEqual(scaled['totalAssets']['raw'],'125.17991')
        self.assertEqual(scaled['totalAssets']['value'],'12517991.00')
        self.assertEqual(scaled['totalLiabilities']['value'],'1500000.00')

    def test_fee_without_traceable_link_is_not_subtracted(self):
        wb=self.books()
        s=wb.create_sheet('Schedule')
        s.append(['Particulars','As at 31 March 2026'])
        s.append(['Audit fees',10])
        keys=[x['field'] for x in office(wb,'xlsx')]
        self.assertIn('unverifiedExpenseSplit',keys)
        self.assertNotIn('otherExpenses',keys)

    def test_ocr_context(self):
        text="""TEST CO PRIVATE LIMITED
CIN: U12345KA2020PTC123456 prose following number
DIRECTORS REPORT
Balance Sheet as on March 31,2026
in '00
Revenue from Operations 19 1,234 523
DIN-00123456 DIN-00234567"""
        rows=extract('pdf','2025-26',BytesIO(json.dumps([dict(text=text,pageNumber=1,method='tesseract_ocr')]).encode()))
        self.assertEqual([x['value'] for x in rows if x['field']=='cin'],['U12345KA2020PTC123456'])
        self.assertEqual(len([x for x in rows if x['field']=='directorDin']),2)
        self.assertEqual(next(x for x in rows if x["field"]=="roundedComparison")['unit'],'hundreds')
        self.assertNotIn('turnover',[x['field'] for x in rows])

    def test_prior_year_mention_does_not_relabel_the_report(self):
        d=Document()
        for t in ['TEST CO PRIVATE LIMITED','CIN - U12345KA2020PTC123456','DIRECTORS REPORT',
                  'Balance sheet as at 31 March 2026','Software used for year ended March 31 2025.',
                  'The adjourned Annual General Meeting of the Company was subsequently held on 04.11.2026 and approved and adopted the accounts.']:
            d.add_paragraph(t)
        data={x['field']:x['value'] for x in office(d,'docx')}
        self.assertEqual(data['financialYearEnd'],'2026-03-31')
        self.assertEqual(data['periodMention'],'2025-03-31')
        self.assertEqual(data['adjournedDate'],'2026-11-04')
