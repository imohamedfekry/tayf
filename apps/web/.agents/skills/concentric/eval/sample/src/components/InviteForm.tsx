export function InviteForm() {
  return (
    <form className="max-w-sm space-y-3 rounded-2xl bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold">Invite a teammate</h2>
      <input
        type="email"
        data-check="invite-input"
        aria-label="Email"
        placeholder="name@company.com"
        className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm"
      />
      <button
        type="submit"
        data-check="invite-submit"
        className="w-full rounded-md bg-zinc-900 py-2 text-sm font-medium text-white"
      >
        Send invite
      </button>
    </form>
  );
}
