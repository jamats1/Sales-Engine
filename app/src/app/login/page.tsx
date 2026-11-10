import { getSessionUser } from "@/server/auth/session";
import { redirect } from "next/navigation";
import { LoginForm } from "./login-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await getSessionUser();
  if (user) redirect("/dashboard");
  const sp = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-lg">AI SALES</CardTitle>
          <CardDescription>
            Global Commercial Intelligence — Discover buyers. Identify opportunities. Find suppliers. Close deals.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {sp.error === "no_brand_access" && (
            <p className="mb-3 rounded-md bg-amber-50 p-2 text-sm text-amber-800">
              Your account has no business workspace. Ask an administrator to grant access.
            </p>
          )}
          <LoginForm />
        </CardContent>
      </Card>
    </main>
  );
}
