import type { ButtonHTMLAttributes } from "react";
import { cn } from "../lib/cn";

export function Button({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium hover:bg-zinc-100",
        className,
      )}
      {...props}
    />
  );
}
