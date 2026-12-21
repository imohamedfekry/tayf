import { Button } from "./Button";

export function Toolbar() {
  return (
    <div className="inline-flex gap-1 rounded-2xl border border-zinc-200 bg-white p-1.5 shadow-sm">
      <Button data-check="toolbar-button" className="rounded-concentric">
        Bold
      </Button>
      <Button className="rounded-concentric">Italic</Button>
      <Button className="rounded-concentric">Link</Button>
    </div>
  );
}
