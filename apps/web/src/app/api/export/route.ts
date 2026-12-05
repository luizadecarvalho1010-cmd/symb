import { exportQuerySchema } from "@symb/shared";
import { getSql } from "@/lib/db";
import { readQuery, route } from "@/lib/http";
import { exportJson, exportMarkdownZip, toStream } from "@/server/export";

/**
 * Exporta tudo. Funciona com login ou com token (bom para backups automáticos):
 *   curl -H "Authorization: Bearer symb_..." "https://seu-app/api/export?format=json" -o symb.json
 */
export const GET = route(async ({ request, auth }) => {
  const { format } = readQuery(request, exportQuerySchema);
  const date = new Date().toISOString().slice(0, 10);
  const sql = getSql();

  if (format === "markdown") {
    return new Response(toStream(exportMarkdownZip(sql, auth.userId)), {
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="symb-${date}.zip"`,
        "cache-control": "no-store",
      },
    });
  }
  return new Response(toStream(exportJson(sql, auth.userId)), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="symb-${date}.json"`,
      "cache-control": "no-store",
    },
  });
});

export const dynamic = "force-dynamic";
