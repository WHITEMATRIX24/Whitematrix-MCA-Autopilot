"""One isolated process per document. Read bounded input, emit evidence, no DB access."""
import io
import json
import re
import sys
import zipfile
from decimal import Decimal
from defusedxml.ElementTree import fromstring

MONEY = {
    "total assets": "totalAssets", "total liabilities": "totalLiabilities",
    "total equity": "totalEquity", "total income": "totalIncome",
    "total expenses": "totalExpenses", "tax expense": "taxExpense",
    "profit after tax": "profitAfterTax", "turnover": "turnover",
    "audit fees": "auditFees", "finance costs": "financeCosts",
    "other expenses": "otherExpenses",
}
LABELS = {**MONEY, "auditor opinion": "auditorOpinion", "director din": "directorDin",
          "board meeting count": "boardMeetingCount", "board meeting dates": "boardMeetingDates",
          "employee disclosure": "employeeDisclosure", "service code": "serviceCode",
          "statement nature": "statementNature", "consolidated statements required": "consolidatedRequired",
          "subsidiary associate or joint venture": "subsidiaryAssociateOrJointVenture",
          "related party transactions": "relatedPartyTransactions", "csr applicability": "csrApplicability",
          "financial year start": "financialYearStart", "financial year end": "financialYearEnd",
          "financial year": "financialYear", "cin": "cin", "company name": "companyName",
          "adt-1 srn": "adt1Srn", "auditor name": "auditorName", "auditor frn": "auditorFrn"}
UNITS = {"inr":1, "rupees":1, "lakhs":100000, "thousands":1000, "crores":10000000}


def amount(value, unit):
    raw = str(value).strip()
    if not re.fullmatch(r"-?(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d+)?",
                        raw[1:-1] if raw.startswith("(") and raw.endswith(")") else raw):
        raise ValueError("Invalid amount")
    number = Decimal(raw.replace(",", "").replace("(", "-").replace(")", "")) * UNITS[unit]
    if number != number.quantize(Decimal(".01")):
        raise ValueError("Unresolved precision")
    return format(number, "f")


def extract(kind, year, stream):
    rows = []

    def add(label, value, page, location, unit="inr", formula=None, period=None):
        key = " ".join(label.lower().split())
        if value is None or not str(value).strip():
            return
        if key in MONEY or (kind == "xlsx" and isinstance(value, (int, float))):
            normalized = amount(value, unit)
        else:
            normalized = str(value).strip()
        rows.append(dict(field=LABELS.get(key), label=label, raw=str(value), value=normalized,
                         page=page, location=location, unit=unit if key in MONEY or kind=="xlsx" else None,
                         formula=formula, period=period))

    def line(text, page, location):
        label, sep, value = text.partition(":")
        if sep and label.strip().lower() in LABELS:
            add(label.strip(), value.strip(), page, location)

    if kind not in ("xlsx", "docx"):
        for page in json.load(stream):
            for n, text in enumerate(page["text"].splitlines(), 1):
                line(text, page["pageNumber"], f'{page["method"]} page {page["pageNumber"]}, line {n}')
        return rows

    data = io.BytesIO(stream.read())
    with zipfile.ZipFile(data) as archive:
        files = archive.infolist()
        if len(files)>2000 or sum(i.file_size for i in files)>32*1024*1024:
            raise ValueError("Office resource limit")
        for item in files:
            if item.filename.endswith((".xml", ".rels")):
                fromstring(archive.read(item), forbid_dtd=True)

    if kind == "docx":
        from docx import Document
        doc = Document(data)
        for n, paragraph in enumerate(doc.paragraphs, 1):
            line(paragraph.text, 1, f"Paragraph {n}")
        for t, table in enumerate(doc.tables, 1):
            for n, row in enumerate(table.rows, 1):
                if len(row.cells)==2:
                    add(row.cells[0].text, row.cells[1].text, 1, f"Table {t}, row {n}, column 2")
        return rows

    from openpyxl import load_workbook
    workbook = load_workbook(data, keep_links=False)
    cached = load_workbook(data, data_only=True, keep_links=False)
    for page, sheet in enumerate(workbook, 1):
        if sheet.sheet_state != "visible":
            continue
        if sheet.max_row*sheet.max_column>250000:
            raise ValueError("Worksheet resource limit")
        column, unit = None, "inr"
        for row in sheet.iter_rows():
            label = str(row[0].value or "").strip()
            if not label:
                continue
            if label.lower() in ("unit", "units"):
                unit = str(row[1].value).strip().lower()
                if unit not in UNITS:
                    raise ValueError("Unknown financial units")
                continue
            headers = [(i,str(cell.value).strip()) for i,cell in enumerate(row)
                       if re.fullmatch(r"\d{4}-\d{2}",str(cell.value).strip())]
            if headers and label.lower() not in ("financial year","fy"):
                matches = [i for i, period in headers if period==year]
                if len(matches)!=1:
                    raise ValueError("Ambiguous reporting period")
                column = matches[0]
                continue
            if column is None and len(row)!=2:
                if label.lower() in MONEY:
                    raise ValueError("Missing year heading")
                continue
            cell = row[column if column is not None else 1]
            value = cached[sheet.title][cell.coordinate].value
            if (cell.data_type=="f" and value is None) or cell.data_type=="e":
                raise ValueError("Recalculate workbook before uploading")
            add(label,value,page,f"{sheet.title}!{cell.coordinate}",unit,
                cell.value if cell.data_type=="f" else None,year if column is not None else None)
    return rows


if __name__ == "__main__":
    import resource
    resource.setrlimit(resource.RLIMIT_CPU, (20, 20))
    print(json.dumps(extract(sys.argv[1], sys.argv[2], sys.stdin.buffer), allow_nan=False))
