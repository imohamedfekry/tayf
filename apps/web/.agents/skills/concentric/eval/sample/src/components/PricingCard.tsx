export function PricingCard() {
  return (
    <div className="rounded-2xl border-4 border-indigo-500 bg-white p-2">
      <div data-check="pricing-panel" className="rounded-2xl bg-indigo-50 p-6">
        <p className="text-sm font-medium text-indigo-700">Most popular</p>
        <p className="mt-2 text-3xl font-semibold">
          $24<span className="text-base font-normal text-zinc-500">/mo</span>
        </p>
        <p className="mt-2 text-sm text-zinc-600">Unlimited projects and 10 seats.</p>
      </div>
    </div>
  );
}
