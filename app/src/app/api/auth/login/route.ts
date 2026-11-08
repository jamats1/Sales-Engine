import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { signIn } from "@/server/auth/session";

/**
 * Credentials login API — same code path as the login form's server
 * action; exists for API clients and end-to-end tests.
 */
const bodySchema = z.object({ email: z.string().email(), password: z.string().min(1) });

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "email and password required" }, { status: 400 });
  }
  const res = await signIn(parsed.data.email, parsed.data.password);
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: 401 });
  }
  return NextResponse.json({ ok: true });
}
