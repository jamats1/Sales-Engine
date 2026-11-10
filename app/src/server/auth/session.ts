import { cookies } from "next/headers";
import { createHmac, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { getEnv } from "@/env";
import { getRepository } from "@/server/db";
import { isAuthorizedEmail } from "@/server/auth/allowlist";
import type { SessionUser } from "@/server/db/types";

/**
 * Session handling.
 * - sqlite driver: signed httpOnly cookie (HMAC-SHA256), bcrypt password check.
 * - supabase driver: delegates to Supabase Auth via @supabase/ssr.
 * Both yield the same SessionUser shape to the app.
 */

const SESSION_COOKIE = "se_session";
const BRAND_COOKIE = "se_brand";
const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12h

interface DevToken {
  uid: string;
  email: string;
  name: string | null;
  exp: number;
}

function sign(payload: string): string {
  return createHmac("sha256", getEnv().SESSION_SECRET).update(payload).digest("base64url");
}

function encodeToken(t: DevToken): string {
  const body = Buffer.from(JSON.stringify(t), "utf8").toString("base64url");
  return `${body}.${sign(body)}`;
}

function decodeToken(raw: string): DevToken | null {
  const [body, sig] = raw.split(".");
  if (!body || !sig) return null;
  const expected = sign(body);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const t = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as DevToken;
    if (!t.uid || !t.exp || t.exp < Math.floor(Date.now() / 1000)) return null;
    return t;
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const env = getEnv();
  if (env.driver === "supabase") {
    const { getSupabaseSessionUser } = await import("./supabase-auth");
    const user = await getSupabaseSessionUser();
    // Re-checked on every request: sessions of emails that leave the
    // allowlist stop working immediately (both auth drivers).
    if (user && !isAuthorizedEmail(user.email)) return null;
    return user;
  }
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  const t = decodeToken(raw);
  if (!t) return null;
  if (!isAuthorizedEmail(t.email)) return null;
  return { id: t.uid, email: t.email, name: t.name };
}

export type SignInResult = { ok: true } | { ok: false; error: string };

export async function signIn(email: string, password: string): Promise<SignInResult> {
  // Private-access gate: runs before any credential check or session mint.
  // Generic message on purpose — no account enumeration.
  if (!isAuthorizedEmail(email)) return { ok: false, error: "Invalid email or password." };
  const env = getEnv();
  if (env.driver === "supabase") {
    const { supabaseSignIn } = await import("./supabase-auth");
    return supabaseSignIn(email, password);
  }
  const repo = getRepository();
  const user = await repo.getUserByEmail(email);
  if (!user || !user.passwordHash) return { ok: false, error: "Invalid email or password." };
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return { ok: false, error: "Invalid email or password." };
  const token = encodeToken({
    uid: user.id, email: user.email, name: user.name,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  });
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: SESSION_TTL_SECONDS,
    secure: process.env.NODE_ENV === "production",
  });
  return { ok: true };
}

export async function signOut(): Promise<void> {
  const env = getEnv();
  if (env.driver === "supabase") {
    const { supabaseSignOut } = await import("./supabase-auth");
    return supabaseSignOut();
  }
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

export async function getActiveBrandId(userId: string): Promise<string | null> {
  const repo = getRepository();
  const brands = await repo.getUserBrands(userId);
  if (brands.length === 0) return null;
  const store = await cookies();
  const wanted = store.get(BRAND_COOKIE)?.value;
  const match = brands.find((b) => b.id === wanted);
  return (match ?? brands[0]!).id;
}

export async function setActiveBrandCookie(brandId: string): Promise<void> {
  const store = await cookies();
  store.set(BRAND_COOKIE, brandId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
}
