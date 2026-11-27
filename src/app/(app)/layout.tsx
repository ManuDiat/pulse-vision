import { Suspense } from "react";
import { db } from "@/lib/supabase";
import { requireAuth } from "@/lib/session";
import { SideNav } from "@/components/SideNav";
import { getTopics } from "@/lib/topics";

export default async function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await requireAuth();
  const [{ data: categories }, topics] = await Promise.all([
    db().from("categories").select("slug, name").eq("active", true).order("position"),
    getTopics(),
  ]);

  return (
    <div className="mx-auto flex max-w-7xl flex-col md:flex-row">
      <Suspense>
        <SideNav categories={categories ?? []} topics={topics} />
      </Suspense>
      <main className="min-w-0 flex-1 px-4 pb-16 pt-6 md:px-10 md:pt-10">{children}</main>
    </div>
  );
}
