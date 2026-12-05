import type { Metadata } from "next";
import { TagManager } from "@/components/tags/tag-manager";
import { getSql } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { listTags } from "@/server/tags";

export const metadata: Metadata = { title: "Tags" };

export default async function TagsPage() {
  const user = await requireUser();
  const tags = await listTags(getSql(), user.id);
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-1">
        <h1 className="font-serif text-[2rem] tracking-tight">Tags</h1>
        <p className="text-[14px] text-muted">
          Clique numa tag para ver seus itens. Marque duas ou mais para juntá-las numa só.
        </p>
      </div>
      <TagManager tags={tags} />
    </div>
  );
}
