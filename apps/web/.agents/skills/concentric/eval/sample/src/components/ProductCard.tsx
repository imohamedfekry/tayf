export function ProductCard() {
  return (
    <article className="rounded-3xl bg-white p-2 shadow-sm">
      <div
        data-check="product-image"
        className="flex h-40 items-end rounded-3xl bg-linear-to-br from-sky-200 to-indigo-300 p-3"
      >
        <span
          data-check="product-badge"
          className="rounded-full bg-white/80 px-2 py-0.5 text-xs font-medium text-indigo-900"
        >
          New
        </span>
      </div>
      <div className="p-3">
        <h3 className="font-semibold">Aurora lamp</h3>
        <p className="text-sm text-zinc-500">$129</p>
      </div>
    </article>
  );
}
