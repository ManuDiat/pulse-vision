import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { AUTH_COOKIE, SESSION_DAYS, checkPassword, createSession } from "@/lib/auth";
import { db } from "@/lib/supabase";

const MAX_ATTEMPTS = 5;
const WINDOW_MIN = 15;

async function login(formData: FormData) {
  "use server";
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "inconnue";
  const supabase = db();
  const since = new Date(Date.now() - WINDOW_MIN * 60_000).toISOString();

  const { count, error } = await supabase
    .from("login_attempts")
    .select("id", { count: "exact", head: true })
    .eq("ip", ip)
    .gte("at", since);
  if (error) redirect("/login?erreur=base");
  if ((count ?? 0) >= MAX_ATTEMPTS) redirect("/login?erreur=bloque");

  if (!(await checkPassword(String(formData.get("password") ?? "")))) {
    await supabase.from("login_attempts").insert({ ip });
    redirect("/login?erreur=1");
  }
  await supabase.from("login_attempts").delete().eq("ip", ip);
  (await cookies()).set(AUTH_COOKIE, await createSession(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
  redirect("/");
}

const MESSAGES: Record<string, string> = {
  "1": "Mot de passe incorrect.",
  bloque: `Trop d'essais. Réessaie dans ${WINDOW_MIN} minutes.`,
  base: "La base de données ne répond pas.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ erreur?: string }> }) {
  const { erreur } = await searchParams;
  const msg = erreur && Object.hasOwn(MESSAGES, erreur) ? MESSAGES[erreur] : null;
  return (
    <div className="mx-auto mt-24 max-w-sm px-4">
      <h1 className="mb-6 text-2xl font-semibold">Pulse Vision</h1>
      <form action={login} className="space-y-3">
        <input
          type="password"
          name="password"
          placeholder="Mot de passe"
          autoFocus
          required
          className="w-full rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-2 outline-none focus:border-violet-500"
        />
        {msg && <p className="text-sm text-red-400">{msg}</p>}
        <button className="w-full rounded-lg bg-violet-600 px-3 py-2 font-medium hover:bg-violet-500">Entrer</button>
      </form>
    </div>
  );
}
