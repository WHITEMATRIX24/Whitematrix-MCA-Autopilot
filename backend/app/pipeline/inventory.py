"""Bind evidence to the versioned walkthrough. Only field labels live here."""
import json
from pathlib import Path
import re
from decimal import Decimal, ROUND_HALF_UP
from datetime import datetime

FIELDS = json.loads(Path(__file__).with_name("aoc_inventory.json").read_text())
KEYS = {
    "exceptionalItems":345,"extraordinaryItems":347,"preExceptional":344,"preExtraordinary":346,
    "longBorrowings":82,"deferredTaxLiabilities":83,"shortBorrowings":86,"intangibles":93,
    "capitalWork":94,"intangibleDevelopment":95,"nonCurrentInvestments":96,"longAdvances":98,
    "otherNonCurrentAssets":99,"currentInvestments":100,"inventories":101,"shortAdvances":104,
    "materialsConsumed":330,"stockPurchases":331,
    "cin":1,"authorisedCapital":2,"companyName":4,"registeredOffice":5,"companyEmail":6,
    "financialYearStart":7,"financialYearEnd":8,"statementNature":10,"adoptedAtAdjournedAgm":12,
    "boardApprovalDate":9,"agmHeld":31,"agmDate":32,"agmDueDate":33,"agmExtensionGranted":34,
    "membershipNumber":47,"auditorName":48,"shareCapital":78,"reserves":79,"warrants":80,
    "otherCurrentLiabilities":89,"shortProvisions":90,"combinedTotal":91,"ppe":92,
    "deferredTaxAssets":97,"tradeReceivables":102,"cashEquivalents":103,"otherCurrentAssets":105,
    "totalAssets":106,"totalIncome":329,"employeeBenefits":335,"auditFees":337,"financeCosts":340,
    "otherExpenses":342,"totalExpenses":343,"profitBeforeTax":348,"currentTax":349,"serviceIncome":321,
    "deferredTax":350,"profitAfterTax":355,"relatedPartyTransactions":397,"auditorOpinion":414,
    "basisOfOpinion":415,"managementResponsibilities":419,"auditResponsibilities":420,
    "boardMeetingCount":475,"directorsResponsibility":506,"appointmentRemuneration":509,
    "auditorRemarksReply":511,"dividendProposal":521,
    "riskManagement":524,"technology":525,"energy":526,"internalComplaintsCommittee":547,
    "employeeDisclosure":551,
    "femaleEmployees":552,"maleEmployees":553,"transgenderEmployees":554,
}
def indexed(row, number, value, formula=None):
    item=FIELDS[number-1]
    assert item["id"]==number
    return dict(row,field=f"inventory{number}",label=item["field"],value=str(value),
                formula=formula,refs=row["location"],inventoryId=number)

def bind(rows, *, derive=True):
    # A form export is a comparison source. Do not reinterpret it as a report.
    if not any(r.get("origin") in ("word","statement","scan") for r in rows):
        return rows
    extra=[]
    meetings=[]
    for r in rows:
        key=r["field"]
        if key in KEYS:
            r["inventoryId"]=KEYS[key]
        if key=="serviceIncome":
            r["warning"]="Uncertain domestic allocation. Confirm sales geography against invoices."
        if key=="foreignExchangeNote":
            for phrase,num in [("raw materials",368),("components and spare parts",369),
                  ("capital goods",370),("export of goods",361),("interest and dividend",362),
                  ("other income",366),("earnings in foreign exchange",367)]:
                if re.match(r"^(?:[ivx]+[.]|\([a-z]\))?\s*"+phrase,r["label"],re.I):
                    r["inventoryId"]=num
            if "remitted" in r["label"].lower() and "dividend" in r["label"].lower():r["inventoryId"]=376
        if key=="financialYearEnd":
            for i in (77,318):
                extra.append(indexed(r,i,r["value"],"Repeat statement period"))
        if key=="meetingRecord" and r.get("origin")=="word":
            try:
                date,total,present=r["value"].split(" | ")
                day=datetime.strptime(re.sub(r"[-.]","/",date),"%d/%m/%Y").date()
                if 0<=int(present)<=int(total) and int(total)>0:
                    meetings.append((day,total,present,r))
            except ValueError:
                continue
        if key=="basicDilutedEPS":
            for i in (380,381):
                item = indexed(r,i,r["raw"],"Combined basic and diluted EPS")
                item["warning"] = "Combined EPS; verify basic vs diluted and integer rounding."
                extra.append(item)
    if len({m[0] for m in meetings})==len(meetings) and len(meetings)==sum(r["field"]=="meetingRecord" for r in rows):
        for j,(day,total,present,row) in enumerate(sorted(meetings)[:6]):
            percent=(Decimal(present)*100/Decimal(total)).quantize(Decimal(".01"),rounding=ROUND_HALF_UP)
            for k,v in enumerate((day.isoformat(),total,present,f"{percent}%")):
                extra.append(indexed(row,476+j*4+k,v,"Present / strength × 100" if k==3 else None))
    if derive:
        # Do not assume the absence of extraordinary items from an empty cell.
        eps=[r for r in rows if r["field"]=="basicDilutedEPS"]
        extraordinary=[r for r in rows if r["field"]=="extraordinaryItems"]
        if len(eps)==len(extraordinary)==1 and eps[0]["page"]==extraordinary[0]["page"] and Decimal(extraordinary[0]["raw"])==0:
            for i in (356,357,358,359):
                item = indexed(eps[0],i,eps[0]["raw"],"Combined EPS with explicit zero extraordinary items at "+extraordinary[0]["location"])
                item["warning"] = "Combined EPS; verify basic vs diluted and integer rounding."
                extra.append(item)
        notes=[r for r in rows if r["field"]=="foreignExchangeNote"]
        spend=[r for r in notes if re.search("expenditure in foreign currency",r["label"],re.I)]
        imports=[r for r in notes if r.get("inventoryId") in (368,369,370,376)]
        # The breakouts may not be individually available. Never infer them from a total.
        if (len(spend)==1 and len(imports)==4 and len({r["inventoryId"] for r in imports})==4
            and len({r["location"].split(",")[0] for r in spend+imports})==1
            and all(re.fullmatch(r"0+(?:[.]0+)?",r["value"]) for r in spend+imports)):
            for i in (377,383):
                extra.append(indexed(spend[0],i,"0","All reported aggregates zero • "+", ".join(r["location"] for r in imports)))
        for r in notes:
            if r.get("inventoryId")==367 and re.fullmatch(r"0+(?:[.]0+)?",r["value"]):
                extra.append(indexed(r,382,r["value"],"Reported nil foreign exchange earnings"))
    combined = rows+extra
    # Explicitly flag cross-document conflicts on inventory ID 47 (FRN/membership) without silently selecting one.
    frn_rows = [r for r in combined if r.get("inventoryId") == 47]
    if len({re.sub(r"[.\s]+", "", str(r.get("value", "")).upper()) for r in frn_rows}) > 1:
        for r in frn_rows:
            existing = r.get("warning")
            msg = "Conflict: multiple documents disagree on auditor FRN/membership number; verify against ADT-1."
            r["warning"] = f"{existing} · {msg}" if existing else msg
    return combined

def schedules(wb,cache,end,year):
    """Read notes by caption, not sheet index. Keep class, unit and period explicit."""
    from statements import norm, year_end, detect_sheet_unit
    from asset_evidence import asset_name, asset_reconciliation
    out=[]
    for page,sheet in enumerate(wb,1):
        if sheet.sheet_state!="visible":continue
        cached=cache[sheet.title]
        def record(number,cell,unit="inr",formula=None):
            v=cached[cell.coordinate].value
            if type(v) not in (float,int) or (unit=="shares" and int(v)!=v):return
            ref=sheet.title+"!"+cell.coordinate
            row=dict(location=ref,page=page,raw=str(v),unit=unit,period=year,origin="statement")
            out.append(indexed(row,number,v,formula or (cell.value if cell.data_type=="f" else None)))
        shares=blocks=None
        asset_classes=set()
        asset_label_column=None
        _, asset_multiplier=detect_sheet_unit(" ".join(str(c.value).lower() for r in sheet.iter_rows(max_row=min(10,sheet.max_row)) for c in r if c.value))
        current=None
        for idx,row in enumerate(sheet.iter_rows(),1):
            labels={norm(c.value):i for i,c in enumerate(row) if c.data_type=="s" and c.value}
            if not labels:continue
            period=[i for i,c in enumerate(row) if c.value and year_end(cached[c.coordinate].value)]
            if period:
                current=next((i for i in period if year_end(cached[row[i].coordinate].value)==end),None)
                shares=None
            if "equity shares" in labels and current is not None and "particulars" in labels:
                columns=cached[idx+1]
                shares={}
                for title,ids in [("equity shares",(197,201,250,267)),("preference shares",(271,275,None,313))]:
                    col=labels.get(title)
                    if col is not None and col+1<len(columns) and norm(columns[col].value) in ("number","nos.","no.") and norm(columns[col+1].value) in ("rs","rs.","inr","₹"):
                        shares[col]=ids
                limit=idx+12
            if shares and idx<=limit:
                for k,label in enumerate(("shares outstanding at the beginning of the year","shares issued during the year","shares bought back during the year","shares outstanding at the end of the year")):
                    if label not in labels:continue
                    for col,ids in shares.items():
                        n=ids[k]
                        if n:
                            record(n,row[col],"shares")
                            # A single rupee column does not prove separate nominal and paid-up values.
                            count=row[col]
                            amount=row[col+1]
                            if type(cached[count.coordinate].value) in (int,float):
                                record(n+1,amount,formula="Reported amount • confirm nominal vs paid-up")
                            # Extract explicit separate paid-up INR column only when header proves it is paid-up.
                            if col+2 < len(columns) and "paid" in norm(columns[col+2].value or "") and n in (197, 271):
                                record(n+2,row[col+2],formula="Explicit paid-up column")
            first_columns={
                key:min((labels[name] for name in aliases if name in labels),default=None)
                for key,aliases in {
                    193:("gross block","gross carrying amount","gross cost"),
                    194:("depreciation block","accumulated depreciation"),
                    None:("net block","net carrying amount","net book value"),
                }.items()
            }
            if all(col is not None for col in first_columns.values()):
                blocks={}
                asset_classes.clear()
                asset_label_column=next((labels[x] for x in ("particulars","description","asset class") if x in labels),None)
                ordered=sorted(first_columns, key=lambda k:first_columns[k])
                next_row=cached[idx+1]
                for k,key in enumerate(ordered):
                    start=first_columns[key]
                    stop=first_columns[ordered[k+1]] if k+1<len(ordered) else len(next_row)
                    closing=[]
                    for col in range(start,stop):
                        heading=norm(next_row[col].value)
                        heading=re.sub(r"^(?:cost as on|up to|upto|as on|as at|closing(?: balance)?(?: as (?:at|on))?)\s+","",heading)
                        if year_end(heading)==end:
                            closing.append(col)
                    if len(closing)==1:blocks[key]=closing[0]
                continue
            if blocks and "total" in labels:
                if all(n in blocks for n in (193,194,None)):
                    if asset_multiplier == 1:
                        for n in (193,194):record(n,row[blocks[n]])
                        diagnostics=asset_reconciliation(wb,cache,sheet,page,year,row,
                                                         [blocks[n] for n in (193,194,None)],asset_classes)
                        if diagnostics:
                            warning=diagnostics[0]["warning"]
                            if len(diagnostics)>1:warning+=" Historical purchase costs reconcile; see document evidence."
                            closing_refs={sheet.title+"!"+row[blocks[n]].coordinate for n in (193,194)}
                            for item in out[-2:]:
                                if item["location"] in closing_refs:item["warning"]=warning
                            out.extend(diagnostics)
                blocks=None
            elif blocks and asset_label_column is not None and all(n in blocks for n in (193,194,None)):
                name=row[asset_label_column].value
                has_amounts=all(type(cached[row[blocks[n]].coordinate].value) in (float,int)
                                for n in (193,194,None))
                if isinstance(name,str) and asset_name(name) and has_amounts:
                    asset_classes.add(asset_name(name))
            if current is not None and any(re.fullmatch(r"\d[\d,]* equity shares of (?:rs\.?|inr|₹)\s*[\d,.]+ each",name) for name in labels):
                context=" ".join(norm(c.value) for r in sheet.iter_rows(min_row=max(1,idx-3),max_row=idx-1) for c in r if c.value)
                if "authorised" in context and "paid up" not in context and current+1<len(row):
                    record(2,row[current+1],formula="Year-end authorised amount • check filing date")
    return out

def report_notes(lines,origin,year):
    out=[]
    def save(n,val,raw,loc,warning=None):
        p,j=loc
        ref=f"Paragraph {j}" if origin=="word" else f"Page {p}, line {j}"
        row=dict(location=ref,page=p,raw=raw,unit=None,period=None,origin=origin)
        if warning:row["warning"]=warning
        out.append(indexed(row,n,val))
    end=int(year[:4])+1
    for p,j,t in lines:
        loc=p,j
        if origin=="word":
            period=re.search(r"board meetings were held during the period April 1,\s*(\d{4}) to March 31,\s*(\d{4})",t,re.I)
            if period and int(period[1])==end-1 and int(period[2])==end:
                for key,v in [('financialYearStart',period[1]+'-04-01'),('financialYear',year)]:
                    ref=f"Paragraph {j}"
                    out.append(dict(field=key,value=v,label="Board reporting period",page=p,location=ref,raw=t,
                                    refs=ref,unit=None,period=year,formula=None,origin=origin))
            if re.search(r"approved and adopted",t,re.I) and re.search(r"adjourned annual general meeting",t,re.I) and not re.search(r"\b(revised|not adopted)\b",t,re.I):
                save(10,"Adopted",t,loc,"Confirm adoption against minutes")
                out[-1].update(field="statementNature")
            for pattern,n,v in [
                (r"transactions with related party\s*[-–:]\s*nil\s*$",171,"0"),
                (r"transactions with related party\s*[-–:]\s*nil\s*$",387,"0"),
                (r"company has no intangible assets as on 31/03/"+str(end),93,"0"),
                (r"no dues payable to suppliers registered under the micro",87,"0"),
                (r"there (was|were) no cases filed pursuant to sexual harassment",548,"0"),
                (r"company has complied with.*internal complaints committee|constituted.*internal complaints committee",547,"Yes"),
                (r"(?:has not|did not|not)\s+(?:accepted|invited)\s+any\s+deposits",158,"0"),
                (r"(?:no|nil)\s+(?:matured|unclaimed)\s+deposits\s+(?:were\s+)?unpaid",160,"0"),
                (r"company is not proposing dividend|board is not proposing dividend",522,"0"),
                (r"being a small company reporting on internal financial control",474,"Yes"),
                (r"company has complied with schedule iii",60,"Yes"),
                (r"company is not liable for csr activities",400,"None"),
                (r"depreciation has not been provided",341,"0"),
            ]:
                if re.search(pattern,t,re.I):save(n,v,t,loc,"Check scope and reporting period")
            for start,n in [(r"the company has an adequate internal control",529),(r"the company was incorporated",518),(r"there (is|are) no material changes",523),
                            (r"also, there are no significant and material orders",545),
                            (r"the company is in the process of implementing",511),
                            (r"during the year the company.s income",533),
                            (r"being a small company reporting on internal financial control",423),
                            (r"this report does not include.*auditor.s report\) order",426)]:
                if re.match(start,t,re.I):save(n,t,t,loc)
    if origin=="word":
        # Extract only when both boundaries are visible in the same document.
        for begin,stop,num in [
            (r"as required by section 143",r"with respect to the other matters",422),
            (r"with respect to the other matters.*rule 11",r"as per my report",421),
            (r"particulars of loans, guarantees or investments",r"particulars of contracts",514),
        ]:
            for i,(_,n,t) in enumerate(lines):
                if not re.match(begin,t,re.I):continue
                for _,last,end_text in lines[i+1:i+40]:
                    if re.match(stop,end_text,re.I):
                        content="\n".join(x for _,k,x in lines if n<=k<last and x)
                        save(num,content,content,(1,n),"Confirm wording and reporting period")
                        out[-1].update(location=f"Paragraphs {n}–{last-1}",refs=f"Paragraphs {n}–{last-1}")
                        break
    if origin=="scan":
        pages={}
        for p,j,t in lines:pages.setdefault(p,[]).append((j,t))
        for p,body in pages.items():
            header=" ".join(t for _,t in body[:8]).lower()
            text=" ".join(t for _,t in body)
            board="by order of the board" in text.lower() and "director" in text.lower()
            statement=bool(re.search(r"balance sheet as at|statement of profit and loss for the year ended",header))
            if statement and re.search(r"""['’"]00\b""",header):
                for j,t in body:
                    match=re.fullmatch(r"\([a-z]\) (Share Capital|Reserves and surplus|Trade Receivables|Cash and Cash Equivalents|Other Current Assets) (?:\d+|[A-Z]) ([0-9,]+) ([0-9,]+)",t,re.I)
                    if match:
                        out.append(dict(field="roundedComparison",label=match[1],location=f"Page {p}, line {j}",
                            refs=f"Page {p}, line {j}",page=p,raw=t,value=match[2],unit="hundreds",
                            period=None,formula=None,origin=origin))
            auditor="as per my report" in text.lower() and "udin" in text.lower() and "audit" in text.lower() and not statement
            dins=[]
            for j,t in body:
                for din in re.findall(r"\bDIN\s*[-:–]?\s*(\d{8})\b",t,re.I):
                    if din not in dins:
                        if len(dins)<2 and (board or statement):
                            save((22 if board else 13)+4*len(dins),din,t,(p,j),"Verify signer order")
                        dins.append(din)
            for j,t in body:
                m=re.match(r"date\s*:\s*(\d\d[-./]\s*\d\d[-./]\s*\d{4})\b",t,re.I)
                if not m:continue
                try:d=datetime.strptime(re.sub(r"\s","",re.sub("[.-]","/",m[1])),"%d/%m/%Y").date()
                except ValueError:continue
                if auditor and not dins:save(30,d.isoformat(),t,(p,j),"Check signature date")
                if board or statement:
                    for k in range(min(2,len(dins))):
                        save((25 if board else 16)+4*k,d.isoformat(),t,(p,j),"Shared date • check each signature")
    return out
