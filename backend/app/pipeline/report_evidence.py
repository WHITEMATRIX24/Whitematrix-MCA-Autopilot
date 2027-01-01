"""Evidence from company report packs. Never convert rounded schedules to rupees."""
import re
from datetime import datetime
from statements import CIN
from inventory import indexed

MONTHS="jan feb mar apr may jun jul aug sep oct nov dec".split()
DATE=r"\d{1,2}\s*[./-]\s*\d{1,2}\s*[./-]\s*\d{4}|\d{1,2}(?:st|nd|rd|th)?[\s-]+(?:day of )?[a-z]{3,9}[\s,.-]+\d{4}|[a-z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}"

def day(text):
    """ISO date for 25/09/2026, 25th September, 2026 or September 25, 2026."""
    numbers=re.findall(r"\d+",text)
    word=re.search(r"(?<![a-z])(?!day|of)[a-z]{3,9}",re.sub(r"(\d)(?:st|nd|rd|th)\b",r"\1 ",text.lower()))
    try:
        if word:numbers.insert(1,MONTHS.index(word[0][:3])+1)
        d,m,y=map(int,numbers)
        return datetime(y,m,d).date().isoformat()
    except ValueError:return None

def row(field,value,loc,raw,origin):
    page,n=loc
    ref=f"Paragraph {n}" if origin=="word" else f"Page {page}, line {n}"
    return dict(field=field,label=field,raw=raw or value,value=value,page=page,
                location=ref,refs=ref,period=None,unit=None,formula=None,origin=origin)

def auditor(lines,origin):
    """Firm, registration and membership numbers from the auditor's signature block."""
    out=[]
    text=[" ".join(t.split()) for _,_,t in lines]
    heading=next((i for i,t in enumerate(text) if len(t)<60 and re.search(r"independent auditor[’']?s?[’']? report",t,re.I)),None)
    for i,t in enumerate(text):
        if not re.fullmatch(r"(?:(?:for|m/s\.?)\s.{2,80}?,?\s*)?\(?chartered accountants?\)?[.,]?",t,re.I):continue
        before=next((j for j in range(i-1,max(-1,i-3),-1) if text[j]),None)
        at=i if re.match(r"for\s|m/s",t,re.I) else before
        if at is None or not re.match(r"for\s|m/s",text[at],re.I):continue
        name=re.sub(r",?\s*\(?chartered accountants?\)?[.,]?$","",re.sub(r"^(?:for\s+)?(?:m/s\.?\s*)?","",text[at],flags=re.I),flags=re.I)
        out.append(row("auditorName",name,lines[at][:2],text[at],origin))
        for j in range(i+1,min(i+9,len(text))):
            for field,pattern in [
                ("auditorFrn",r"(?:\bFRN|\bfirm(?:[’']?s)?\s*reg(?:istration|n|d)?\.?\s*(?:no|number)?)\b[\s.:#-]*(\d{5,6}\s?[A-Z]{1,2})\b"),
                ("membershipNumber",r"\b(?:membership|mem\.?|M\.?)\s*(?:no|number)\b[\s.:#-]*(\d{5,6})\b")]:
                m=re.search(pattern,text[j],re.I)
                if m and not any(r["field"]==field for r in out):
                    out.append(row(field,m[1].replace(" ","").upper(),lines[j][:2],text[j],origin))
        if heading is not None and heading<i:
            for j in range(i+1,min(i+12,len(text))):
                m=re.match(r"dated?\b\s*:?\s*("+DATE+")",text[j],re.I)
                if m and day(m[1]):
                    out.append(indexed(row("auditorReportDate",day(m[1]),lines[j][:2],text[j],origin),30,day(m[1])))
                    break
        break
    return out

def report(lines, origin):
    out=[]
    def put(field,value,loc,raw=None):
        out.append(row(field,value,loc,raw,origin))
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
    office=next(((p,n,t,m) for p,n,t in lines[:40] if (m:=re.match(r"\W*(?:registered|regd\.?) office(?: address)?\s*[:–-]\s*(.{10,200})$",t,re.I))),None)
    if office:put("registeredOffice",office[3][1].strip(),office[:2],office[2])
    # A notice can only announce the meeting, and its date often falls on the next line.
    for i,(p,n,t) in enumerate(lines):
        m=re.search(r"annual general meeting\b.{0,160}?\b(?:will|shall|to) be held\b.{0,60}?\b("+DATE+")",
                    " ".join(x for _,_,x in lines[i:i+4]),re.I)
        if m and re.search("annual general meeting",t,re.I) and day(m[1]):
            put("agmDate",day(m[1]),(p,n),m[0])
            out[-1]["warning"]="Planned date from the notice; confirm the meeting was held on it."
            break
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
