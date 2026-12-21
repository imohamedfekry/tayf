const tiles = ["from-rose-200 to-rose-400", "from-amber-200 to-amber-400", "from-lime-200 to-lime-400"];

export function Gallery() {
  return (
    <section>
      <h2 className="mb-3 font-semibold">Recent uploads</h2>
      <div className="grid grid-cols-3 gap-3">
        {tiles.map((colors, i) => (
          <div
            key={colors}
            data-check={i === 0 ? "gallery-tile" : undefined}
            className={`aspect-square rounded-xl bg-linear-to-br ${colors}`}
          />
        ))}
      </div>
    </section>
  );
}
