import { useState } from "react";
import { cn } from "../lib/cn";

const tabs = ["Overview", "Activity", "Settings"];

export function Tabs() {
  const [active, setActive] = useState(0);
  return (
    <div role="tablist" className="inline-flex rounded-xl bg-zinc-200/70 p-1">
      {tabs.map((tab, i) => (
        <button
          key={tab}
          type="button"
          role="tab"
          aria-selected={i === active}
          data-check={i === 0 ? "tab" : undefined}
          onClick={() => setActive(i)}
          className={cn(
            "rounded-xl px-3 py-1.5 text-sm font-medium text-zinc-600",
            i === active && "bg-white text-zinc-900 shadow-sm",
          )}
        >
          {tab}
        </button>
      ))}
    </div>
  );
}
