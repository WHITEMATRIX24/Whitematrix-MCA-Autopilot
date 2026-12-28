"""Read labelled FY values from a signed AOC-4 export for review."""
from collections import defaultdict
import re
from inventory import indexed
from aoc_layout import iso

NUMBER = r"-?[0-9][0-9,]*(?:\.[0-9]+)?"
WARNING = "Filed reference warning: verify against underlying records"

# Ordered captions below are specific to form sections. The row numbers identify
# the inventory entries and do not depend on the company or the PDF page count.
TABLES = [
    (r"I\s+EQUITY AND LIABILITIES", r"II Break-up of figures", {
        80:"warrants",81:"share application money pending allotment",82:"long term borrowings",
        83:"deferred tax liabilities \(net\)",84:"other long-term liabilities",85:"long term provisions",
        86:"short term borrowings",88:"creditors other than micro enterprises and small enterprises",
        94:"capital work -in- progress",95:"intangible assets under development",96:"non-current investments",
        98:"long term loans and advances",99:"other non-current assets",100:"current investments",
        101:"inventories",104:"short term loans and advances"}),
    (r"A Details of long term borrowings",r"B Details of short-term borrowings",{
        108:"bonds/ debentures",109:"a from banks",110:"b from other parties",
        111:"deferred payment liabilities",112:"4 deposits",113:"loans and advances from related parties",
        114:"financial lease obligations",115:"other loans & advances",116:r"total long-term borrowings \(unsecured\)"}),
    (r"B Details of short-term borrowings",r"C Details of long-term loans",{
        118:"a from banks",119:"b from other parties",120:"loans and advances from related parties",
        121:"3 deposits",122:"other loans and advances",123:r"total short-term borrowings \(unsecured\)"}),
    (r"C Details of long-term loans",r"D Details of long-term loans",{
        125:"capital advances",126:"loans and advances to other related parties",
        127:"other loans and advances",128:"total long term loan and advances",
        129:"a from related parties",130:"b from others",131:r"\(unsecured, considered good\)"}),
    (r"D Details of long-term loans",r"E Details of trade receivables",{
        133:"capital advances",134:"loans and advances to related parties",
        135:"other loans and advances",136:"total long term loan and advances",
        137:"a from related parties",138:"b from others",139:r"net long term loan and advances \(doubtful\)"}),
    (r"E Details of trade receivables",r"Amount of issue for contracts",{
        141:"secured, considered good",142:"unsecured, considered good",143:"3 doubtful",
        144:"total trade receivables",145:r"and\s*doubtful debts doubtful debts",
        146:"net trade receivables",147:r"others officers of the company\)"}),
    (r"Domestic turnover",r"Export turnover",{319:"sale of goods manufactured",320:"sale of goods traded",321:"sale or supply of services"}),
    (r"Export turnover",r"\(II\) Other Income",{322:"sale of goods manufactured",323:"sale of goods traded",324:"sale or supply of services"}),
    (r"\(II\) Other Income",r"\(III\) Total Income",{325:"dividend income",326:"interest income",327:"investments",328:"attributable to such income\)"}),
    (r"\(IV\) Expenses",r"\(V\) Profit before",{
        330:"cost of materials consumed",331:"purchases of stock in trade",332:"-finished goods",
        333:"-work-in-progress",334:"-stock in trade",336:"managerial remuneration",338:"insurance expenses",339:"power and fuel"}),
    (r"\(X\) Tax Expense",r"\(XV\) Profit",{
        350:"deferred tax",351:r"\(IX-X\)",352:"from discontinuing operations",
        353:"tax expense of discontinuing operations",354:r"\(XII-XIII\)"}),
    (r"A Details of earning in foreign exchange",r"Page \d+ of \d+ Particulars",{
        363:"royalty",364:"know- *how",365:"consultation fees"}),
    (r"Import of goods calculated on CIF basis",r"Total Expenditure in foreign exchange",{
        371:"royalty",372:"know-how",373:"consultation fees",374:"interest",375:"other matters"}),
    (r"III Financial parameters - Profit and loss account items",r"IV Details related to principal products",{
        378:"proposed dividend",384:r"government authority\(ies\)",385:"rent paid",
        386:"consumption of stores and spare parts",388:"bad debts of related parties",389:r"section 182"}),
]

SHARE_MOVEMENTS = {
    "public issues":205, "rights issue":209, "bonus issue":213, "private placement/ preferential allotment":217,
    "esops":221, "sweat equity shares allotted":225, "conversion of preference share":229,
    "conversion of debentures":233, "gdrs/adrs":237, "buy-back of shares":250,
    "shares forfeited":254, "reduction of share capital":258,
}
PREF_MOVEMENTS = {"issues of shares":279,"re-issue of forfeited shares":283,
                  "redemption of shares":296,"shares forfeited":300,"reduction of share capital":304}

def filed_rows(pages, structured, year):
    joined = []
    page_offsets = []
    size = 0
    for page in pages:
        t = " ".join(page["text"].split())
        page_offsets.append((size,page["pageNumber"]))
        joined.append(t)
        size += len(t)+1
    cover = joined[0] if joined else ""
    if not re.search(r"Form No\. AOC[- ]4\b.*_SRN_FORM_",cover,re.I):
        return []
    ends={r["value"] for r in structured if r["field"]=="financialYearEnd"}
    if ends!={f"{int(year[:4])+1}-03-31"}:
        return []
    full=" ".join(joined)
    found=defaultdict(list)

    def save(n, value, start, raw, unit=None):
        p=next(p for offset,p in reversed(page_offsets) if offset<=start)
        row=dict(location=f"Page {p}",page=p,raw=raw,unit=unit,origin="filed",period=year,warning=WARNING)
        found[n].append(indexed(row,n,value))

    def region(begin,end):
        start=re.search(begin,full,re.I)
        if not start:return "",0
        tail=full[start.end():]
        stop=re.search(end,tail,re.I)
        return (tail[:stop.start()],start.end()) if stop else ("",0)

    def numeric(n,pattern,body,offset,unit="inr"):
        matches=list(re.finditer(r"(?<![\w-])(?:"+pattern+r")\s+(?P<value>"+NUMBER+r")(?![\w./-])",body,re.I))
        if len(matches)==1:
            m=matches[0]
            save(n,m["value"].replace(",",""),offset+m.start(),m[0],unit)

    for begin,end,fields in TABLES:
        body,start=region(begin,end)
        for n,label in fields.items():
            numeric(n,label,body,start)
    numeric(388,r"bad debts of related parties as per AS-18 \(if applicable\)",full,0)
    body,start=region("Amount of issue for contracts", "IV Share capital raised")
    if body:
        first=148
        body="1 Amount of issue for contracts"+body
        start-=len("1 Amount of issue for contracts")
        # Anchor numbers with their labels to avoid matching numeric table values.
        fields={
            1:"Amount of issue for contracts.*?period",2:"Share application money given",
            3:"Share application money given during the reporting period",4:"Share application money received during the reporting period",
            5:"Share application money received and due for refund",6:"Paid-up capital held by foreign company",
            7:"Paid-up capital held by foreign holding and/ or through its subsidiaries",8:"Number of shares bought back during the reporting period",
            9:"Deposits accepted or renewed during the reporting period",10:"Deposits matured and claimed but not paid during the reporting period",
            11:"Deposits matured and claimed but not paid",12:"Deposits matured, but not claimed",13:"Unclaimed matured debentures",
            14:"Debentures claimed but not paid",15:"Interest on deposits accrued and due but not paid",16:"Unpaid dividend",
            17:"Investment in subsidiary companies",18:"Investment in government companies",19:"Capital reserve",
            20:r"Amount due for transfer to Investor Education and Protection Fund \(IEPF\)",21:"Inter-corporate deposits",
            23:"Capital subsidies or grants received from government authority\(ies\)",24:"Calls unpaid by directors",
            25:"Calls unpaid by others",26:r"Forfeited shares \(amount originally paid-up\)",27:"Forfeited shares reissued",
            28:"Borrowing from foreign institutional agencies",29:"Borrowing from foreign companies",
            30:"Inter-corporate borrowings -secured",31:"Inter-corporate borrowings -unsecured",32:"Commercial Paper",
            33:"Conversion of warrants into equity shares during the reporting period",34:"Conversion of warrants into preference shares during the reporting period",
            35:"Conversion of warrants into debentures during the reporting period",36:r"Warrants issued during the reporting period \(In foreign currency\)",
            37:r"Warrants issued during the reporting period \(In Rupees\)",38:"Default in payment of short-term borrowings and interest thereon",
            39:"Default in payment of long-term borrowings and interest thereon",41:"Net Worth of the company",
            42:"Number of shareho\w+ to whom shares allotted under private placement during the reporting period",
            43:"Secured Loan",46:"Miscellaneous expenditure to the extent not written off or adjusted",47:"Unhedged Foreign Exchange Exposure",
        }
        for no,label in fields.items():
            numeric(first+no-1+sum(no>x for x in (6,7)),str(no)+r"\s+"+label,body,start)
        for no,row in ((6,154),(7,156)):
            label=fields[no]
            m=re.search(label+r"\s+"+NUMBER+r"\s+("+NUMBER+r")",body,re.I)
            if m:save(row,m[1],start+m.start(),m[0],"percent")

    for begin,end,fields,first in [
        (r"\(i\) Equity shares",r"\(ii\) Preference shares",SHARE_MOVEMENTS,197),
        (r"\(ii\) Preference shares",r"Details of Specified Bank Notes",PREF_MOVEMENTS,271),
    ]:
        body,start=region(begin,end)
        totals={"at the beginning of the year":first,"increase during the year":first+4,
                "decrease during the year":246 if first==197 else 292,"at the end of the year":267 if first==197 else 313}
        for label,n in (fields|totals).items():
            pattern=re.escape(label).replace(r"\ ",r"\s+")
            # At least the share count, nominal and paid-up columns must be visible.
            result=list(re.finditer(pattern+r"((?:\s+"+NUMBER+r"){3,4})(?=\s+(?:[A-Za-z(]|$))",body,re.I))
            if len(result)==1:
                m=result[0]
                for k,value in enumerate(m[1].split()):
                    save(n+k,value.replace(",",""),start+m.start(),m[0],"shares" if k==0 else "inr")

    for key,n in {"boardApprovalDate":9,"agmDueDate":33,"agmExtensionGranted":34,"adt1Srn":43,
                  "isSubsidiary":38,"leaseConverted":189,"subsidiaryAssociateOrJointVenture":42,"consolidatedRequired":61,"secretarialAuditApplicable":401,
                  "serviceCategoryCode":391,"serviceCode":393}.items():
        for r in structured:
            if r["field"]==key:
                found[n].append(indexed(dict(r,origin="filed",period=year,warning=WARNING),n,r["value"]))
    for pattern,n in [
        (r"date of Board of directors' meeting in which boards' report referred under section 134 was approved \(DD/MM/YYYY\) (\d\d/\d\d/\d{4})",21),
    ]:
        m=re.search(pattern,full,re.I)
        if m and n and iso(m[1]):save(n,iso(m[1]),m.start(),m[0])
    for pattern,n in [(r"\(Commercial & Industrial.*?registered with RBI (Commercial & Industrial)",59),
                      (r"\*Total number of product/ services category\(ies\) (\d+)",390)]:
        m=re.search(pattern,full,re.I)
        if m:save(n,m[1],m.start(),m[0])
    products,start=region(r"Turnover of highest contributing product or service \(in Rupees\)",
                          r"Note - Please refer")
    service=re.fullmatch(r"\s*(\d{4}) ([A-Z][A-Z /&,.-]+) ("+NUMBER+r") (\d{8}) "
                         r"([A-Z][A-Z /&,.-]+) ("+NUMBER+r")\s*",products)
    if service:
        for n,k in [(392,2),(395,3),(394,5),(396,6)]:
            save(n,service[k],start,service[0],"inr" if n in (395,396) else None)
    for title,stop,first in [
        (r"Date of signing of financial statements",r"Date of Board of directors' meeting in which boards' report",13),
        (r"Date of signing of board's report",r"Date of signing of reports on the financial statements",22),
    ]:
        block,start=region(title,stop)
        signers=list(re.finditer(r"\b(\d{8})\s+([A-Z][A-Z .]+?)\s+(Director|Manager|Secretary|CEO|CFO)\s+(\d\d/\d\d/\d{4})",block))
        for k,m in enumerate(signers[:2]):
            for j,value in enumerate((m[1],m[2].strip(),m[3],iso(m[4]))):
                if value:save(first+4*k+j,value,start+m.start(),m[0])
    address,start=region(r"Complete Postal Address of the Place of maintenance of computer servers",
                         r"Particulars of the service provider")
    parts=re.search(r"Address Line 1 (.+?) Address Line 2 (.+?) Country (.+?) Pin Code/Zip Code (\d+)"
                    r" Area/Locality (.+?) City (.+?) District (.+?) State/UT (.+?) (?:\(c\)|$)",address)
    if parts:
        for n,k in {63:1,64:2,65:3,66:4,68:5,69:6,70:7,71:8}.items():
            save(n,parts[k],start+parts.start(),parts[0])
        save(62,"Yes",start+parts.start(),parts[0])
    declaration,start=region(r"Declaration I am authorised",r"Certificate by Practicing Professional")
    de=re.search(r"resolution number\*\s+dated\* (\d+) (\d\d/\d\d/\d{4})",declaration,re.I)
    if de and iso(de[2]):
        save(404,de[1],start+de.start(),de[0])
        save(405,iso(de[2]),start+de.start(),de[0])
    m=re.search(r"DIN1\s+(\d{8}).*?(?:RP\)/ Liquidator|RP\)/Liquidator)\) (Director)\s+\*",declaration)
    if m:
        save(406,m[2],start+m.start(),m[0])
        save(407,m[1],start+m.start(),m[0])
    return [rs[0] for rs in found.values() if len({r["value"] for r in rs})==1]


def board_rows(pages, year):
    """Read explicit answers on a same-year signed Board extract."""
    if not pages or not re.search(r"_SRN_FORM_.*Extract of Board.s Report", " ".join(pages[0]["text"].split()),re.I):
        return []
    # A signed employee headcount explicitly states the year-end later in the extract.
    end=int(year[:4])+1
    if not any(re.search(rf"employees as on\s+31(?:st)?\s+March\s+{end}\b"," ".join(p["text"].split()),re.I) for p in pages):
        return []
    out=[]
    def save(n,value,p,raw):
        out.append(indexed(dict(location=f"Page {p}",page=p,raw=raw,period=year,unit=None,
                                origin="filed",warning=WARNING),n,value))
    for page in pages:
        p=page["pageNumber"]
        plain=" ".join(page["text"].split())
        for pattern,n in [
            (r"(\d+) \(c\) COMMITTEE MEETINGS",500),
            (r"Transgender\s+(\d+)",554),
            (r"resolution no\*\s+Dated\*\s+(\d+)\b",560),
            (r"to sign this is form and declare that all the requirements.*? (\d\d/\d\d/\d{4})",561),
            (r"to be digitally signed by (Director) \* Designation",562),
            (r"\b(\d{8}) DIN1\b",563),
        ]:
            m=re.search(pattern,plain,re.I)
            if m:
                value=iso(m[1]) if n==561 else m[1]
                if value:save(n,value,p,m[0])
        for n,pattern in [
            (507,r"to the Central Government (NA) 5 Disclosure"),
            (509,r"under section 178\(3\) (Since our company.+?) Explanations / comments"),
            (534,r"resigned during year (There have been no changes.+?) \(f\) Other disclosures"),
        ]:
            m=re.search(pattern,plain,re.I)
            if m:save(n,m[1],p,m[0])
        m=re.search(r"Brief details as to why transaction is not reportable (.+?) 10 Table for enquiring",plain,re.I)
        if m:
            save(516,m[1],p,m[0])
    return out
