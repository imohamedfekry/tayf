import type { HTMLAttributes, Ref } from "react";
import { cx } from "@/utils/cx";

/**
 * Keyboard shortcut key badge, styled after Astryx `Kbd`
 * (astryx.atmeta.com/components/Kbd): a 20px keycap with a solid bottom
 * edge, neutral surface, 12/16 medium text and no text selection.
 */

export interface KbdProps extends HTMLAttributes<HTMLElement> {
  ref?: Ref<HTMLElement>;
}

export function Kbd({ className, ref, ...props }: KbdProps) {
  return (
    <kbd
      ref={ref}
      className={cx(
        "inline-flex h-5 min-h-[1lh] min-w-5 shrink-0 select-none items-center justify-center rounded-[6px] border-0 border-b-2 border-solid border-b-[color:var(--tayf-kbd-edge)] bg-kbd-background px-1 font-sans text-xs leading-4 font-medium tracking-normal whitespace-nowrap text-kbd-foreground",
        className,
      )}
      {...props}
    />
  );
}
