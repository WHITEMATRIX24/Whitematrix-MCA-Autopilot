"""Evidence from company report packs. Never convert rounded schedules to rupees."""
import re
from datetime import datetime
from statements import CIN

def report(lines, origin):
    out=[]
    def put(field,value,loc,raw=None):
        page,n=loc
        ref=f"Paragraph {n}" if origin=="word" else f"Page {page}, line {n}"
        out.append(dict(field=field,label=field,raw=raw or value,value=value,page=page,
                        location=ref,refs=ref,period=None,unit=None,formula=None,origin=origin))
    first="\n".join(t for _,_,t in lines[:40])
    board=re.search(r"Extract of Board.s Report",first,re.I) and "_SRN_FORM_" in first
    if board:
        m=re.search(r"([A-Z][A-Z &.()-]+\s+LIMITED)\s+\*Name of the Company",first)
        if m:put("companyName"," ".join(m[1].split()),(1,first[:m.start()].count("\n")+1))
        dates=[]
        for p,n,t in lines:
            if re.match(r"^\d+\s+\d\d/\d\d/\d{4}\s+\d+\s+\d+\s+\d",t) and p==1:
                dates.append(datetime.strptime(t.split()[1],"%d/%m/%Y").date().isoformat())
                put("meetingRecord",t,(p,n))
            m=re.fullmatch(r"(Female|Male|Transgender)\s+(\d+)",t,re.I)
            if m:put(m[1].lower()+"Employees",m[2],(p,n),t)
        if dates:
            put("boardMeetingDates",", ".join(sorted(dates)),(1,out[-1]["location"].split()[-1]),"Board meetings on page 1")
        return out
    if not CIN.search(first) or not re.search(r"directors.? report|annual general meeting|board.s report", " ".join(t for _,_,t in lines[:100]),re.I):
        return []
    for p,n,t in lines:
        end=re.search(r"(?:balance sheet as (?:on|at)|year ended)\s+(?:31(?:st)? March|March 31),?\s*(20\d{2})",t,re.I)
        if end:
            field="financialYearEnd" if re.search(r"balance sheet as (?:on|at)",t,re.I) else "periodMention"
            if not any(q["field"]==field and q["value"]==end[1]+"-03-31" for q in out):
                put(field,end[1]+"-03-31",(p,n),t)
    scaled={p for p,n,t in lines if n<7 and re.search(r"['’]00\b",t)}
    seen=set()
    for p,n,t in lines:
        loc=p,n
        if p in scaled:
            m=re.fullmatch(r"(Revenue from Operations|Employee Benefit Expenses|Finance Costs|Other Expenses)\s+\d{1,2}\s+([\d,]+)\s+[\d,]+",t,re.I)
            if m:
                put("roundedComparison",m[2],loc,t)
                out[-1].update(label=m[1],unit="hundreds")
        if re.search(r"Transactions With Related Party\s*[-–:]\s*NIL\s*$",t,re.I):
            put("relatedPartyTransactions","No",loc,t)
        if re.search(r"company is not liable for CSR activities",t,re.I):
            put("csrStatement",t,loc)
        for key,pattern in [("cin",CIN),("directorDin",re.compile(r"\bDIN\s*[:-]?\s*(\d{8})\b",re.I))]:
            for v in pattern.findall(t):
                if v.upper() not in seen:
                    put(key,v.upper(),loc,t)
                    seen.add(v.upper())
        if p==1 and n==1 and re.fullmatch(r"[A-Z0-9 &.()-]+ LIMITED",t):put("companyName",t,loc)
        if p==1 and n<=6 and re.fullmatch(r"e-?mail:\s*[^ @]+@[^ @]+",t,re.I):put("companyEmail",t.split(':')[1].strip(),loc,t)
        m=re.search(r"\bMembership\s*(?:No\.?|Number)\s*:?\s*(\d{5,6})\b",t,re.I)
        if m:put("membershipNumber",m[1],loc,t)
        m=re.match(r"([A-Z .]+?)\s+Chartered Accountant\b.*appointed as auditors",t)
        if m:put("auditorName",m[1],loc,t)
        for m in re.finditer(r"\b(adjourned )?Annual General Meeting of the Company (?:was subsequently )?held on (\d\d[./-]\d\d[./-]\d{4})",t,re.I):
            try:v=datetime.strptime(re.sub("[.-]","/",m[2]),"%d/%m/%Y").date().isoformat()
            except ValueError:continue
            put("adjournedDate" if m[1] else "agmDate",v,loc,t)
            if not m[1]:put("agmHeld","Yes",loc,t)
            elif re.search(r"approved and adopted",t[m.end():],re.I):put("adoptedAtAdjournedAgm","Yes",loc,t)
        if origin=="word" and re.search(r"complied with .*Maternity Benefit Act",t,re.I):put("employeeDisclosure",t,loc)
        m=re.match(r"Date\s*:\s*(\d{2}[-./]\s*\d{2}[-./]\s*\d{4})\b",t,re.I)
        if m:put("documentDate",m[1],loc,t)
    return out
