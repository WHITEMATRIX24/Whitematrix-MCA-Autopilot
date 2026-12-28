import { useState, useEffect } from "react";
import { API_BASE } from "../api/client.js";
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
const label = (key: string) => key.replace(/([A-Z])/g, " $1").toLowerCase();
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
        const response = await fetch(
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
      notify(String(e));
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, [company, token]);
  if (!profile) return <p>{message || "Loading company…"}</p>;
  const defaults: Record<string, string> = {
    companyName: profile.name,
    registeredOffice: profile.registeredAddress,
    pan: profile.pan,
    companyType: profile.companyType,
    incorporationDate: profile.incorporationDate?.slice(0, 10),
  };
  return (
    <div className="master space-y-4">
      <section className="ledger p-5">
        <h1 className="text-xl font-semibold">{profile.name}</h1>
        <p className="muted">{profile.cin} · Company profile</p>
        <p className="muted mt-2">Save company, director and auditor details here once. Verified details can be reused in future years. Upload documents first and complete this profile when needed.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {profile.years.map((y) => (
            <button key={y.label} onClick={() => select(y.label)}>
              Open FY {y.label}
            </button>
          ))}
        </div>
        {role !== "reviewer" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void refresh({
                action: "year",
                label: new FormData(e.currentTarget).get("year"),
              });
            }}
          >
            <input
              name="year"
              aria-label="Financial year"
              required
              placeholder="2025-26"
            />
            <button disabled={busy}>Add financial year</button>
          </form>
        )}
        {manager && (
          <details>
            <summary>Company access</summary>
            {profile.access?.map((a) => (
              <p key={a.user.email}>
                {a.user.email}{" "}
                <button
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
                placeholder="Active staff email"
              />
              <button disabled={busy}>Grant access</button>
            </form>
          </details>
        )}
      </section>
      <p role="status">{message}</p>
      {["ca_partner", "ca_associate"].includes(role) && (
        <section className="ledger p-5">
          {(Object.keys(fields) as Kind[]).map((k) => (
            <button
              key={k}
              aria-pressed={k === kind}
              onClick={() => {
                choose(k);
                revise(undefined);
              }}
            >
              {k}
            </button>
          ))}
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
            <div className="grid gap-3 sm:grid-cols-2 my-4">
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
                  <label key={k}>
                    {k === "location" ? "Source reference" : label(k)}
                    {optional ? " (optional)" : ""}
                    <input
                      className="block w-full"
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
            <button disabled={busy}>Submit for CA verification</button>
          </form>
        </section>
      )}
      <h2 className="font-semibold">Verification history</h2>
      {profile.master.map((v) => (
        <section className="ledger p-5" key={v.id}>
          <strong>
            {v.kind} · v{v.version} · {v.status}
          </strong>{" "}
          · {v.effectiveFrom.slice(0, 10)} —{" "}
          {v.effectiveTo?.slice(0, 10) ?? "ongoing"}
          <div className="grid sm:grid-cols-2 my-3">
            {Object.entries(v.data)
              .filter(([k]) => k !== "kind")
              .map(([k, x]) => (
                <p key={k}>
                  {label(k)} · {x}
                </p>
              ))}
          </div>
          <p>
            {v.reason} · {v.location || "Manual entry"} · {v.proposer.fullName}
          </p>
          {v.verifier && (
            <p>
              Reviewed by {v.verifier.fullName} · {v.verifiedAt?.slice(0, 10)}
            </p>
          )}
          {role === "ca_partner" &&
            v.status === "pending" &&
            ["verify", "reject"].map((action) => (
              <button
                disabled={busy}
                key={action}
                onClick={() => refresh({ action, id: v.id })}
              >
                {action}
              </button>
            ))}
          {v.status === "verified" &&
            ["ca_partner", "ca_associate"].includes(role) && (
              <button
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
