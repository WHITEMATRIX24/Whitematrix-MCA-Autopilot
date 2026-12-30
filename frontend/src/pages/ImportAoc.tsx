import { useState } from "react";
import { CIN_REGEX, isFinancialYear } from "@mca-autopilot/schemas";
import { API_BASE } from "../api/client.js";
import type { CompanyRecord } from "../types/workspace.js";
import { FileUp } from "lucide-react";
export type Identity = {
  name: string;
  cin: string;
  year: string;
  registeredAddress: string;
  companyType: string;
};
export function ImportAoc({
  token,
  companies,
  save,
}: {
  token: string;
  companies: CompanyRecord[];
  save: (file: File, data: Identity) => Promise<void>;
}) {
  const [detected, remember] = useState<Identity>();
  const [draft, set] = useState<Identity>();
  const [file, choose] = useState<File>();
  const [busy, stage] = useState("");
  const [error, fail] = useState("");
  const match = companies.find((c) => c.cin === draft?.cin);
  async function read(f: File) {
    fail("");
    set(undefined);
    choose(f);
    stage("Scanning and reading the form…");
    try {
      if (f.size > 25 * 1024 * 1024) throw Error("Choose a PDF under 25 MB.");
      const form = new FormData();
      form.append("file", f);
      const res = await fetch(API_BASE + "/aoc4/identify", {
        method: "POST",
        body: form,
        headers: { Authorization: "Bearer " + token },
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      remember(data);
      set({
        ...data,
        companyType: /private limited$/i.test(data.name)
          ? "Private Limited"
          : "",
      });
    } catch (e) {
      fail(e instanceof Error ? e.message : "Could not read this form.");
    } finally {
      stage("");
    }
  }
  return (
    <section className="ledger p-6 mb-4">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h2>Start from an AOC-4</h2>
          <p className="muted">
            Check the company and year before saving the PDF.
          </p>
        </div>
        <label className="action relative">
          <FileUp size={17} />
          Upload AOC-4 PDF
          <input
            className="sr-only"
            type="file"
            disabled={!!busy}
            accept=".pdf"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void read(f);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {busy && (
        <p role="status" className="note mt-4">
          {busy}
        </p>
      )}
      {error && (
        <p role="alert" className="note mt-4" data-tone="bad">
          {error}
        </p>
      )}
      {draft && file && (
        <form
          className="mt-5 border-t border-(--edge) pt-5"
          onSubmit={async (e) => {
            e.preventDefault();
            fail("");
            if (
              (detected?.cin && draft.cin !== detected.cin) ||
              (detected?.year && draft.year !== detected.year)
            ) {
              fail(
                "The CIN or year differs from the PDF. Check the original before saving.",
              );
              return;
            }
            if (!CIN_REGEX.test(draft.cin) || !isFinancialYear(draft.year)) {
              fail("Check the 21-character CIN and financial year (YYYY-YY).");
              return;
            }
            stage("Saving and extracting fields…");
            try {
              await save(file, draft);
              set(undefined);
            } catch (err) {
              fail(err instanceof Error ? err.message : "Upload failed.");
            } finally {
              stage("");
            }
          }}
        >
          <p>
            {file.name}: {match ? "save under " + match.name : "new company"}
          </p>
          <fieldset
            disabled={!!busy}
            className="grid gap-4 my-4 sm:grid-cols-2"
          >
            {(
              [
                ["cin", "CIN"],
                ["year", "Financial year"],
                ["name", "Company name"],
                ["companyType", "Company type"],
                ["registeredAddress", "Registered office"],
              ] as const
            ).map(([key, label]) =>
              match && !["cin", "year"].includes(key) ? null : (
                <label key={key} className="field">
                  {label}
                  <input
                    value={draft[key]}
                    required={key !== "registeredAddress"}
                    onChange={(e) =>
                      set({
                        ...draft,
                        [key]:
                          key === "cin"
                            ? e.target.value.toUpperCase()
                            : e.target.value,
                      })
                    }
                  />
                </label>
              ),
            )}
          </fieldset>
          <button className="action mr-2" disabled={!!busy} type="submit">
            {match ? "Save and review" : "Add company and review PDF"}
          </button>
          <button
            className="quiet"
            disabled={!!busy}
            type="button"
            onClick={() => set(undefined)}
          >
            Cancel
          </button>
        </form>
      )}
    </section>
  );
}
