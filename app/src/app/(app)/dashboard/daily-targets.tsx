"use client";

import { useEffect, useState } from "react";

/**
 * Daily activity vs personal targets. Targets are per-user preferences
 * stored in this browser only (no backend change); actuals are real,
 * current workspace totals from the engine.
 */

const STORAGE_KEY = "ai-sales-daily-targets";
const DEFAULTS = { prospects: 100, reviewed: 50, jobs: 10 };

type Targets = typeof DEFAULTS;

const ROWS: { key: keyof Targets; label: string; description: string }[] = [
  { key: "prospects", label: "New prospects", description: "Companies awaiting triage in this workspace" },
  { key: "reviewed", label: "Reviewed", description: "Approved + rejected by your team" },
  { key: "jobs", label: "Discovery jobs run", description: "Completed discovery jobs (succeeded)" },
];

function load(): Targets {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return DEFAULTS;
}

export function DailyTargets({ actuals }: { actuals: Record<keyof Targets, number> }) {
  const [targets, setTargets] = useState<Targets>(DEFAULTS);

  useEffect(() => setTargets(load()), []);

  const set = (key: keyof Targets, value: number) => {
    const next = { ...targets, [key]: Number.isFinite(value) && value >= 0 ? value : 0 };
    setTargets(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th>Activity</th>
              <th className="w-28">Your target</th>
              <th className="w-24">Current</th>
              <th className="w-40">Progress</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map(({ key, label, description }) => {
              const target = targets[key];
              const actual = actuals[key];
              const pct = target > 0 ? Math.min(100, Math.round((actual / target) * 100)) : 0;
              return (
                <tr key={key}>
                  <td>
                    <div className="font-medium">{label}</div>
                    <div className="text-xs text-muted-foreground">{description}</div>
                  </td>
                  <td>
                    <input
                      type="number"
                      min={0}
                      value={target}
                      onChange={(e) => set(key, Number(e.target.value))}
                      className="h-8 w-24 rounded-md border border-input bg-background px-2 text-sm"
                      aria-label={`${label} target`}
                    />
                  </td>
                  <td className="text-base font-semibold">{actual}</td>
                  <td>
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <div
                          className={pct >= 100 ? "h-full rounded-full bg-emerald-500" : "h-full rounded-full bg-primary"}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-9 text-right text-xs text-muted-foreground">
                        {target > 0 ? `${pct}%` : "—"}
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Targets are personal preferences stored in this browser. Metrics are live workspace totals.
      </p>
    </div>
  );
}
