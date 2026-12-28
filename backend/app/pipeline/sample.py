"""Generate five wholly synthetic files. No client data or original documents."""
from pathlib import Path
import sys
from reportlab.pdfgen.canvas import Canvas
from openpyxl import Workbook
from docx import Document
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.utils import ImageReader

def generate(folder):
    folder.mkdir(parents=True, exist_ok=True)
    def pdf(name, lines):
        canvas = Canvas(str(folder/name),invariant=1)
        for i, line in enumerate(lines):
            canvas.drawString(45,790-25*i,line)
        return canvas

    pdf("reference.pdf",["Form AOC-4", "CIN: U72900MH2020PTC000099",
        "Company name: Synthetic Example Private Limited", "Director DIN: 00000099",
        "Auditor FRN: SYN1234", "ADT-1 SRN: A12345678", "Service code: 998313"]).save()
    combined=pdf("statements.pdf",["Financial statements", "Financial year: 2025-26",
        "Financial year start: 2025-04-01", "Financial year end: 2026-03-31",
        "Total assets: 12500000", "Statement nature: Adopted",
        "Consolidated statements required: No","Subsidiary associate or joint venture: No",
        "Related party transactions: No","CSR applicability: None"])
    combined.showPage()
    image=Image.new("RGB",(1600,300),"white")
    ImageDraw.Draw(image).text((65,80),"Turnover: 8500000",fill="black",font=ImageFont.load_default(size=90))
    combined.drawImage(ImageReader(image),20,600,550,103)
    combined.save()
    wb=Workbook()
    for i,(title,lines) in enumerate([
        ("BS",[("Total assets",125,105),("Total equity",50,45),("Total liabilities",75,60)]),
        ("P&L",[("Total income",90,80),("Turnover",85,74),("Total expenses",70,60),
                ("Tax expense",5,5),("Profit after tax",15,15)]),
        ("pl sch",[("Audit fees",1,1),("Finance costs",4,3),("Other expenses",65,56)])]):
        ws=wb.create_sheet() if i else wb.active
        ws.title=title
        ws.append(["Units","lakhs"])
        ws.append(["Particulars","2024-25","2025-26"])
        for label,current,previous in lines:
            ws.append([label,previous,current])
    wb.save(folder/"accounts.xlsx")
    for name,title,lines in [
        ("auditor","Independent Auditor's Report",["Auditor opinion: The synthetic statements give a true and fair view.",
          "Auditor name: Example Audit LLP"]),
        ("board","Board report",["Board meeting count: 2","Board meeting dates: 2025-06-01, 2025-11-07",
          "Employee disclosure: No qualifying employees."])]:
        doc=Document()
        doc.add_heading(title,0)
        for line in lines:
            doc.add_paragraph(line)
        doc.save(folder/(name+".docx"))

if __name__=="__main__":
    generate(Path(sys.argv[1]))
