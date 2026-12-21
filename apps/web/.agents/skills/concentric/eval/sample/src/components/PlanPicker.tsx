import { useState } from "react";

const plans = [
  { id: "starter", name: "Starter", price: "$0" },
  { id: "team", name: "Team", price: "$24" },
];

export function PlanPicker() {
  const [selected, setSelected] = useState("starter");
  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 text-sm font-medium">Plan</legend>
      {plans.map((plan, i) => (
        <label key={plan.id} className="relative block cursor-pointer rounded-2xl bg-white p-4 shadow-sm">
          <input
            type="radio"
            name="plan"
            className="sr-only"
            checked={selected === plan.id}
            onChange={() => setSelected(plan.id)}
          />
          {selected === plan.id && (
            <span
              aria-hidden
              data-check={i === 0 ? "selection-ring" : undefined}
              className="pointer-events-none absolute inset-1 rounded-2xl border-2 border-indigo-500"
            />
          )}
          <span className="font-medium">{plan.name}</span>
          <span className="ms-2 text-sm text-zinc-500">{plan.price}</span>
        </label>
      ))}
    </fieldset>
  );
}
