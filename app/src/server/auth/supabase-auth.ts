import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { getEnv } from "@/env";
import type { SessionUser } from "@/server/db/types";
import type { SignInResult } from "./session";

/** Supabase Auth session bridge (only loaded when DATABASE_DRIVER=supabase). */

async function makeClient() {
  const env = getEnv();
  const store = await cookies();
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (toSet: { name: string; value: string; options?: Record<string, unknown> }[]) => {
        for (const { name, value, options } of toSet) {
          try { store.set(name, value, options); } catch { /* called from RSC; middleware refreshes */ }
        }
      },
    },
  });
}

export async function getSupabaseSessionUser(): Promise<SessionUser | null> {
  const sb = await makeClient();
  const { data, error } = await sb.auth.getUser();
  if (error || !data.user) return null;
  // Verified-email requirement: unverified accounts never get a session,
  // regardless of allowlist membership (checked one level up in session.ts).
  if (!data.user.email_confirmed_at) return null;
  return {
    id: data.user.id,
    email: data.user.email ?? "",
    name: (data.user.user_metadata?.name as string | undefined) ?? null,
  };
}

export async function supabaseSignIn(email: string, password: string): Promise<SignInResult> {
  const sb = await makeClient();
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function supabaseSignOut(): Promise<void> {
  const sb = await makeClient();
  await sb.auth.signOut();
}
