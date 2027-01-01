"""One isolated process per document. Read bounded input, emit evidence, no DB access."""
from datetime import date, datetime
import io
import json
import re
import sys
import zipfile
from decimal import Decimal
from defusedxml.ElementTree import fromstring

from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from statements import comparative, extract_trial_balance, text_statements, year_end
from report_evidence import auditor, report
from inventory import bind, schedules, report_notes

MONEY = {
    "audit fee":"auditFees", "employee benefits expense":"employeeBenefits",
    "employee benefit expenses":"employeeBenefits","employee benefits expenses":"employeeBenefits",
    "depreciation and amortization expense":"depreciationExpense",
    "depreciation and amortisation expense":"depreciationExpense",
    "payment to auditors":"auditorPayments","payments to auditors":"auditorPayments",
    "cost of materials consumed":"materialsConsumed","purchases of stock in trade":"stockPurchases",
    "changes in inventories":"inventoryChange","managerial remuneration":"managerialRemuneration",
    "insurance expenses":"insuranceExpense","power and fuel":"powerFuel",
    "finance cost":"financeCosts","profit/(loss) for the year":"profitAfterTax",
    "total assets": "totalAssets", "total liabilities": "totalLiabilities",
    "total equity": "totalEquity", "total income": "totalIncome",
    "total expenses": "totalExpenses", "tax expense": "taxExpense",
    "profit after tax": "profitAfterTax", "turnover": "turnover",
    "audit fees": "auditFees", "statutory audit fees": "auditFees", "statutory audit fee": "auditFees",
    "finance costs": "financeCosts",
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


def period_label(value):
    end=year_end(value)
    return end and f"{end-1}-{end%100:02}"


def extract(kind, year, stream):
    rows = []

    def add(label, value, page, location, unit="inr", formula=None, period=None):
        key = " ".join(label.lower().split())
        if value is None or not str(value).strip():
            return
        is_money = key in MONEY or (kind == "xlsx" and isinstance(value, (int, float)))
        if is_money:
            normalized = amount(value, unit)
        else:
            normalized = str(value).strip()
        rows.append(dict(field=LABELS.get(key), label=label, raw=str(value), value=normalized,
                         page=page, location=location, unit="inr" if is_money else None,
                         sourceUnit=unit if is_money else None,
                         formula=formula, period=period))

    def line(text, page, location):
        label, sep, value = text.partition(":")
        if label.strip().lower() == "cin":
            value = "".join(value.split()).upper()  # Scans often split it.
        if sep and label.strip().lower() in LABELS:
            add(label.strip(), value.strip(), page, location)

    if kind not in ("xlsx", "docx"):
        pages=json.load(stream)
        if (kind=="pdf" and pages and pages[0].get("layout") and
                re.search(r"Form\s+(?:No\.?\s*)?AOC[- ]4\b", pages[0]["text"],re.I)
                and "corporate identity number" in pages[0]["text"].lower()):

            from aoc_layout import extract_form
            rows.extend(extract_form(pages))
            from filed_inventory import filed_rows
            rows.extend(filed_rows(pages,rows,year))
        if not rows:
            lines=[(p["pageNumber"],n,t.strip()) for p in pages for n,t in enumerate(p["text"].splitlines(),1)]
            pack=report(lines,"scan")
            if pack and "_SRN_FORM_" in pages[0]["text"]:
                from filed_inventory import board_rows
                return pack+board_rows(pages,year)
            tables=[] if any(r["field"]=="roundedComparison" for r in pack) else text_statements(pages,year)
            pack+=auditor(lines,"scan")
            seen={(r["field"],r["value"]) for r in pack}
            pack+=[r for r in tables if r["field"] not in ("cin","directorDin","membershipNumber") or (r["field"],r["value"]) not in seen]
            if pack:
                rows.extend(bind(pack+report_notes(lines,"scan",year)))
                known={r["field"] for r in rows}
                for page in pages:
                    for n, text in enumerate(page["text"].splitlines(), 1):
                        if LABELS.get(text.partition(":")[0].strip().lower()) not in known:
                            line(text, page["pageNumber"], f'{page["method"]} page {page["pageNumber"]}, line {n}')
                return rows
        for page in pages:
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
        lines=[(1,n,p.text.strip()) for n,p in enumerate(doc.paragraphs,1)]
        rows.extend(report(lines,"word"))
        if rows:rows.extend(report_notes(lines,"word",year))
        rows.extend(auditor(lines,"word"))
        for n, paragraph in enumerate(doc.paragraphs, 1):
            if rows and paragraph.text.strip().lower().startswith("cin:") and any(r["field"]=="cin" for r in rows):continue
            line(paragraph.text, 1, f"Paragraph {n}")
        # Preserve complete paragraphs only when both report headings are present.
        paragraphs=[p.text.strip() for p in doc.paragraphs]
        for i,heading in enumerate(paragraphs):
            if heading.lower().rstrip(":") not in ("opinion","qualified opinion","adverse opinion"):
                continue
            for j in range(i+1,min(i+25,len(paragraphs))):
                if re.fullmatch(r"basis for (?:qualified |adverse )?opinion:?",paragraphs[j],re.I):
                    if j>i+1:
                        add("Auditor opinion","\n".join(paragraphs[i+1:j]),1,f"Paragraphs {i+2}–{j}")
                    break
                if doc.paragraphs[j].style.name.startswith("Heading"):
                    break
        sections={
            "basis for opinion":("Management’s Responsibility","basisOfOpinion"),
            "management’s responsibility for the financial statements":("Auditors’ Responsibility","managementResponsibilities"),
            "auditors’ responsibility":("Report On Other Legal","auditResponsibilities"),
            "report on other legal and regulatory requirements":("As per my report","regulatoryReport"),
            "directors’ responsibility statement":("Reply to remarks","directorsResponsibility"),
            "reply to remarks in auditor’s report":("Acknowledgement","auditorRemarksReply"),
            "appointment and remuneration":("Auditors","appointmentRemuneration"),
            "internal complaints committee":("Other","internalComplaintsCommittee"),
            "risk management policy and implementation":("Internal syst","riskManagement"),
            "key audit matters":("Other Information","keyAuditMatters"),
            "emphasis of matter":("Other Matter","emphasisOfMatter"),
            "conservation of energy":("Technology absorption","energy"),
            "technology absorption":("Foreign exchange","technology"),
            "public deposits":("Auditors","publicDeposits"),
            "dividend":("Public deposits","dividendProposal"),
        }
        for i,h in enumerate(paragraphs):
            key=h.lower().rstrip(":").replace("'","’")
            if key not in sections:continue
            end,field=sections[key]
            end_idx = None
            heading_stop_keys = {
                "key audit matters",
                "emphasis of matter",
                "reply to remarks in auditor’s report",
                "appointment and remuneration",
                "internal complaints committee",
            }
            for j in range(i+1,min(i+45,len(paragraphs))):
                if paragraphs[j].lower().replace("'","’").startswith(end.lower()):
                    end_idx = j
                    break
                if key in heading_stop_keys and doc.paragraphs[j].style.name.startswith("Heading"):
                    end_idx = j
                    break
            if end_idx is None and key in heading_stop_keys and len(paragraphs)-i <= 10:
                end_idx = len(paragraphs)
            if end_idx is not None:
                value="\n".join(filter(None,paragraphs[i+1:end_idx]))
                if value:
                    add(h,value,1,f"Paragraphs {i+2}–{end_idx}")
                    rows[-1].update(field=field,refs=rows[-1]["location"],origin="word")
        for t, table in enumerate(doc.tables, 1):
            grid=[[c.text.strip() for c in row.cells] for row in table.rows]
            if not grid:
                continue
            if len(grid)>2 and "foreign exchange" in " ".join(r[0] for r in grid).lower():
                for j,v in enumerate(grid[1]):
                    if re.fullmatch(r"March\s*31,?\s*"+str(int(year[:4])+1),v,re.I):
                        for idx,r in enumerate(grid[2:],3):
                            if j<len(r) and re.fullmatch(r"[0-9,.]+",r[j]):
                                add(r[0],r[j],1,f"Table {t}, row {idx}, column {j+1}",period=year)
                                rows[-1].update(field="foreignExchangeNote",refs=rows[-1]["location"],origin="word")
            if "employees" in " ".join(grid[0]).lower() and grid[0][-1].lower()=="total":
                for idx,r in enumerate(grid[1:],2):
                    name=r[0].lower()
                    if name in ("male","female","transgender") and r[-1].isdigit():
                        add(name,r[-1],1,f"Table {t}, row {idx}, column {len(r)}")
                        rows[-1].update(field=name+"Employees",refs=rows[-1]["location"],origin="word")
            dates_at=[n for n,h in enumerate(grid[0]) if h.lower() in
                      ("board meeting date","date of board meeting","date of board meetings")]
            if len(dates_at)==1 and len(grid)>1:
                idx=dates_at[0]
                try:
                    dates=[datetime.strptime(row[idx].replace("-","/").replace(".","/"),"%d/%m/%Y").date().isoformat()
                           for row in grid[1:] if any(row)]
                except (ValueError,IndexError):
                    dates=[]
                if dates:
                    location=f"Table {t}, rows 2–{len(grid)}, column {idx+1}"
                    if len(grid[0])==3 and grid[0][1].lower()=="board strength" and "directors" in grid[0][2].lower():
                        for idx,r in enumerate(grid[1:],2):
                            if len(r)==3 and r[1].isdigit() and r[2].isdigit():
                                add("Meeting attendance"," | ".join(r),1,f"Table {t}, row {idx}")
                                rows[-1].update(field="meetingRecord",refs=rows[-1]["location"],origin="word")
                    add("Board meeting dates",", ".join(dates),1,location)
                    add("Board meeting count",str(len(dates)),1,location,formula="Count dated board meetings")
                continue
            for n, row in enumerate(table.rows, 1):
                if len(row.cells)==2:
                    add(row.cells[0].text, row.cells[1].text, 1, f"Table {t}, row {n}, column 2")
        return bind(rows)

    from openpyxl import load_workbook
    workbook = load_workbook(data, keep_links=False)
    cached = load_workbook(data, data_only=True, keep_links=False)
    structured=comparative(workbook,cached,year)
    trial_balance=extract_trial_balance(workbook,cached,year)
    if structured is not None:
        return bind(structured+schedules(workbook,cached,int(year[:4])+1,year)+trial_balance)
    if trial_balance:
        return bind(trial_balance)
    for page, sheet in enumerate(workbook, 1):
        if sheet.sheet_state != "visible":
            continue
        if sheet.max_row*sheet.max_column>250000:
            raise ValueError("Worksheet resource limit")
        column, unit = None, "inr"
        for row in sheet.iter_rows():
            first = next((i for i,c in enumerate(row) if c.value is not None and str(c.value).strip()),None)
            if first is None:
                continue
            label = str(row[first].value).strip()
            if label.lower() in ("unit", "units"):
                unit = str(row[first+1].value).strip().lower()
                if unit not in UNITS:
                    raise ValueError("Unknown financial units")
                continue
            headers = [(i,period_label(cell.value)) for i,cell in enumerate(row)
                       if period_label(cell.value)]
            if headers and label.lower() not in ("financial year","fy") and (
                    len(headers)>1 or label.lower() in ("particulars","description","account")):
                matches = [i for i, period in headers if period==year]
                if len(matches)!=1:
                    raise ValueError(f"{sheet.title}: expected exactly one column for {year}.")
                column = matches[0]
                continue
            if column is not None and first>=column:
                continue
            if column is not None:
                # Ignore a serial-number column before the row caption.
                label=next((str(c.value).strip() for c in row[:column]
                            if str(c.value).strip().lower() in MONEY),label)
            if column is None and (len(row)!=2 or first!=0):
                if label.lower() in MONEY:
                    raise ValueError(f"{sheet.title}: add a heading row with the financial year above the amounts.")
                continue
            cell = row[column if column is not None else 1]
            value = cached[sheet.title][cell.coordinate].value
            if (cell.data_type=="f" and value is None) or cell.data_type=="e":
                raise ValueError(f"{sheet.title}!{cell.coordinate}: the formula has no saved result. Open the file in Excel, save it and upload again.")
            add(label,value,page,f"{sheet.title}!{cell.coordinate}",unit,
                cell.value if cell.data_type=="f" else None,year if column is not None else None)
    return rows


if __name__ == "__main__":
    import resource
    resource.setrlimit(resource.RLIMIT_CPU, (20, 20))
    try:
        print(json.dumps(extract(sys.argv[1], sys.argv[2], sys.stdin.buffer), allow_nan=False))
    except ValueError as error:
        sys.exit(f"REASON: {error}")
