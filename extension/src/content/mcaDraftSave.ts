export type DraftSaveResult = {
  state: "saved" | "stopped" | "unavailable";
  checkpoint?: string;
  message?: string;
};

// Self-contained because Chrome injects it into the signed-in AOC-4 tab.
export async function saveMcaDraft({ url, saved, cin, period }: {
  url: string;
  saved: string[];
  cin: string;
  period: [string, string];
}): Promise<DraftSaveResult> {
  const official = location.protocol === "https:" && ["www.mca.gov.in", "mca.gov.in"].includes(location.hostname) &&
    /\/form-aoc4\.html\/?$/i.test(location.pathname);
  const fixture = location.protocol === "http:" && ["localhost", "127.0.0.1"].includes(location.hostname) &&
    location.pathname === "/aoc4-mock.html";
  if ((!official && !fixture) || location.href !== url) {
    return { state: "stopped", message: "The MCA tab changed before the draft could be saved." };
  }

  const prefix = "guideContainer-rootPanel-panel-panel-";
  const datePrefix = prefix + "panel1AOC4-panel_478261092_copy-panel_252196987-";
  const draftIds = fixture ? ["cin", "period-from", "period-to"] : [
    prefix + "panel1AOC4-panel-panel-panel-guidedropdownlist_co___widget",
    datePrefix + "guidetextbox_copy___widget",
    datePrefix + "guidetextbox_copy_673278796___widget",
  ];
  const dates = { normalize(value: string) {
    const match = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(value);
    return match ? match[3] + "-" + match[2] + "-" + match[1] : value;
  } };
  const [currentCin, from, to] = draftIds.map((id) => {
    const node = document.getElementById(id);
    return node instanceof HTMLInputElement ? node.value.trim() : "";
  });
  if (currentCin.toUpperCase() !== cin || !from || !to ||
      dates.normalize(from) !== dates.normalize(period[0]) || dates.normalize(to) !== dates.normalize(period[1])) {
    return { state: "stopped", message: "The draft CIN and financial period could not be verified before Save." };
  }
  const checkpoints = [
    "panel1AOC4-panel_copy_790625936-nextitemnav___widget",
    "panel2AOC4-panel_copy_1258675259-nextitemnav___widget",
    "panel4AOC4-panel_2074267803_cop_2609391-panel_2092040517-nextitemnav___widget",
    "panel5AOC4-panel_1564862517-nextitemnav___widget",
    "panel6AOC4-panel_685745594_copy-panel-nextitemnav___widget",
  ].map((suffix) => prefix + suffix);

  const portal = {
    visible(element: Element) {
      return element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible" &&
        !element.closest('[hidden],[aria-hidden="true"]');
    },
    button(id: string) {
      const node = document.getElementById(id);
      if (!(node instanceof HTMLButtonElement) || node.type !== "button" ||
          node.closest("form")?.id !== "guideContainerForm" || node.textContent?.trim() !== "Save" ||
          node.matches(':disabled,[aria-disabled="true"]') || !portal.visible(node)) return null;
      return node;
    },
    uploadOpen() {
      return Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'))
        .some((node) => !node.matches(':disabled,[aria-disabled="true"]') && portal.visible(node));
    },
  };

  if (portal.uploadOpen()) {
    return { state: "unavailable", message: "MCA is at the attachment stage. Upload documents manually." };
  }
  const available = checkpoints.filter((id) => !saved.includes(id) && portal.button(id));
  if (available.length !== 1) {
    return { state: "unavailable", message: available.length
      ? "More than one MCA draft Save is enabled. Choose the current section in MCA."
      : "No further verified draft Save is available. Uploads, signing and submission are manual." };
  }
  const [id] = available;
  const button = portal.button(id);
  if (!button || location.href !== url) return { state: "stopped", message: "MCA changed the active draft section." };
  const invalid = Array.from(button.form?.querySelectorAll('[aria-invalid="true"]') ?? []).some((node) => portal.visible(node));
  if (invalid) return { state: "stopped", message: "MCA flagged an invalid field. Draft Save was paused." };

  button.click();
  for (let attempt = 0; attempt < 60; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    if (location.href !== url) {
      return { state: "stopped", message: "MCA navigated after draft Save. Check the active section before continuing." };
    }
    if (portal.uploadOpen()) return { state: "saved", checkpoint: id, message: "Draft saved. MCA opened attachments; upload the documents manually." };
    if (checkpoints.some((next) => next !== id && !saved.includes(next) && portal.button(next))) {
      return { state: "saved", checkpoint: id };
    }
  }
  return { state: "stopped", message: "MCA received the draft Save click but did not open a new section. Check the portal for a validation message." };
}
