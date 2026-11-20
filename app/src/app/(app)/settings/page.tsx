import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { getAiProvider } from "@/server/ai/registry";
import { getSearchProviders } from "@/server/discovery/registry";
import { getEnv } from "@/env";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScoringConfigForm } from "./scoring-form";
import { AppearanceCard } from "./appearance-card";
import { AiTestForm } from "./ai-test-form";
import { Settings as SettingsIcon } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const env = getEnv();
  const ai = getAiProvider();
  const providers = getSearchProviders();
  const brands = await repo.listBrands();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted/50 shadow-sm">
            <SettingsIcon className="h-5 w-5 text-muted-foreground" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
            <p className="text-sm text-muted-foreground">
              Configuration for <span className="font-medium">{ctx.brand.name}</span>
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="border-b px-5 py-3">
            <CardTitle className="text-sm font-semibold">Environment</CardTitle>
            <CardDescription>Active drivers and credentials</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Data driver</span>
              <Badge variant={env.driver === "supabase" ? "success" : "warning"}>{env.driver}</Badge>
            </div>
            {env.driver === "sqlite" && (
              <p className="text-xs text-muted-foreground">
                Local dev database in use. Set SUPABASE_URL + keys in .env.local to switch to Supabase Postgres/Auth/RLS.
              </p>
            )}
            <div className="flex justify-between">
              <span className="text-muted-foreground">AI provider</span>
              <span>{ai.name}{ai.name !== "none" && !ai.isConfigured() ? " (missing key)" : ""}</span>
            </div>
            {env.AI_PROVIDER === "kie" && (
              <>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">KIE primary model</span>
                  <span>{env.KIE_PRIMARY_MODEL}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">KIE fast model</span>
                  <span>{env.KIE_FAST_MODEL}</span>
                </div>
              </>
            )}
            {ai.setupHint() && <p className="text-xs text-amber-700">{ai.setupHint()}</p>}
            {ai.name !== "none" && ctx.brand.role === "admin" && <AiTestForm />}
            <div className="flex justify-between">
              <span className="text-muted-foreground">Job fetch timeout</span>
              <span>{env.JOB_FETCH_TIMEOUT_MS} ms</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Job max attempts</span>
              <span>{env.JOB_MAX_ATTEMPTS}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b px-5 py-3">
            <CardTitle className="text-sm font-semibold">Discovery providers</CardTitle>
            <CardDescription>Setup status; the CSV provider always works offline</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {providers.map((p) => (
              <div key={p.name}>
                <div className="flex items-center justify-between">
                  <span>{p.label}</span>
                  <Badge variant={p.isConfigured() ? "success" : "warning"}>
                    {p.isConfigured() ? "ready" : "setup required"}
                  </Badge>
                </div>
                {!p.isConfigured() && <p className="text-xs text-amber-700">{p.setupHint()}</p>}
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b px-5 py-3">
            <CardTitle className="text-sm font-semibold">Brand targeting</CardTitle>
            <CardDescription>
              Drives deterministic fit scoring (defaults: 30/25/20/15/10, must sum to 100)
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p><span className="text-muted-foreground">Positioning:</span> {ctx.brand.targetConfig.positioning}</p>
            <p><span className="text-muted-foreground">Geography:</span> {ctx.brand.targetConfig.geography}</p>
            <p>
              <span className="text-muted-foreground">Target countries:</span>{" "}
              {ctx.brand.targetConfig.defaultCountries.join(", ")}
            </p>
            <ScoringConfigForm
              weights={ctx.brand.scoringConfig.weights}
              canEdit={ctx.brand.role === "admin"}
            />
          </CardContent>
        </Card>

        <AppearanceCard />

        <Card>
          <CardHeader className="border-b px-5 py-3">
            <CardTitle className="text-sm font-semibold">Workspaces & your access</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {brands.map((b) => (
              <div key={b.id} className="flex justify-between">
                <span>{b.name} <span className="text-xs text-muted-foreground">({b.domain})</span></span>
                <Badge variant={b.id === ctx.brand.id ? "default" : "secondary"}>
                  {b.id === ctx.brand.id ? "active" : "workspace"}
                </Badge>
              </div>
            ))}
            <p className="border-t pt-2 text-xs text-muted-foreground">
              Signed in as {ctx.user.email} · role in this brand: {ctx.brand.role}. Manage who has
              access under Setup → <Link href="/settings/users" className="text-primary hover:underline">Team & Access</Link>.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
