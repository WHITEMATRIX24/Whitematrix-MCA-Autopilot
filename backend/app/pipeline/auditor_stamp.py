"""Identify explicitly labelled membership numbers in auditor stamp evidence."""
import re

MEMBERSHIP = re.compile(r"\bmembership\s*(?:number|no\.?)\s*[:.]?\s*(\d{5,8})(?![\dA-Z])", re.I)
UDIN = re.compile(r"\bUDIN\s*[:.-]?\s*\d{2}(\d{6})[A-Z0-9]{10}\b", re.I)


def stamp_evidence(pages):
    rows = []
    for page in pages:
        if page.get("method") != "tesseract_ocr":
            continue
        text = page["text"]
        # An identifier in a UDIN helps corroborate the stamp. It does not
        # create a membership candidate on its own.
        udin_members = set(UDIN.findall(text))
        readings = {}
        for stamp in page.get("auditorStampText", []):
            if not isinstance(stamp, str):
                continue
            for match in MEMBERSHIP.finditer(stamp):
                readings[match[1]] = match[0]
        if udin_members:
            readings = {value: raw for value, raw in readings.items() if value.zfill(6) in udin_members}
        if len(readings) != 1:
            continue
        value, raw = next(iter(readings.items()))
        ref = f'Page {page["pageNumber"]}, auditor stamp'
        rows.append(dict(field="membershipNumber", label="Auditor stamp membership number",
                         value=value, raw=raw, location=ref, refs=ref, page=page["pageNumber"],
                         origin="scan", inventoryId=47, unit=None, period=None, formula=None,
                         warning="Auditor stamp OCR; compare with the signed stamp and appointment record."))
    return rows
