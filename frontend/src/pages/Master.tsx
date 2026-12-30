import { useState, useEffect } from "react";
import { API_BASE, request } from "../api/client.js";
import { StatusBadge } from "../components/ui/StatusBadge.js";
const fields = {
  company: [
    "companyName",
    "registeredOffice",
    "companyEmail",
    "pan",
    "companyType",
    "incorporationDate",
  ],
  director: ["directorName", "din", "designation"],
  auditor: [
    "auditorName",
    "auditorFrn",
    "membershipNumber",
    "signatory",
    "adt1Srn",
  ],
};
type Kind = keyof typeof fields;
interface Version {
  id: string;
  kind: Kind;
  recordKey: string;
  data: Record<string, string>;
  version: number;
  status: string;
  reason: string;
  location?: string;
  effectiveFrom: string;
  effectiveTo?: string;
  proposer: { fullName: string };
  verifier?: { fullName: string };
  verifiedAt?: string;
}
type Profile = {
  name: string;
  cin: string;
  registeredAddress: string;
  pan: string;
  companyType: string;
  incorporationDate: string;
  master: Version[];
  years: { label: string }[];
  access?: { user: { email: string } }[];
};
const NAMES: Record<string, string> = {
  pan: "PAN", din: "DIN", auditorFrn: "Auditor FRN", adt1Srn: "ADT-1 SRN", location: "Source reference",
};
const label = (key: string) => {
  const words = key.replace(/([A-Z])/g, " $1").toLowerCase();
  return NAMES[key] ?? words[0].toUpperCase() + words.slice(1);
};
export function Master({
  company,
  token,
  role,
  select,
}: {
  company: string;
  token: string;
  role: string;
  select: (year: string) => void;
}) {
  const [profile, set] = useState<Profile>(),
    [message, notify] = useState(""),
    [busy, lock] = useState(false);
  const [kind, choose] = useState<Kind>("company"),
    [edit, revise] = useState<Version>();
  const manager = ["ca_partner", "admin"].includes(role);
  async function refresh(body?: object) {
    lock(true);
    notify("");
    try {
      const call = async (data?: object) => {
        const response = await request(
          API_BASE + "/companies/" + company + "/master",
          {
            method: data ? "POST" : "GET",
            headers: {
              Authorization: "Bearer " + token,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(data),
          },
        );
        const json = await response.json().catch(() => ({}));
        if (!response.ok)
          throw Error(json.error || "Unable to access this company.");
        return json;
      };
      if (body) await call(body);
      set(await call());
      revise(undefined);
      if (body) notify("Saved. Review the updated history below.");
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, [company, token]);
  if (!profile) return <p role="status" className="ledger muted p-8 text-center">{message || "Loading company…"}</p>;
  const defaults: Record<string, string> = {
    companyName: profile.name,
    registeredOffice: profile.registeredAddress,
    pan: profile.pan,
    companyType: profile.companyType,
    incorporationDate: profile.incorporationDate?.slice(0, 10),
  };
  return (
    <div className="desk space-y-4">
      <div className="heading"><div>
        <h1>{profile.name}</h1>
        <p className="muted">CIN {profile.cin}. Save company, director and auditor details once and reuse them in later years.</p>
      </div></div>
      <section className="ledger space-y-4 p-6">
        <h2>Financial years</h2>
        <div className="flex flex-wrap items-center gap-2">
          {profile.years.map((y) => (
            <button key={y.label} className="quiet small" onClick={() => select(y.label)}>
              Open FY {y.label}
            </button>
          ))}
        </div>
        {role !== "reviewer" && (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void refresh({
                action: "year",
                label: new FormData(e.currentTarget).get("year"),
              });
            }}
          >
            <input
              className="w-32"
              name="year"
              aria-label="Financial year"
              required
              placeholder="2025-26"
            />
            <button className="quiet" disabled={busy}>Add financial year</button>
          </form>
        )}
        {manager && (
          <details>
            <summary>Company access</summary>
            {profile.access?.map((a) => (
              <p key={a.user.email} className="flex flex-wrap items-center gap-3 py-2">
                {a.user.email}
                <button
                  className="quiet small"
                  disabled={busy}
                  onClick={() =>
                    refresh({ action: "revoke", email: a.user.email })
                  }
                >
                  Revoke
                </button>
              </p>
            ))}
            <form
              className="flex flex-wrap items-center gap-2 pt-2"
              onSubmit={(e) => {
                e.preventDefault();
                void refresh({
                  action: "grant",
                  email: new FormData(e.currentTarget).get("email"),
                });
              }}
            >
              <input
                required
                name="email"
                type="email"
                aria-label="Staff email"
                placeholder="Staff email"
              />
              <button className="quiet" disabled={busy}>Grant access</button>
            </form>
          </details>
        )}
      </section>
      {message && <p role="status" className="note">{message}</p>}
      {["ca_partner", "ca_associate"].includes(role) && (
        <section className="ledger p-6">
          <div className="segmented" role="group" aria-label="Profile section">{(Object.keys(fields) as Kind[]).map((k) => (
            <button
              key={k}
              aria-pressed={k === kind}
              onClick={() => {
                choose(k);
                revise(undefined);
              }}
            >
              {label(k)}
            </button>
          ))}</div>
          <form
            key={kind + (edit?.id ?? "") + profile.master.length}
            onSubmit={(e) => {
              e.preventDefault();
              const raw = new FormData(e.currentTarget);
              const data = Object.fromEntries(
                fields[kind]
                  .filter((k) => raw.get(k))
                  .map((k) => [k, raw.get(k)]),
              );
              const key =
                kind === "company"
                  ? "company"
                  : kind +
                    ":" +
                    (data.din || data.auditorFrn) +
                    ":" +
                    raw.get("effectiveFrom");
              void refresh({
                action: "propose",
                data: { ...data, kind },
                effectiveFrom: raw.get("effectiveFrom"),
                effectiveTo: raw.get("effectiveTo") || undefined,
                base:
                  profile.master.find((v) => v.recordKey === key)?.version ?? 0,
                reason: raw.get("reason"),
                location: raw.get("location") || undefined,
              });
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2 my-5">
              {[
                ...fields[kind],
                "effectiveFrom",
                "effectiveTo",
                "location",
                "reason",
              ].map((k) => {
                const optional = [
                  "pan",
                  "incorporationDate",
                  "location",
                  "effectiveTo",
                ].includes(k);
                return (
                  <label key={k} className="field">
                    <span>{label(k)}{optional ? " (optional)" : ""}</span>
                    <input
                      name={k}
                      required={!optional}
                      type={
                        k.startsWith("effective") || k === "incorporationDate"
                          ? "date"
                          : k === "companyEmail"
                            ? "email"
                            : "text"
                      }
                      defaultValue={
                        k === "effectiveFrom"
                          ? edit?.effectiveFrom.slice(0, 10)
                          : k === "effectiveTo"
                            ? edit?.effectiveTo?.slice(0, 10)
                            : (edit?.data[k] ?? defaults[k] ?? "")
                      }
                    />
                  </label>
                );
              })}
            </div>
            <button className="action" disabled={busy}>Submit for CA verification</button>
          </form>
        </section>
      )}
      <h2 className="list-title">Verification history <span>{profile.master.length}</span></h2>
      {!profile.master.length && <p className="ledger muted p-8 text-center">Details you submit for verification will appear here.</p>}
      {profile.master.map((v) => (
        <section className="ledger p-6" key={v.id}>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{label(v.kind)}, version {v.version}</h3>
            <StatusBadge status={v.status} />
            <span className="muted ml-auto">{v.effectiveFrom.slice(0, 10)} to {v.effectiveTo?.slice(0, 10) ?? "now"}</span>
          </div>
          <dl className="snapshot mb-3">
            {Object.entries(v.data)
              .filter(([k]) => k !== "kind")
              .map(([k, x]) => (
                <div key={k}><dt>{label(k)}</dt><dd>{x}</dd></div>
              ))}
          </dl>
          <p className="muted">
            {v.reason}. {v.location || "Entered by hand"}, submitted by {v.proposer.fullName}
          </p>
          {v.verifier && (
            <p className="muted">
              Reviewed by {v.verifier.fullName} on {v.verifiedAt?.slice(0, 10)}
            </p>
          )}
          {role === "ca_partner" &&
            v.status === "pending" &&
            ["verify", "reject"].map((action) => (
              <button
                className="quiet small mt-3 mr-2"
                disabled={busy}
                key={action}
                onClick={() => refresh({ action, id: v.id })}
              >
                {label(action)}
              </button>
            ))}
          {v.status === "verified" &&
            ["ca_partner", "ca_associate"].includes(role) && (
              <button
                className="quiet small mt-3"
                onClick={() => {
                  choose(v.kind);
                  revise(v);
                  document.querySelector(".work-area")?.scrollTo(0, 0);
                }}
              >
                Revise
              </button>
            )}
        </section>
      ))}
    </div>
  );
}
