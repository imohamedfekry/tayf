export function KpiTile() {
  return (
    <div className="rounded-3xl bg-white p-4 shadow-sm">
      {/* inner radius = outer radius - padding */}
      <div data-check="kpi-panel" className="h-full rounded-[calc(var(--radius-3xl)-0.75rem)] bg-indigo-50 p-4">
        <p className="text-sm text-indigo-700">Revenue</p>
        <p className="mt-1 text-3xl font-semibold text-indigo-950">$48.2k</p>
        <p className="mt-6 text-xs text-indigo-700">+12% vs last month</p>
      </div>
    </div>
  );
}
