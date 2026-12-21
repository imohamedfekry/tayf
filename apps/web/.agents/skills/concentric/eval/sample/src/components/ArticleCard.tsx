export function ArticleCard() {
  return (
    <article className="rounded-2xl border border-zinc-200 bg-white">
      <div
        data-check="article-cover"
        role="img"
        aria-label="Abstract green cover"
        className="h-36 rounded-t-xl bg-linear-to-br from-emerald-200 to-teal-400"
      />
      <div className="p-4">
        <h3 className="font-semibold">Shipping faster with smaller PRs</h3>
        <p className="mt-1 text-sm text-zinc-500">6 min read</p>
      </div>
    </article>
  );
}
