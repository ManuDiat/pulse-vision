import type { Metadata } from "next";
import { loadLabo } from "@/lib/labo";
import { LaboApp } from "@/components/labo/LaboApp";
import { isModeKey, isSectionKey } from "@/components/labo/modes";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Labo · Pulse Vision" };

export default async function Labo({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const mode = typeof sp.mode === "string" && isModeKey(sp.mode) ? sp.mode : null;
  const section = typeof sp.section === "string" && isSectionKey(sp.section) ? sp.section : "ensemble";
  const data = await loadLabo();
  return <LaboApp data={data} initialMode={mode} initialSection={section} />;
}
