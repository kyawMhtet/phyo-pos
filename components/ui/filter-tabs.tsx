"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

export function FilterTabs({
  tabs,
}: {
  tabs: { href: string; label: string; active: boolean; count?: number }[];
}) {
  const ref = useRef<HTMLDivElement>(null);

  // Long labels (Burmese especially) push later tabs off screen: keep the chosen one
  // in view.
  useEffect(() => {
    const row = ref.current;
    const active = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !active) return;
    const left = active.offsetLeft - row.offsetLeft;
    if (left + active.offsetWidth > row.scrollLeft + row.clientWidth || left < row.scrollLeft) {
      row.scrollLeft = left - 16;
    }
  }, [tabs]);

  return (
    <div
      ref={ref}
      className="scroll-none -mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:px-0"
    >
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.active ? "page" : undefined}
          className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium whitespace-nowrap transition-colors ${
            tab.active
              ? "border-ink bg-ink text-ink-foreground dark:border-accent dark:bg-accent dark:text-accent-foreground"
              : "border-border bg-surface text-muted hover:text-foreground"
          }`}
        >
          {tab.label}
          {tab.count !== undefined && tab.count > 0 && (
            <span className="money text-xs opacity-75">{tab.count}</span>
          )}
        </Link>
      ))}
    </div>
  );
}
