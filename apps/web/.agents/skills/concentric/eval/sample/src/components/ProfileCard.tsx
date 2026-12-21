export function ProfileCard() {
  return (
    <div className="flex items-start gap-3 rounded-2xl bg-white p-4 shadow-sm">
      <div
        data-check="avatar"
        className="grid size-12 shrink-0 place-items-center rounded-full bg-indigo-600 font-semibold text-white"
      >
        AL
      </div>
      <div>
        <p className="font-medium">Ada Lovelace</p>
        <p className="text-sm text-zinc-500">Analyst</p>
        <span
          data-check="status-badge"
          className="mt-2 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-700"
        >
          Online
        </span>
      </div>
    </div>
  );
}
