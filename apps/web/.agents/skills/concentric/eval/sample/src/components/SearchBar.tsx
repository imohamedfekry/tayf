export function SearchBar() {
  return (
    <form className="flex w-80 items-center rounded-full border border-zinc-300 bg-white p-1">
      <input
        aria-label="Search projects"
        placeholder="Search projects"
        className="min-w-0 flex-1 bg-transparent px-3 text-sm outline-none"
      />
      <button
        type="submit"
        data-check="search-button"
        className="rounded-md bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white"
      >
        Search
      </button>
    </form>
  );
}
