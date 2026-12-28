import { describe, expect, it } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { App } from "../src/App.js";

describe("Document Intelligence Frontend Workspace", () => {
  it("defaults to Live Mode and allows switching to explicitly labelled Demo Mode", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(<App />);
    });

    expect(container.textContent).toContain("Select company and financial year");
    expect(container.textContent).toContain("Live API");

    const overviewBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Overview"),
    );
    act(() => {
      overviewBtn!.click();
    });
    expect(container.textContent).toContain("Document Intelligence Dashboard");

    const theme = container.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Light mode"]')!;
    expect(theme.getAttribute("aria-checked")).toBe("true");
    act(() => theme.click());
    expect(container.querySelector(".workspace")?.getAttribute("data-theme")).toBe("dark");
    act(() => theme.click());
    expect(container.querySelector(".workspace")?.getAttribute("data-theme")).toBe("light");

    const demoBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Demo",
    );
    expect(demoBtn).toBeDefined();

    act(() => {
      demoBtn!.click();
    });

    expect(container.textContent).toContain("Demo Mode • Synthetic Data");

    const navButton = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Check details"),
    );
    act(() => {
      navButton!.click();
    });

    expect(container.textContent).toContain("Document Extraction & Verification Workspace");
    expect(container.textContent).toContain("Company Information");
    expect(container.textContent).toContain("Director Information");

    const fieldBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Full Name of Director"),
    );
    expect(fieldBtn).toBeDefined();
    act(() => {
      fieldBtn!.click();
    });
    expect(container.textContent).toContain("Save correction");
    expect(container.textContent).not.toContain("Save & approve");
    expect(container.textContent).not.toContain("Save for future filings (optional)");

    const docsButton = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Upload documents"),
    );
    act(() => {
      docsButton!.click();
    });
    expect(container.textContent).toContain("Add Company");

    const modal=container.querySelector("dialog.remove-dialog") as HTMLDialogElement;
    modal.showModal=()=>{modal.open=true};
    modal.close=()=>{modal.open=false;modal.dispatchEvent(new Event("close"))};
    const remove=container.querySelector<HTMLButtonElement>(".remove-file")!;
    const count=container.querySelectorAll(".remove-file").length;
    act(()=>remove.click());
    expect(modal.open).toBe(true);
    expect(modal.textContent).toContain("Board_Resolution");
    act(()=>modal.querySelector("button")!.click());
    expect(container.querySelectorAll(".remove-file")).toHaveLength(count);
    act(()=>remove.click());
    await act(async()=>{modal.querySelector<HTMLButtonElement>(".danger")!.click()});
    expect(container.querySelectorAll(".remove-file")).toHaveLength(count-1);
    expect(modal.open).toBe(false);
    act(() => {
      root.unmount();
    });
    container.remove();
  });
});
