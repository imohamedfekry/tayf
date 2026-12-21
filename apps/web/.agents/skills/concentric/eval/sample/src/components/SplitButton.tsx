interface SplitButtonProps {
  label: string;
  menuLabel: string;
  check: string;
}

export function SplitButton({ label, menuLabel, check }: SplitButtonProps) {
  return (
    <div className="inline-flex rounded-2xl bg-zinc-900 p-1 text-sm font-medium text-white">
      <button type="button" data-check={`${check}-main`} className="rounded-l-lg px-4 py-2 hover:bg-white/10">
        {label}
      </button>
      <button
        type="button"
        data-check={`${check}-menu`}
        aria-label={menuLabel}
        className="rounded-r-lg px-3 py-2 hover:bg-white/10"
      >
        ▾
      </button>
    </div>
  );
}
