"""Read flattened AOC-4 forms. Labels, not page numbers, identify each section."""
import re
from datetime import datetime
from decimal import Decimal


def clean(text):
    return " ".join(text.split())


def iso(text):
    try:
        return datetime.strptime(text, "%d/%m/%Y").date().isoformat()
    except ValueError:
        return None


def money(text):
    text = text.replace("−", "-")
    if not re.fullmatch(r"-?(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,2})?", text):
        return None
    return Decimal(text.replace(",", ""))


def join(items):
    return clean(" ".join(b["text"] for b in sorted(items, key=lambda b: (round(b["y"]), b["x"]))))


def answer(boxes, label, multiline=False):
    """Find separated text to the right, wrapping only within this answer column."""
    right = label["x"] + label["width"]
    nearby = [b for b in boxes if b["x"] > right + 4 and -5 <= b["y"] - label["y"] <= 12]
    if not nearby:
        return []
    first = min(nearby, key=lambda b: b["x"])
    # ADT reference shares its row with a separate count box.
    if not multiline:
        return [first]
    result = []
    bottom = first["y"]
    for b in sorted(boxes, key=lambda b: (b["y"], b["x"])):
        if b["y"] < first["y"]-1 or b["x"] < first["x"]-3:
            continue
        if b["y"] > bottom+15:
            break
        result.append(b)
        bottom = b["y"]
    return result


def selected(boxes, label):
    options = [b for b in boxes if "mark" in b and -3 <= b["y"]-label["y"] <= 34]
    if not options:
        return None
    top = min(b["y"] for b in options)
    group = [b for b in options if b["y"]-top < 5]
    if not {"yes","no"}.issubset({b["text"].lower() for b in group}):
        return None
    marked = [b for b in group if b["mark"] > .30]
    if len(marked)==1 and all(b is marked[0] or b["mark"] < .10 for b in group):
        return marked[0]
    return None


CHOICES = {
    "adopted in adjourned agm": "adoptedAtAdjournedAgm",
    "annual general meeting (agm) held": "agmHeld",
    "extension for agm granted": "agmExtensionGranted",
    "company is a subsidiary company": "isSubsidiary",
    "operating lease has been converted": "leaseConverted",
    "company has a subsidiary company": "subsidiaryAssociateOrJointVenture",
    "consolidated financial statements required": "consolidatedRequired",
    "transactions entered with related party": "relatedPartyTransactions",
    "secretarial audit is applicable": "secretarialAuditApplicable",
    "cag of india) has commented": "cagComments",
    "cag of india) has conducted": "cagTestAudit",
}
LABELS = {
    "name of the company$": "companyName",
    "address of the registered office of the company": "registeredOffice",
    "e-?mail id of the company": "companyEmail",
    "corporate identity number": "cin",
    "authorised capital of the company": "authorisedCapital",
    r"^\*?from \(dd/mm/yyyy\)": "financialYearStart",
    r"^\*?to \(dd/mm/yyyy\)": "financialYearEnd",
    "meeting in which financial statements are approved": "boardApprovalDate",
    "nature of financial statements$": "statementNature",
    "if yes, date of agm": "agmDate",
    r"due date of agm \(": "agmDueDate",
    "due date of agm after grant": "extendedAgmDueDate",
    "srn of gnl-1": "agmExtensionSrn",
    "srn of form adt-1": "adt1Srn",
    "number of auditors": "auditorCount",
    "name of the auditor or auditor": "auditorName",
    "membership number of auditor or auditor": "auditorFrn",
    "membership number$": "membershipNumber",
    "csr applicability pursuant": "csrApplicability",
    "net worth of the company": "netWorth",
    "gross value of the transaction with the related parties": "relatedPartyGross",
    "date of signing of reports on the financial statements": "auditorReportDate",
    "name of the member$": "signingMember",
    "eform service request number": "filingSrn",
    "eform filing date": "filingDate",
}
WRAPPED = {"companyName","registeredOffice","auditorName","signingMember"}
CHOICE_VALUES = {
    "statementNature": {"adopted":"Adopted","provisional":"Provisional unadopted","revised":"Revised"},
    "csrApplicability":{"not applicable":"None","section 135":"Section 135","report for unspent":"Unspent CSR amount"},
}


def extract_form(pages):
    rows = []
    def emit(key, value, source, label, *, raw=None, formula=None, prior=None, unit=None):
        if value is None or value=="" or not source:
            return
        page = source[0]["page"]
        if key=="directorDin" and any(r["field"]==key and r["value"]==value and r["page"]==page and
                                      r["location"]==f'Page {page}, y {source[0]["y"]:.0f}' for r in rows):
            return
        refs = "; ".join(f'p{b["page"]} ({b["x"]:.0f},{b["y"]:.0f}) {b["text"]}' for b in source)
        if prior:
            refs += f'; previous p{prior["page"]} ({prior["x"]:.0f},{prior["y"]:.0f}) {prior["text"]}'
        rows.append(dict(field=key, value=str(value), page=page, raw=raw or join(source),
                         label=label, location=f'Page {page}, y {source[0]["y"]:.0f}',
                         refs=refs, formula=formula, unit=unit, period=None,
                         previous=prior["text"] if prior else None))

    section = None
    columns = None
    parts = {}
    sales = {}
    for page in pages:
        boxes = sorted([dict(b, page=page["pageNumber"]) for b in page.get("layout",[])],
                       key=lambda b: (b["y"],b["x"]))
        text = clean(page["text"]).lower()
        for b in boxes:
            t = clean(b["text"]).lower()
            for phrase, key in CHOICES.items():
                if phrase in t:
                    choice = selected(boxes, b)
                    if choice and choice["text"].lower() in ("yes","no"):
                        emit(key,choice["text"].title(),[choice],b["text"])
            for pattern,key in LABELS.items():
                if not re.search(pattern,t):
                    continue
                cells = answer(boxes,b,key in WRAPPED)
                if not cells:
                    continue
                value = join(cells)
                if key=="companyEmail" and "*" in value:
                    key="maskedCompanyEmail"
                if key=="auditorFrn" and not re.fullmatch(r"[A-Z0-9-]*[A-Z][A-Z0-9-]*",value):
                    key="auditorIdentifier"
                if key.endswith("Date") or key in ("financialYearStart","financialYearEnd"):
                    value=iso(value)
                elif key in CHOICE_VALUES:
                    value=next((v for p,v in CHOICE_VALUES[key].items() if value.lower().startswith(p)),None)
                elif key in ("netWorth","authorisedCapital","relatedPartyGross"):
                    value=money(value)
                emit(key,value,cells,b["text"])
            if "din" in t and "pan" in t and len(t)<28:
                # Preserve repeated identities and roles instead of choosing a director by row order.
                for cell in boxes:
                    if cell["y"]<=b["y"] or abs(cell["x"]-b["x"])>60 or not re.fullmatch(r"\d{8}",cell["text"]):
                        continue
                    line=[c for c in boxes if abs(c["y"]-cell["y"])<10 and c["x"]>cell["x"]]
                    if any("director" in c["text"].lower() for c in line) and any(iso(c["text"]) for c in line):
                        emit("directorDin",cell["text"],[cell,*line],"Signing director",raw=cell["text"])
            if "category code" in t and "npcs" in text:
                for cell in boxes:
                    if cell["y"]<=b["y"] or not re.fullmatch(r"\d{4}",cell["text"]):
                        continue
                    codes=[c for c in boxes if abs(c["y"]-cell["y"])<6 and c["x"]>cell["x"] and re.fullmatch(r"\d{8}",c["text"])]
                    if len(codes)==1:
                        emit("serviceCategoryCode",cell["text"],[cell],"Category code")
                        emit("serviceCode",codes[0]["text"],codes,"Highest turnover service code")

            if "current reporting" in t:
                previous=next((c for c in boxes if "previous reporting" in c["text"].lower() and abs(c["y"]-b["y"])<10),None)
                columns=(b["x"],previous["x"]) if previous else None
                section=None
            if "equity and liabilities" in t:
                section="equity"
            elif t=="assets":
                section="assets"
            elif t in ("domestic turnover","export turnover"):
                section=t
            elif t=="other income":
                section="income"
            elif t=="expenses":
                section="expenses"
            elif "tax expense"==t:
                section="tax"
            elif "break-up of figures" in t or "earnings per equity" in t:
                section=None
            if not columns or not section or b["x"]>=min(columns):
                continue
            width=abs(columns[1]-columns[0])
            if width<40:
                continue
            # The first inventory row starts beside a two-line caption.
            tolerance = 12 if section=="expenses" and t.startswith("-finished goods") else 8
            def column(x):
                matches=[c for c in boxes if abs(c["y"]-b["y"])<=tolerance and
                         x-6 < c["x"]+c["width"]/2 < x+width-6 and money(c["text"]) is not None]
                return matches[0] if len(matches)==1 else None
            cell,prior=map(column,columns)
            if not cell:
                continue
            value=money(cell["text"])
            label=re.sub(r"^\([a-ziv]+\)\s*","",t)
            key=None
            if section=="equity":
                key={"share capital":"shareCapital","reserves and surplus":"reserves",
                     "money received against share":"warrants","total":"equityAndLiabilities"}.get(label)
            elif section=="assets" and label=="total":
                key="totalAssets"
            elif section in ("domestic turnover","export turnover") and label in (
                    "sale of goods manufactured","sale of goods traded","sale or supply of services"):
                sales.setdefault((section,label),[]).append(cell)
            elif section=="income" and label.startswith("total income"):
                key="totalIncome"
            elif section=="expenses":
                if label=="depreciation and" and any(
                        0 < c["y"]-b["y"] < 16 and abs(c["x"]-b["x"])<6 and
                        re.fullmatch(r"amorti[zs]ation expenses?",c["text"],re.I) for c in boxes):
                    label="depreciation and amortization expenses"
                key={"-finished goods":"finishedGoodsChange","-work-in-progress":"workInProgressChange",
                     "-stock in trade":"stockChange","depreciation and amortization":"depreciationExpense",
                     "depreciation and amortisation":"depreciationExpense",
                     "depreciation and amortization expenses":"depreciationExpense",
                     "cost of materials consumed":"materialsConsumed",
                     "purchases of stock in trade":"stockPurchases",
                     "managerial remuneration":"managerialRemuneration",
                     "insurance expenses":"insuranceExpense","power and fuel":"powerFuel",
                     "employee benefit expenses":"employeeBenefits","payment to auditors":"auditorPayments",
                     "finance cost":"financeCosts","finance costs":"financeCosts","other expenses":"otherExpenses",
                     "total expenses":"totalExpenses"}.get(label)
            elif section=="tax":
                if re.match(r"profit\s*/\s*\(loss\)\s*\(xi\s*\+\s*xiv\)",label):
                    key="profitAfterTax"
                else:
                    key={"current tax":"currentTax","deferred tax":"deferredTax"}.get(label)
            if key:
                parts.setdefault(key,[]).append(cell)
                emit(key,value,[cell],b["text"],prior=prior,unit="inr")

    def unique(keys):
        return all(len(parts.get(k,[]))==1 for k in keys)

    def derive(key, cells, formula, signs):
        total=sum(money(c["text"])*sign for c,sign in zip(cells,signs))
        emit(key,total,cells,formula,formula=formula,raw=str(total),unit="inr")

    inventory=["finishedGoodsChange","workInProgressChange","stockChange"]
    if unique(inventory):
        derive("inventoryChange",[parts[k][0] for k in inventory],
               "Finished goods + work in progress + stock in trade",[1,1,1])
    equity=["shareCapital","reserves","warrants"]
    if unique(equity):
        cells=[parts[k][0] for k in equity]
        derive("totalEquity",cells,"Capital + reserves + warrants",[1,1,1])
        if unique(["equityAndLiabilities"]):
            derive("totalLiabilities",[parts["equityAndLiabilities"][0],*cells],
                   "Combined total less shareholders’ funds",[1,-1,-1,-1])
    if unique(["currentTax","deferredTax"]):
        derive("taxExpense",[parts[k][0] for k in ["currentTax","deferredTax"]],"Current + deferred tax",[1,1])
    if len(sales)==6 and all(len(group)==1 for group in sales.values()):
        derive("turnover",[g[0] for g in sales.values()],"Domestic and export sales of goods and services",[1]*6)
    dates=[next((r for r in rows if r["field"]==k),None) for k in ["financialYearStart","financialYearEnd"]]
    start,end=dates
    if sum(r["field"] in ("financialYearStart","financialYearEnd") for r in rows)==2 and start and end and int(end["value"][:4])==int(start["value"][:4])+1:
        rows.append(dict(start,field="financialYear",value=start["value"][:4]+"-"+end["value"][2:4],
                         label="Financial year",formula="Reporting period dates",refs=start["refs"]+"; "+end["refs"],
                         raw=start["raw"]+" to "+end["raw"]))
    return rows
