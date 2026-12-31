"""Additional fixed asset evidence. Reconciliation never overwrites reported totals."""
import re
from decimal import Decimal, ROUND_HALF_UP

CENT = Decimal(".01")


def asset_name(value):
    words = re.findall(r"[a-z0-9]+", str(value).lower())
    return " ".join(
        word[:-1] if len(word)>4 and word.endswith("s") and not word.endswith("ss") else word
        for word in words if word!="and"
    )


def purchase_cost_evidence(wb, cached, names):
    """Match labelled historical purchase costs to every asset class in the closing schedule."""
    matches = {name: [] for name in names}
    for sheet in wb:
        # Hidden workings can explain a discrepancy. They never populate a filing field.
        if sheet.max_row * sheet.max_column > 250000:
            continue
        group = None
        price_column = None
        for row in sheet.iter_rows():
            labels = {asset_name(c.value): c.column for c in row if isinstance(c.value, str)}
            identified = names.intersection(labels)
            if len(identified) == 1:
                group = next(iter(identified))
                price_column = None
            if group and "purchase price" in labels and "particular" in labels:
                price_column = labels["purchase price"]
                continue
            if not price_column or "total" not in labels:
                continue
            cell = cached[sheet.title][row[price_column - 1].coordinate]
            if type(cell.value) in (float, int) and cell.value > 0:
                suffix=" (hidden worksheet)" if sheet.sheet_state!="visible" else ""
                matches[group].append((Decimal(str(cell.value)), f"{sheet.title}!{cell.coordinate}{suffix}"))
            group = price_column = None
    if not matches or any(len(parts) != 1 for parts in matches.values()):
        return None
    return [matches[name][0] for name in sorted(matches)]


def asset_reconciliation(wb, cached, sheet, page, year, row, columns, asset_classes, unit="inr"):
    """Explain a gross/net mismatch before attempting to distinguish its accounting basis."""
    locations = [f"{sheet.title}!{row[i].coordinate}" for i in columns]
    raw = [cached[sheet.title][row[i].coordinate].value for i in columns]
    if any(type(value) not in (int, float) for value in raw):
        return []
    gross, dep, net = map(lambda x: Decimal(str(x)), raw)
    difference = (net - gross + dep).copy_abs()
    if difference <= CENT:
        return []

    def evidence(key, label, value, location, warning):
        return dict(field=key, label=label, value=str(value.quantize(CENT, rounding=ROUND_HALF_UP)),
                    raw=str(value), page=page, location=location, refs=location, formula=None,
                    unit=unit, period=year, origin="statement", warning=warning)

    amounts = f"Gross {gross:,.2f}, accumulated depreciation {dep:,.2f}, net {net:,.2f}"
    results = [evidence("assetReconciliationDifference", "Fixed-asset reconciliation difference", difference,
                        " + ".join(locations), f"{amounts}. Confirm the current-year gross cost and accumulated depreciation.")]
    historical = purchase_cost_evidence(wb, cached, asset_classes) if asset_classes and unit == "inr" else None
    if historical:
        total = sum(cost for cost, _ in historical)
        if abs(total - dep - net) <= CENT:
            results.append(evidence("assetHistoricalGrossReconstruction", "Reconstructed historical purchase cost",
                                    total, " + ".join([ref for _, ref in historical] + locations[1:]),
                                    "Historical purchase costs reconcile with closing net and depreciation. Confirm the reporting basis with the CA before changing the filed gross amount."))
    return results
