# tailwindcss-concentric: examples

Each example shows the markup before and after, with the radius the plugin computes. Default theme values: `rounded-md` 6px, `rounded-lg` 8px, `rounded-xl` 12px, `rounded-2xl` 16px, `rounded-3xl` 24px; spacing unit 4px (`p-1` = 4px).

## 1. Image inset in a card

The image uses the card's radius, so its corners bulge toward the card's corners.

```html
<!-- before -->
<article class="rounded-2xl bg-white p-1.5 shadow">
  <img class="aspect-video w-full rounded-2xl object-cover" src="..." alt="" />
  <div class="p-4">...</div>
</article>

<!-- after: 16 - 6 = 10px -->
<article class="rounded-2xl bg-white p-1.5 shadow">
  <img class="aspect-video w-full rounded-concentric object-cover" src="..." alt="" />
  <div class="p-4">...</div>
</article>
```

## 2. Media flush with the top of a bordered card

Only the top corners touch the card. The border is part of the gap.

```html
<!-- before -->
<article class="rounded-3xl border-2 border-zinc-200">
  <img class="h-48 w-full rounded-t-2xl object-cover" src="..." alt="" />
  <div class="p-5">...</div>
</article>

<!-- after: top corners 24 - 2 = 22px, bottom corners stay square -->
<article class="rounded-3xl border-2 border-zinc-200">
  <img class="h-48 w-full rounded-t-concentric object-cover" src="..." alt="" />
  <div class="p-5">...</div>
</article>
```

## 3. Button inside an input group

```html
<!-- before -->
<form class="flex rounded-lg border border-zinc-300 p-0.5">
  <input class="min-w-0 flex-1 px-3" />
  <button class="rounded-lg bg-black px-3 py-1.5 text-white">Send</button>
</form>

<!-- after: 8 - (2 + 1) = 5px -->
<form class="flex rounded-lg border border-zinc-300 p-0.5">
  <input class="min-w-0 flex-1 px-3" />
  <button class="rounded-concentric bg-black px-3 py-1.5 text-white">Send</button>
</form>
```

With a `rounded-full` group the button becomes a pill as well, and stays one if the group's padding changes.

## 4. Segmented control

Every segment can become the highlighted one, so all of them get the concentric radius.

```html
<!-- before -->
<div class="inline-flex rounded-lg bg-zinc-100 p-1">
  <button class="rounded-md bg-white px-3 py-1 shadow">Day</button>
  <button class="rounded-md px-3 py-1">Week</button>
</div>

<!-- after: 8 - 4 = 4px -->
<div class="inline-flex rounded-lg bg-zinc-100 p-1">
  <button class="rounded-concentric bg-white px-3 py-1 shadow">Day</button>
  <button class="rounded-concentric px-3 py-1">Week</button>
</div>
```

## 5. Absolutely positioned overlay

The inset of an `absolute` element is measured from the parent's padding edge, so the parent's padding does not count and its border does.

```html
<!-- before -->
<label class="relative block rounded-xl border bg-white p-4">
  <span class="pointer-events-none absolute inset-0.5 rounded-xl ring-2 ring-blue-500"></span>
  ...
</label>

<!-- after: 12 - (1 + 2) = 9px -->
<label class="relative block rounded-xl border bg-white p-4">
  <span class="pointer-events-none absolute inset-0.5 rounded-concentric ring-2 ring-blue-500"></span>
  ...
</label>
```

This assumes the rounded parent is the containing block. If a `relative` wrapper between them is, give the gap explicitly: the distance from the parent's outer edge to the overlay's edge, for example `rounded-concentric-[3px]`.

## 6. Padding on wrappers without a radius

One plain wrapper passes its padding on, so the card needs only `rounded-concentric`. A second padded wrapper on the same side is not counted: give the outer one `rounded-concentric` so it joins the chain.

```html
<!-- before -->
<section class="rounded-3xl bg-amber-50 p-2">
  <div class="p-2">
    <div class="flex flex-col gap-2 p-1">
      <div class="rounded-3xl bg-white p-4">...</div>
    </div>
  </div>
</section>

<!-- after: the outer wrapper renders 24 - 8 = 16px (invisible, no background), the card 16 - 8 - 4 = 4px -->
<section class="rounded-3xl bg-amber-50 p-2">
  <div class="rounded-concentric p-2">
    <div class="flex flex-col gap-2 p-1">
      <div class="rounded-concentric bg-white p-4">...</div>
    </div>
  </div>
</section>
```

Plain `rounded-concentric` on the card alone would count only the `p-1` wrapper and give 24 - 8 - 4 = 12px. Margins on wrappers are not counted either; the same fix applies, or use an explicit gap (`rounded-concentric-5`).

## 7. First and last items of a group, right-to-left ready

`rounded-l-*` and `rounded-r-*` stay on the left and right in `dir="rtl"`, where the first item sits on the right. Use the logical variants.

```html
<!-- before -->
<div class="inline-flex rounded-xl bg-zinc-900 p-1 text-white">
  <button class="rounded-l-md px-4 py-2">Save</button>
  <button class="rounded-r-md px-3 py-2">More</button>
</div>

<!-- after: start/end corners 12 - 4 = 8px, inner corners square, flips with dir="rtl" -->
<div class="inline-flex rounded-xl bg-zinc-900 p-1 text-white">
  <button class="rounded-s-concentric px-4 py-2">Save</button>
  <button class="rounded-e-concentric px-3 py-2">More</button>
</div>
```

## 8. A component that merges classes

`cn()` keeps unknown classes side by side, so the component's own `rounded-lg` beats the `rounded-concentric` passed in.

```tsx
// before: lib/utils.ts
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

// after: lib/utils.ts
import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";
import { withConcentric } from "tailwindcss-concentric/merge";
const twMerge = extendTailwindMerge(withConcentric);
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
```

```tsx
// Button.tsx: cn("rounded-lg px-3 py-1.5", className)
<div className="flex gap-1 rounded-2xl border p-1">
  <Button className="rounded-concentric">Bold</Button>   {/* 16 - (4 + 1) = 11px, once cn() knows the class */}
</div>
```

## Leave these alone

```html
<div class="flex gap-3 rounded-2xl bg-white p-4">
  <img class="size-10 rounded-full" src="..." alt="" />   <!-- avatar: a circle by design -->
  <div>
    <p>Ada Lovelace</p>
    <span class="rounded-full bg-green-100 px-2 text-xs">Online</span>   <!-- badge in the content -->
  </div>
</div>

<form class="space-y-3 rounded-2xl bg-white p-6">
  <h2>Sign up</h2>
  <input class="w-full rounded-md border px-3 py-2" />   <!-- not in the card's corner; 16 - 24 would square it -->
</form>

<div class="grid grid-cols-3 gap-4">                       <!-- container has no radius -->
  <div class="rounded-xl bg-zinc-100">...</div>
</div>
```
