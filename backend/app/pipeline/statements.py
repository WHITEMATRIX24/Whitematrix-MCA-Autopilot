"""Read comparative rupee statements by caption, period and explicit schedule links."""
import re
from decimal import Decimal, ROUND_HALF_UP
from datetime import date

CIN = re.compile(r"\b[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}\b",re.I)
CAPTIONS = {
    "exceptional items":"exceptionalItems","extraordinary items":"extraordinaryItems",
    "intangible assets":"intangibles","capital work-in-progress":"capitalWork",
    "non-current investments":"nonCurrentInvestments","inventories":"inventories",
    "short term borrowings":"shortBorrowings","long-term borrowings":"longBorrowings","long term borrowings":"longBorrowings",
    "other non-current assets":"otherNonCurrentAssets","current investments":"currentInvestments",
    "deferred tax liabilities (net)":"deferredTaxLiabilities","deferred tax liabilities":"deferredTaxLiabilities",
    "intangible assets under development":"intangibleDevelopment",
    "long-term loans and advances":"longAdvances","short-term loans and advances":"shortAdvances",
    "cost of materials consumed":"materialsConsumed","purchases of stock in trade":"stockPurchases",
    "share capital":"shareCapital", "reserves and surplus":"reserves",
    "money received against share warrants":"warrants",
    "other current liabilities":"otherCurrentLiabilities",
    "short term provisions":"shortProvisions", "tangible assets":"ppe",
    "deferred tax assets (net)":"deferredTaxAssets","trade receivables":"tradeReceivables",
    "cash and cash equivalents":"cashEquivalents","other current assets":"otherCurrentAssets",
    "revenue from operations":"turnover","total revenue":"totalIncome","total income":"totalIncome",
    "employee benefits expense":"employeeBenefits","employee benefit expenses":"employeeBenefits",
    "finance costs":"financeCosts","finance cost":"financeCosts","other expense":"otherExpenses",
    "other expenses":"otherExpenses","total expense":"totalExpenses","total expenses":"totalExpenses",
    "profit before tax":"profitBeforeTax","for current year":"currentTax","current tax":"currentTax",
    "deferred tax":"deferredTax","profit/(loss) for the period":"profitAfterTax",
    "profit after tax":"profitAfterTax","basic & diluted":"basicDilutedEPS",
    "depreciation and amortization expense":"depreciationExpense","audit fees":"auditFees",
    "property, plant and equipment":"ppe","property plant and equipment":"ppe",
    "trade payables":"tradePayables","other non-current liabilities":"otherNonCurrentLiabilities",
    "long-term provisions":"longProvisions","long term provisions":"longProvisions",
    "short-term borrowings":"shortBorrowings","cash and bank balances":"cashEquivalents",
    "total revenue from operations":"turnover",
    "total assets":"totalAssets","total equity":"totalEquity","total liabilities":"totalLiabilities",
    "turnover":"turnover","tax expense":"taxExpense",
    "statutory audit fees":"auditFees","statutory audit fee":"auditFees",
    "changes in inventories":"inventoryChange","depreciation and amortisation expense":"depreciationExpense",
    "depreciation and amortization expenses":"depreciationExpense",
    "depreciation and amortisation expenses":"depreciationExpense",
    "payments to auditors":"auditorPayments","payment to auditors":"auditorPayments",
    "audit fee":"auditFees","income from services":"serviceIncome",
    "other long term liabilities":"otherNonCurrentLiabilities","total equity and liabilities":"combinedTotal",
    "deferred tax liability":"deferredTaxLiabilities","employee benefits expenses":"employeeBenefits",
    "purchase of stock in trade":"stockPurchases","current tax expense":"currentTax",
    "profit before exceptional items and tax":"preExceptional","profit/(loss) before tax":"profitBeforeTax",
    "profit for the year":"profitAfterTax","profit/(loss) for the year":"profitAfterTax",
    "(loss)/profit for the year":"profitAfterTax","profit for the period":"profitAfterTax",
    "profit after tax for the year":"profitAfterTax","profit/(loss) after tax":"profitAfterTax",
    "basic":"basicEPS","diluted":"dilutedEPS",
}


def simplify(s):
    """One spelling for captions that differ only in numbering, dashes, '&' or -ise/-ize."""
    s=norm(str(s).replace("’","'")).replace("&"," and ").replace("amortis","amortiz")
    s=re.sub(r"[-–—/,]"," ",s)
    s=re.sub(r"^(?:(?:\(?(?:[ivx]{1,5}|[a-z]|\d{1,2})[).]|(?:less|add)\s*:)\s*)+|^[ivx]{1,5}\s+","",s.strip())
    return " ".join(re.sub(r"[;:*]+(?: and)?$","",s.strip()).split())


def caption(label):
    """Form key for a balance sheet or profit and loss caption, or None."""
    s=simplify(label)
    if s.startswith("total outstanding dues of micro"):return "msmePayables"
    if s.startswith("total outstanding dues of creditors other than micro"):return "otherPayables"
    if s.startswith("changes in inventor"):return "inventoryChange"
    if s.startswith("profit before exceptional and extraordinary"):return "preExceptional"
    if s.startswith("profit before extraordinary"):return "preExtraordinary"
    if re.match(r"short term provisions\b",s):return "shortProvisions"
    bare=s
    while bare not in SIMPLE and re.search(r"\s*\([^()]*\)$",bare):bare=re.sub(r"\s*\([^()]*\)$","",bare)
    return SIMPLE.get(bare)


DAY=r"(?:31(?:st)?[\s./-]+(?:03|mar(?:ch)?)|mar(?:ch)?\s+31(?:st)?)[\s.,/'’-]+(\d{4}|\d{2})\b"
FY=r"(?:FY\s*)?\b(20\d{2})\s*[-–/]\s*(\d{4}|\d{2})\b"
LEAD=r"(?:figures\s+)?(?:as\s+(?:on|at)\s+|(?:for\s+the\s+)?(?:financial\s+)?(?:year|period)\s+ended\s+(?:on\s+)?)?"


def year_end(v):
    if isinstance(v,date):
        return v.year if (v.month,v.day)==(3,31) else None
    text = " ".join(str(v).split())
    m=re.fullmatch(LEAD+DAY+r"(?:\s*\(?(?:₹|rs\.?|inr|amount[^)]*|(?:un)?audited)\)?)*",text,re.I)
    if m:
        return int(m[1])+(2000 if len(m[1])==2 else 0)
    fy=re.fullmatch(FY,text,re.I)
    if fy and str(int(fy[1])+1).endswith(fy[2]):
        return int(fy[1])+1
    return None


def detect_sheet_unit(header_text):
    if re.search(r"\bcrores?\b|\brs\.?\s*in\s*cr\.?\b", header_text):
        return "crores", UNIT_MULTIPLIERS["crores"]
    if re.search(r"\blakhs?\b|\blacs?\b", header_text):
        return "lakhs", UNIT_MULTIPLIERS["lakhs"]
    if re.search(r"\bthousands?\b|['’]000\b", header_text):
        return "thousands", UNIT_MULTIPLIERS["thousands"]
    if re.search(r"\bhundreds?\b|['’]00\b", header_text):
        return "hundreds", UNIT_MULTIPLIERS["hundreds"]
    return "inr", Decimal(1)


def norm(s):
    return re.sub(r"^\([a-z0-9iv]+\)\s*","", " ".join(str(s).lower().split()))


SIMPLE = {simplify(k):v for k,v in CAPTIONS.items()}


def money(n):
    return str(n.quantize(Decimal('0.01'),rounding=ROUND_HALF_UP))


UNIT_MULTIPLIERS = {
    "inr": Decimal(1),
    "rs": Decimal(1),
    "rupees": Decimal(1),
    "hundreds": Decimal(100),
    "thousands": Decimal(1000),
    "lakhs": Decimal(100000),
    "crores": Decimal(10000000),
}


def parse_indian_number(raw):
    """Parse Indian/international formatted numbers, parentheses negatives, and explicit zero."""
    if isinstance(raw, bool):
        raise ValueError("Boolean is not a valid financial amount")
    if isinstance(raw, (int, float)):
        return Decimal(str(raw))
    text = str(raw).strip()
    if text in ("", "-"):
        return None
    negative = False
    if text.startswith("(") and text.endswith(")"):
        negative = True
        text = text[1:-1].strip()
    text = re.sub(r"^(?:INR|Rs\.?|₹)\s*", "", text, flags=re.I)
    if text.startswith("-") or text.startswith("−"):
        negative = True
        text = text[1:].strip()
    if not re.fullmatch(r"(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d+)?", text):
        return None
    val = Decimal(text.replace(",", ""))
    return -val if negative else val


def merged_cell_value(sheet, row_idx, col_idx):
    """Resolve top-left value for merged Excel cells; return None if unmerged and empty."""
    cell = sheet.cell(row=row_idx, column=col_idx)
    if cell.value is not None:
        return cell.value
    for rng in sheet.merged_cells.ranges:
        if rng.min_row <= row_idx <= rng.max_row and rng.min_col <= col_idx <= rng.max_col:
            return sheet.cell(row=rng.min_row, column=rng.min_col).value
    return None


def extract_trial_balance(wb, cache, year):
    """Extract structured rows from visible or flagged-hidden Trial Balance worksheets."""
    out = []
    for page, sheet in enumerate(wb, 1):
        is_hidden_sheet = sheet.sheet_state != "visible"
        header_text = " ".join(
            str(merged_cell_value(sheet, r, c) or "").lower()
            for r in range(1, min(8, sheet.max_row) + 1)
            for c in range(1, min(12, sheet.max_column) + 1)
        )
        if "trial balance" not in sheet.title.lower() and "trial balance" not in header_text:
            continue
        if sheet.max_row * sheet.max_column > 250000:
            raise ValueError("Worksheet resource limit")
        cached = cache[sheet.title]
        col_map = {}
        start_row = None
        for idx in range(1, min(20, sheet.max_row) + 1):
            row_vals = [
                (c, norm(merged_cell_value(sheet, idx, c) or ""))
                for c in range(1, min(15, sheet.max_column) + 1)
            ]
            labels = {v: c for c, v in row_vals if v}
            if any(k in labels for k in ("debit", "dr", "dr.")) and any(
                k in labels for k in ("credit", "cr", "cr.")
            ):
                col_map["label"] = next(
                    (labels[k] for k in ("particulars", "ledger", "account", "account name", "description") if k in labels),
                    1,
                )
                col_map["debit"] = next(labels[k] for k in ("debit", "dr", "dr.") if k in labels)
                col_map["credit"] = next(labels[k] for k in ("credit", "cr", "cr.") if k in labels)
                col_map["closing"] = next(
                    (labels[k] for k in ("closing balance", "closing", "net balance") if k in labels),
                    None,
                )
                start_row = idx + 1
                break
        if not start_row:
            continue
        for idx in range(start_row, sheet.max_row + 1):
            is_hidden_row = bool(sheet.row_dimensions[idx].hidden)
            raw_label = merged_cell_value(sheet, idx, col_map["label"])
            if raw_label is None or not str(raw_label).strip():
                continue
            label_text = str(raw_label).strip()
            for side in ("debit", "credit", "closing"):
                col_idx = col_map.get(side)
                if not col_idx:
                    continue
                cell = sheet.cell(row=idx, column=col_idx)
                cval = cached.cell(row=idx, column=col_idx).value
                if cell.data_type == "f" and cval is None:
                    raise ValueError(f"Missing cached formula result at {sheet.title}!{cell.coordinate}")
                parsed = parse_indian_number(cval)
                if parsed is None:
                    continue
                warnings = []
                if is_hidden_sheet:
                    warnings.append("Hidden worksheet")
                if is_hidden_row:
                    warnings.append("Hidden row")
                loc = f"{sheet.title}!{cell.coordinate}"
                row_item = dict(
                    field="trialBalanceLine",
                    label=f"{label_text} ({side})",
                    raw=str(cval),
                    value=money(parsed),
                    page=page,
                    location=loc,
                    unit="inr",
                    period=year,
                    formula=cell.value if cell.data_type == "f" else None,
                    refs=loc,
                    origin="statement",
                )
                if warnings:
                    row_item["warning"] = "; ".join(warnings)
                out.append(row_item)
    return out


def comparative(wb,cache,year):
    sheets=[s for s in wb if s.sheet_state=="visible"]
    if any(s.max_row*s.max_column>250000 for s in sheets):
        raise ValueError("Worksheet resource limit")
    def title(sheet):
        return ' '.join(
            str(merged_cell_value(sheet, r, c)).lower()
            for r in range(1, min(10, sheet.max_row) + 1)
            for c in range(1, min(12, sheet.max_column) + 1)
            if merged_cell_value(sheet, r, c) is not None
        )
    def is_bs(sheet, text):
        sname = sheet.title.strip().lower()
        if re.search(r"\b(note|notes|sch|schedule|annex|working|calc|ratio|dep|asset|tax|summary|tb)\b", sname):
            return False
        return "balance sheet as" in text or (
            "balance sheet" in text and sname in ("bs", "balance sheet")
        )
    def is_pl(sheet, text):
        text = text.replace("&", "and")
        sname = sheet.title.strip().lower()
        if re.search(r"\b(note|notes|sch|schedule|annex|working|calc|ratio|dep|asset|tax|summary|tb)\b", sname):
            return False
        return "statement of profit and loss" in text or (
            "profit and loss" in text and (sname in ("p&l", "pl", "profit and loss") or (
                re.search(r"(?:year|period) ended", text) and "notes " not in text))
        )
    titles={s.title:title(s) for s in sheets}
    # Require explicit statement headings (not bare "BS"/"P&L" tab names used by legacy simple workbooks)
    if not any(is_bs(s, titles[s.title]) or is_pl(s, titles[s.title]) for s in sheets):
        return None
    if not re.fullmatch(r"\d{4}-\d{2}",year):
        raise ValueError("Reporting year required")
    end=int(year[:4])+1
    rows=[]
    parts={}
    def emit(key,value,label,loc,page,raw=None,formula=None,previous=None,unit=None,warning=None):
        row=dict(field=key,label=label,raw=str(raw if raw is not None else value),value=str(value),
                 page=page,location=loc,unit=unit,period=year,formula=formula,previous=previous,refs=loc,origin="statement")
        if warning:
            row["warning"]=warning
        rows.append(row)
        parts.setdefault(key,[]).append(row)
        return row
    def one(key):
        values=parts.get(key,[])
        return values[0] if len(values)==1 else None
    for hidden_sheet in [s for s in wb if s.sheet_state != "visible"]:
        hpage=wb.sheetnames.index(hidden_sheet.title)+1
        rows.append(dict(
            field="hiddenSheetWarning",
            label=f"Hidden worksheet: {hidden_sheet.title}",
            raw=hidden_sheet.title,
            value="Hidden worksheet excluded from statement totals",
            page=hpage,
            location=f"{hidden_sheet.title}!A1",
            unit=None,
            period=year,
            formula=None,
            refs=f"{hidden_sheet.title}!A1",
            origin="statement",
            warning="Hidden worksheet excluded from totals; review manually.",
        ))
    for s in sheets:
        page=wb.sheetnames.index(s.title)+1
        header=titles[s.title]
        main=is_bs(s, header) or is_pl(s, header)
        unit_name, unit_mult = detect_sheet_unit(header) if main else ("inr", Decimal(1))
        col=prev=None
        section=""
        found=False
        for idx,r in enumerate(s.iter_rows(),1):
            is_hidden_row=bool(s.row_dimensions[idx].hidden)
            if main and idx<=10:
                for c in r:
                    for cin in CIN.findall(str(c.value)):
                        if not any(q['value']==cin.upper() for q in parts.get("cin",[])):
                            emit("cin",cin.upper(),"CIN",s.title+"!"+c.coordinate,page)
            if main:
                for c in r:
                    member=re.fullmatch(r"M\.?\s*NO\.?\s*:?\s*(\d{5,8})",str(c.value),re.I)
                    if member:emit("membershipNumber",member[1],"Auditor membership",s.title+"!"+c.coordinate,page,c.value)
                    for din in re.findall(r"\bDIN\s*[:-]?\s*(\d{8})\b",str(c.value),re.I):
                        emit("directorDin",din,"Signing director",s.title+"!"+c.coordinate,page,c.value)
            periods=[(i,v) for i,c in enumerate(cache[s.title][idx]) if (v:=year_end(c.value))]
            if periods:
                col=prev=None
                indices=[i for i,v in periods if v==end]
                if len(indices)>1 and main:raise ValueError(f"{s.title}: more than one column is headed 31 March {end}. Keep one.")
                # The years can sit up to two rows above or below the "Particulars" heading.
                if len(indices)==1 and any(simplify(c.value or "") in ("particulars","description")
                        for near in s.iter_rows(min_row=max(1,idx-2),max_row=idx+2,max_col=indices[0]) for c in near):
                    col=indices[0]
                    prev=next((i for i,v in periods if v==end-1),None)
                    found=True
                    header_ref=s.title+"!"+r[col].coordinate
                continue
            if col is None:continue
            labels=[simplify(c.value) for c in r[:col] if isinstance(c.value,str)]
            if 'assets' in labels:section='assets'
            if 'equity and liabilities' in labels:section='liabilities'
            key=None
            for label in labels:
                if re.fullmatch(r"total(?: \([^)]*\))?",label) and section:
                    key="totalAssets" if section=="assets" else "combinedTotal"
                else:key=caption(label)
                if key:break
            if not key or (not main and key not in ("auditFees","serviceIncome")):continue
            c=r[col]
            x=cache[s.title][c.coordinate]
            loc=s.title+"!"+c.coordinate
            if x.data_type=="e" or (c.data_type=="f" and x.value is None):
                rows.append(dict(
                    field=key,
                    label=label,
                    raw=str(c.value),
                    value="",
                    page=page,
                    location=loc,
                    unit=unit_name,
                    period=year,
                    formula=c.value if c.data_type=="f" else None,
                    refs=loc,
                    origin="statement",
                    warning="Missing cached formula result; recalculate workbook before filing." + (" Hidden row." if is_hidden_row else ""),
                ))
                continue
            if x.value in (None,"","-"):continue
            parsed = parse_indian_number(x.value)
            if parsed is None:
                raise ValueError(f"{loc}: \"{x.value}\" is not an amount. Correct the cell.")
            prior_raw = cache[s.title][r[prev].coordinate].value if prev is not None else None
            prior_parsed = parse_indian_number(prior_raw) if prior_raw is not None else None
            if key.endswith("EPS"):mult=Decimal(1)
            else:mult=unit_mult
            scaled = parsed * mult
            scaled_prior = (
                None
                if prior_raw is None
                else (str(prior_raw) if mult == 1 else (None if prior_parsed is None else money(prior_parsed * mult)))
            )
            emit(
                key,
                money(scaled),
                label,
                loc,
                page,
                x.value,
                c.value if c.data_type=="f" else None,
                scaled_prior,
                "inr",
                "Hidden row" if is_hidden_row else None,
            )
        if main and found and not one('financialYearEnd'):
            emit('financialYearEnd',f'{end}-03-31','Reporting date',header_ref,page)
        if main and not found:raise ValueError(f"{s.title}: no column is headed with the year ended 31 March {end}. Check the financial year and the column headings.")
    def derive(key,items,signs,label):
        total=sum(Decimal(item['value'])*sign for item,sign in zip(items,signs))
        emit(key,money(total),label,' + '.join(item['location'] for item in items),items[0]['page'],total,label,unit='inr')
    cap,res,total=map(one,['shareCapital','reserves','combinedTotal'])
    if cap and res and total:
        funds=[cap,res]+parts.get("warrants",[])
        derive("totalEquity",funds,[1]*len(funds),"Capital plus reserves and reported warrants")
        derive("totalLiabilities",[total]+funds,[1]+[-1]*len(funds),"Equity and liabilities less shareholders’ funds")
    pbt,pat=one("profitBeforeTax"),one("profitAfterTax")
    if pbt and pat and one("currentTax"):
        tax=[one("currentTax")]+parts.get("deferredTax",[])
        if Decimal(pbt['value'])-Decimal(pat['value'])==sum(Decimal(q['value']) for q in tax):
            derive("taxExpense",tax,[1]*len(tax),"Reported taxes reconciled to profit before and after tax")
    # Remove fees only if the audited expense line explicitly points to a SUM containing that fee.
    other,fee=one("otherExpenses"),one("auditFees")
    if other and fee:
        link=re.fullmatch(r"=\+?(?:'([^']+)'|([\w]+))!([A-Z]+)(\d+)",(other["formula"] or "").replace("$",""))
        if link:
            name=link[1] or link[2]
            formula=str(wb[name][link[3]+link[4]].value).replace("$","")
            span=re.fullmatch(r"=SUM\(([A-Z]+)(\d+):\1(\d+)\)",formula,re.I)
            ref=re.fullmatch(re.escape(name)+r"!([A-Z]+)(\d+)",fee['location'])
            if (span and ref and ref[1]==span[1] and int(span[2])<=int(ref[2])<=int(span[3])
                and int(span[3])<=cache[name].max_row):
                values=[cache[name][span[1]+str(i)].value for i in range(int(span[2]),int(span[3])+1)]
                if (any(v is not None and not isinstance(v,(int,float)) for v in values) or
                    money(sum((Decimal(str(v or 0)) for v in values),Decimal(0)))!=other['value']):
                    raise ValueError("Inconsistent expense schedule")
                other['field']="otherExpensesGross"
                derive("otherExpenses",[other,fee],[1,-1],"Other expense less included audit fee")
    if fee and other and other["field"]=="otherExpenses":
        other["field"]="unverifiedExpenseSplit"
    return rows


AMOUNT=re.compile(r"\(?[-−]?[\d,]*\d(?:\.\d+)?\)?|[-–—]|nil",re.I)
NOTE=re.compile(r"\d{1,2}(?:\.\d{1,2})?[a-z]?",re.I)


def text_statements(pages,year):
    """Read statement tables from PDF or scanned text, by giving comparative() one sheet per page."""
    from openpyxl import Workbook
    wb=Workbook()
    wb.remove(wb.active)
    numbers,scans,scaled={},set(),{}
    for page in pages:
        lines=[" ".join(t.split()) for t in page["text"].splitlines()]
        top=" ".join(lines[:10]).lower().replace("&","and")
        title=next((i for i,t in enumerate(lines[:10]) if re.match(
            r"(?:standalone |audited )*(?:balance sheet as |(?:statement of )?profit and loss\b)",t.lower().replace("&","and"))),None)
        if title is None or "consolidated" in top or re.search(r"\bnotes (?:to|forming)\b",top):continue
        # Years in reading order give the column order. They can share a line or take one each.
        found=[]
        for i,t in enumerate(lines[title+1:title+12],title+1):
            here=[year_end(m[0]) for m in re.finditer(DAY+"|"+FY,t,re.I)]
            if here and not found:header=i
            found+=[y for y in here if y]
            if len(found)>1:break
        if not found or len(found)>2 or len(set(found))!=len(found) or int(year[:4])+1 not in found:continue
        ws=wb.create_sheet(f"Page {page['pageNumber']}")
        numbers[ws.title]=page["pageNumber"]
        scaled[ws.title]=detect_sheet_unit(top)[0]
        if page["method"]=="tesseract_ocr":scans.add(ws.title)
        previous=""
        for i,t in enumerate(lines):
            if i==header:
                ws.append(["Particulars",*[f"31.03.{y}" for y in found]])
                continue
            words=t.replace("₹"," ").split()
            n=len(words)
            while n and AMOUNT.fullmatch(words[n-1]):n-=1
            name,values=" ".join(words[:n]),words[n:]
            if i>header and name and len(values)==len(found)+1 and NOTE.fullmatch(values[0]):values=values[1:]
            elif i>header and values and NOTE.fullmatch(values[0]) and not re.search(r"basic|diluted",name,re.I):
                values=[]  # A note number beside a single amount does not say which year the amount is for.
            values=["" if re.fullmatch(r"[-–—]|nil",v,re.I) else v for v in values]
            if i<header or not name or len(values)!=len(found) or any(v and parse_indian_number(v) is None for v in values):
                ws.append([t or None])
                previous=t if i>header else ""
                continue
            # A caption can wrap onto this line, or end in a note number the scan misread.
            name=next((n for n in (name,previous+" "+name,re.sub(r"\s\S{1,3}$","",name)) if caption(n)),name)
            ws.append([name,*values])
            previous=""
    if not wb.sheetnames:return []
    rows=comparative(wb,wb,year) or []
    for r in rows:
        sheet=r["location"].split("!")[0]
        r["page"]=numbers[sheet]
        r["location"]=r["refs"]=re.sub(r"(Page \d+)![A-Z]+(\d+)",r"\1, line \2",r["location"])
        if sheet in scans:r["origin"]="scan"
        if scaled[sheet]!="inr" and r["unit"]=="inr":
            r["warning"]=f"Printed in {scaled[sheet]}. Confirm the amount in full rupees."
    return rows
