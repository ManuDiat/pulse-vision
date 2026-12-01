import type { Metadata } from "next";
import { loadTri, TRI_HOURS } from "@/lib/tri";
import { TriPage } from "./TriPage";

export const metadata: Metadata = { title: "Tri rapide" };
export const dynamic = "force-dynamic";

/** Page Tri rapide (demande d'Emmanuel le 1/12) : le tri du labo sur les news des dernières 48 h, et ses piles */
export default async function Page({ searchParams }: { searchParams: Promise<{ go?: string }> }) {
  const [data, sp] = await Promise.all([loadTri(), searchParams]);
  return <TriPage data={data} hours={TRI_HOURS} autoStart={sp.go === "1"} />;
}
