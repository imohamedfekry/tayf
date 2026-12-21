export function Callout() {
  return (
    <section className="rounded-3xl bg-amber-100">
      <div className="flex flex-col gap-2 p-3">
        <div data-check="callout-panel" className="rounded-3xl bg-white p-4">
          <h3 className="font-semibold text-amber-900">Scheduled maintenance</h3>
          <p className="mt-1 text-sm text-amber-800">The API will be read-only on Sunday from 02:00 to 03:00 UTC.</p>
        </div>
      </div>
    </section>
  );
}
