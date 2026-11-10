import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { getAiProvider } from "@/server/ai/registry";
import { getSearchProviders } from "@/server/discovery/registry";
import { getEnv } from "@/env";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScoringConfigForm } from "./scoring-form";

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
      <div>
        <h1 className="text-xl font-semibold">Settings — {ctx.brand.name}</h1>
        <p className="text-sm text-muted-foreground">Configuration is read-only in Sprint 0/1 except where noted.</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Environment</CardTitle>
            <CardDescription>Active drivers and credentials (values never displayed)</CardDescription>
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
            {ai.setupHint() && <p className="text-xs text-amber-700">{ai.setupHint()}</p>}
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
          <CardHeader>
            <CardTitle>Discovery providers</CardTitle>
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
          <CardHeader>
            <CardTitle>Brand targeting — {ctx.brand.name}</CardTitle>
            <CardDescription>
              Drives deterministic fit scoring (PRD §7.2 defaults: 30/25/20/15/10, must sum to 100)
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

        <Card>
          <CardHeader>
            <CardTitle>Appearance</CardTitle>
            <CardDescription>Applies across every page, table and dialog on this device</CardDescription>
          </CardHeader>
          <CardContent>
            <ThemeSwitcher />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Workspaces & your access</CardTitle>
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
              Signed in as {ctx.user.email} · role in this brand: {ctx.brand.role}.
              User management UI ships in a later sprint; memberships are managed in the database for now.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
