import type { Metadata } from "next";
import { loadTri, triHours } from "@/lib/tri";
import { TriPage } from "./TriPage";
import { serverChrono } from "@/lib/server-chrono";

export const metadata: Metadata = { title: "Tri rapide" };
export const dynamic = "force-dynamic";

/** Page Tri rapide (demande d'Emmanuel le 1/12) : le tri du labo sur les news des dernières 48 h, et ses piles */
export default async function Page({ searchParams }: { searchParams: Promise<{ go?: string; h?: string }> }) {
  const sp = await searchParams;
  const hours = triHours(sp.h);
  const chrono = serverChrono("/tri");
  const data = await loadTri(hours);
  chrono.done();
  return <TriPage key={hours} data={data} hours={hours} autoStart={sp.go === "1"} />;
}
