from unittest import TestCase
from app.pipeline.evidence import extract
from filed_inventory import filed_rows


class FiledInventoryTest(TestCase):
    def test_signed_current_year_and_section_scoping(self):
        pages = [{"pageNumber": 1, "text": """
Form No. AOC-4
1-00000000001_SRN_FORM_1234
Domestic turnover
(i) Sale of goods manufactured  45  90
(ii) Sale of goods traded
(iii) Sale or supply of services  81  11
Export turnover
(i) Sale of goods manufactured  0  10
(ii) Sale of goods traded  102  10
(iii) Sale or supply of services  32  11
(II) Other Income
"""}]
        end = dict(field="financialYearEnd", value="2032-03-31")
        data = filed_rows(pages,[end],"2031-32")
        self.assertEqual({r["inventoryId"]:r["value"] for r in data},
                         {319:"45",321:"81",322:"0",323:"102",324:"32"})
        self.assertTrue(all(r["period"]=="2031-32" and r["warning"] and r["page"]==1 for r in data))
        self.assertEqual(filed_rows(pages,[end],"2030-31"),[])
        self.assertEqual(filed_rows([dict(pages[0],text=pages[0]["text"].replace("_SRN_FORM_",""))],[end],"2031-32"),[])
