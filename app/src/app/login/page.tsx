import { getSessionUser } from "@/server/auth/session";
import { redirect } from "next/navigation";
import { LoginForm } from "./login-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await getSessionUser();
  if (user) redirect("/dashboard");
  const sp = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="inline-flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
              AI
            </span>
            <span className="text-lg font-bold tracking-tight">AI SALES</span>
          </div>
          <p className="mt-1.5 text-xs font-medium uppercase tracking-widest text-muted-foreground">
            Global Commercial Intelligence
          </p>
        </div>
        <Card className="shadow-sm">
          <CardHeader className="space-y-1">
            <CardTitle className="text-base">Welcome back</CardTitle>
            <CardDescription>Sign in to your business workspace to continue.</CardDescription>
          </CardHeader>
          <CardContent>
            {sp.error === "no_brand_access" && (
              <p className="mb-3 rounded-md bg-amber-500/10 p-2 text-sm text-amber-700 dark:text-amber-400">
                Your account has no business workspace. Ask an administrator to grant access.
              </p>
            )}
            <LoginForm />
          </CardContent>
        </Card>
        <p className="mt-6 text-center text-xs text-muted-foreground">
          Discover buyers. Identify opportunities. Find suppliers. Close deals.
        </p>
      </div>
    </main>
  );
}
