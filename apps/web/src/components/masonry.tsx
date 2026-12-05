"use client";

import type { ItemSummary } from "@symb/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { ItemCard } from "./item-card";

const MIN_COLUMN_WIDTH = 260;

/** Altura aproximada de um card, só para equilibrar as colunas. */
function estimate(item: ItemSummary): number {
  let h = 90;
  if (item.type === "image") h += 240;
  if (item.type === "link") h += (item.coverImageUrl ? 150 : 0) + (item.excerpt ? 60 : 0);
  if (item.type === "highlight") h += Math.min(260, (item.highlightText?.length ?? 0) * 0.45);
  if (item.type === "note") h += Math.min(240, (item.note?.length ?? 0) * 0.4);
  if (item.note && item.type !== "note") h += 50;
  return h;
}

/**
 * Masonry estável: cada novo card vai para a coluna mais curta e nunca muda de lugar
 * quando a página seguinte chega (ao contrário de CSS columns, que reembaralha tudo).
 */
export function Masonry({ items, maxColumns = 5 }: { items: ItemSummary[]; maxColumns?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(3);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0;
      setColumns(Math.max(1, Math.min(maxColumns, Math.floor(width / MIN_COLUMN_WIDTH))));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [maxColumns]);

  const cols = useMemo(() => {
    const result: ItemSummary[][] = Array.from({ length: columns }, () => []);
    const heights = new Array<number>(columns).fill(0);
    for (const item of items) {
      const shortest = heights.indexOf(Math.min(...heights));
      result[shortest]!.push(item);
      heights[shortest]! += estimate(item);
    }
    return result;
  }, [items, columns]);

  return (
    <div ref={ref} className="flex items-start gap-4">
      {cols.map((col, i) => (
        <div key={i} className="flex min-w-0 flex-1 flex-col gap-4">
          {col.map((item) => (
            <ItemCard key={item.id} item={item} />
          ))}
        </div>
      ))}
    </div>
  );
}
