export function Notice() {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-sky-50 p-2 pe-4 text-sm text-sky-900">
      <span
        data-check="notice-icon"
        className="grid size-8 shrink-0 place-items-center rounded-concentric bg-sky-600 font-semibold text-white"
      >
        i
      </span>
      Your trial ends in 5 days.
    </div>
  );
}
