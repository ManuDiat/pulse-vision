import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AUTH_COOKIE, expectedToken } from "@/lib/auth";

async function login(formData: FormData) {
  "use server";
  const pwd = String(formData.get("password") ?? "");
  if (!process.env.SITE_PASSWORD || pwd !== process.env.SITE_PASSWORD) {
    redirect("/login?erreur=1");
  }
  (await cookies()).set(AUTH_COOKIE, await expectedToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
  });
  redirect("/");
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>;
}) {
  const { erreur } = await searchParams;
  return (
    <div className="mx-auto mt-24 max-w-sm px-4">
      <h1 className="mb-6 text-2xl font-semibold">Pulse Vision</h1>
      <form action={login} className="space-y-3">
        <input
          type="password"
          name="password"
          placeholder="Mot de passe"
          autoFocus
          className="w-full rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-2 outline-none focus:border-violet-500"
        />
        {erreur && <p className="text-sm text-red-400">Mot de passe incorrect.</p>}
        <button className="w-full rounded-lg bg-violet-600 px-3 py-2 font-medium hover:bg-violet-500">
          Entrer
        </button>
      </form>
    </div>
  );
}
