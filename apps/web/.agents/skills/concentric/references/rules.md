# tailwindcss-concentric: rules

Everything the plugin computes, in the order you need it when predicting a radius by hand.

## Who publishes and who consumes

- **Ladder level.** Every element whose `class` attribute contains the text `rounded` takes part. That includes plain `rounded-*` elements, concentric elements, and elements with only a variant such as `md:rounded-lg`.
- **Publisher.** A ladder element publishes its radius and its gap to its descendants:
  - radius: whatever its radius classes render, per corner. Concentric classes publish their computed radius. Corners that no class sets publish 0.
  - gap: its own padding plus border width, per side.
  - An element whose radius classes are all inactive (for example `md:rounded-lg` below `md`) publishes nothing and passes its ancestor's values through unchanged.
- **Consumer.** An element with a `*-concentric` class reads the values published by its **nearest publishing ancestor**.
- **Wrapper.** An element without `rounded` in its class passes its padding plus border width on to the elements inside it, per side. On each side only the nearest wrapper that has padding or a border there counts, and margins on wrappers are not counted. Giving a wrapper `rounded-concentric` makes it a link in the chain instead, so everything inside it counts.
- A concentric element is also a publisher, so chains work: `rounded-3xl p-2 > rounded-concentric p-2 > rounded-concentric`.
- A plain `rounded-*` element inside a chain starts a new chain from its own radius.

## The math

For each corner, with `R` the publisher's radius at that corner and `gx`, `gy` the gap on the corner's vertical and horizontal sides (for the top-left corner, `gx` is measured on the left side and `gy` on the top side):

```
default:                 r = max(floor, R - min(gx, gy))     (same value on both axes)
concentric-elliptical:   rx = max(floor, R - gx)
                         ry = max(floor, R - gy)
floor = var(--concentric-floor, 0px)
```

The gap on one side is:

```
in flow:                 publisher padding + publisher border + wrapper padding + wrapper border + own margin
absolute/fixed + inset:  publisher border + own inset + own margin
```

- "Wrapper" is the nearest plain wrapper on that side (see above); 0 if there is none.
- Negative margins (`-mx-4`) reduce the gap, so media that bleeds to the publisher's edge gets the publisher's full radius.
- `absolute` or `fixed` without an inset on a side uses the in-flow gap on that side. The inset is measured from the publisher's padding edge, which assumes the publisher is the containing block (`relative`).
- With `concentric-squircle` the gap is multiplied by 1.8409 before it is subtracted.

- The result never goes below 0, or below `--concentric-floor` when set.
- With equal padding on both sides the two modes give the same result.
- `rounded-full` parents publish `calc(infinity * 1px)`. Subtracting a gap keeps it a pill, so children of pills are pills.
- With no publishing ancestor, `R` is 0 and the element gets 0 (or the floor).
- The default (min) mode uses the smaller gap. That keeps the corner circular and errs on the rounder side. Use `concentric-elliptical` when the padding differs a lot per axis and the curve should stay parallel on both axes.

### Explicit gap

`rounded-concentric-{n}` and `rounded-concentric-[<length>]` replace the publisher's gap on every side with the given value:

```
r = max(floor, R - gap)
rounded-concentric-3     gap = 3 * var(--spacing)  (0.75rem with the default theme)
rounded-concentric-[6px] gap = 6px
rounded-concentric-(--g) gap = var(--g)
```

The gap is the distance from the publisher's **outer** edge to the child's edge. For a child inside a parent with `border` and 8px of padding from custom CSS, the gap is the border plus the padding: `rounded-concentric-[9px]`. The explicit gap only replaces the gap; the publisher's radius is still used. It also does not affect the gap this element publishes to its own children.

### Floor

`--concentric-floor` is a normal inherited custom property. Set it on any ancestor, including `:root`:

```html
<div class="[--concentric-floor:2px]">...</div>
```

```css
:root { --concentric-floor: 2px; }
```

## Classes

| Class | Corners |
|---|---|
| `rounded-concentric` | all |
| `rounded-t-concentric` / `-r-` / `-b-` / `-l-` | two physical corners on that side |
| `rounded-s-concentric` / `rounded-e-concentric` | start / end corners (flip under `dir="rtl"`) |
| `rounded-tl-concentric` / `-tr-` / `-br-` / `-bl-` | one physical corner |
| `rounded-ss-concentric` / `-se-` / `-ee-` / `-es-` | one logical corner (start-start = top-left in LTR, top-right in RTL) |
| `rounded-concentric-{n}`, `rounded-concentric-[<length>]` | all, with an explicit gap |
| `concentric-elliptical` | modifier, switches the element to per-axis radii |
| `concentric-squircle` | modifier, sets `corner-shape: squircle` and scales the gap by 1.8409 (only in browsers that support `corner-shape`) |

All of them work with variants (`md:rounded-concentric`, `hover:rounded-t-concentric`) and can be combined with plain radius classes on the same element. The usual cascade applies: `rounded-xl rounded-t-concentric` gives concentric top corners and `rounded-xl` bottom corners.

## Which classes count as gap

Only these Tailwind utilities, with any value type (theme keys, bare numbers like `p-1.5`, `p-px`, arbitrary `p-[10px]`, variables `p-(--space)`), negative forms for margins and insets, and any variant:

- padding, on the publisher and on a wrapper: `p`, `px`, `py`, `ps`, `pe`, `pbs`, `pbe`, `pt`, `pr`, `pb`, `pl`
- border width, on the publisher and on a wrapper: `border`, `border-x`, `border-y`, `border-s`, `border-e`, `border-bs`, `border-be`, `border-t`, `border-r`, `border-b`, `border-l` (integer widths like `border-2` and arbitrary lengths like `border-[3px]`; colors such as `border-red-500` are not widths)
- margin, on the consumer: `m`, `mx`, `my`, `ms`, `me`, `mbs`, `mbe`, `mt`, `mr`, `mb`, `ml` (`auto` counts as 0)
- inset, on an `absolute` or `fixed` consumer: `inset`, `inset-x`, `inset-y`, `inset-s`, `inset-e`, `inset-bs`, `inset-be`, `start`, `end`, `top`, `right`, `bottom`, `left` (lengths only; fractions like `inset-x-1/4` and percentages fall back to the in-flow gap)

Not counted: `gap-*`, `space-*`, `outline`, `ring`, `divide`, `shadow`, margins on wrappers, a second wrapper on the same side, inline `style` values, and custom CSS.

## Which classes count as radius

Every core radius utility: `rounded`, `rounded-{size}`, `rounded-none`, `rounded-full`, `rounded-[...]`, `rounded-(--var)`, and every side/corner form (`rounded-t-*`, `rounded-s-*`, `rounded-tl-*`, `rounded-ss-*`, ...), with any variant. Radii from inline styles or custom CSS are not seen, and percentage radii (`rounded-[50%]`) give wrong results because the plugin cannot resolve them to a length.

## Direction

Logical classes (`ps-*`, `pe-*`, `ms-*`, `start-*`, `border-s-*`, `rounded-s-*`, `rounded-ss-concentric`, ...) follow the nearest `dir` attribute on `<html>` or on any ancestor. In browsers with `@scope` (Chrome 118, Safari 17.4, Firefox 146) that includes `dir="auto"` and any nesting depth. Older browsers read `dir="rtl"` and `dir="ltr"` nested up to three levels (`rtl > ltr > rtl`). CSS `direction` without a `dir` attribute is not detected. Physical classes (`-l-`, `-r-`, `-tl-`) never flip.

## Limits

- **Depth.** Nine stacked ladder elements get exact values. Deeper elements reuse the value of the ninth.
- **Containing block.** Insets are measured from the publisher. If a `relative` wrapper between them is the containing block, use an explicit gap.
- **`@apply`.** A custom class built with `@apply rounded-xl p-4` publishes only if the element's class attribute contains `rounded` (name it `rounded-card`, or keep the utilities in the markup).
- **Prefixes.** With `@import "tailwindcss" prefix(tw)` the classes are `tw:rounded-concentric`; they still contain `rounded`, so they work.
- **Tailwind v4 only.** The plugin is a CSS file of `@utility` and `@property` rules.

## Predicting a value: worked example

```html
<div class="rounded-3xl border-2 px-4 py-2">   <!-- R = 24px; gx = 2 + 16 = 18px; gy = 2 + 8 = 10px -->
  <div class="rounded-concentric p-1">          <!-- r = 24 - min(18, 10) = 14px on both axes -->
    <div class="rounded-concentric"></div>      <!-- r = 14 - 4 = 10px -->
  </div>
</div>
```

With `concentric-elliptical` on the middle element instead, it would get `rx = 24 - 18 = 6px` and `ry = 24 - 10 = 14px`. An elliptical child of it would get `rx = 2px`, `ry = 10px`; a default child takes the larger value, `10px`, on both axes.

Wrappers and positioned children:

```html
<div class="relative rounded-3xl border p-2">   <!-- R = 24px; gap = 1 + 8 = 9px -->
  <div class="flex flex-col p-2">               <!-- plain wrapper: adds 8px -->
    <div class="rounded-concentric"></div>      <!-- r = 24 - 17 = 7px -->
  </div>
  <span class="absolute inset-1 rounded-concentric"></span>   <!-- r = 24 - (1 + 4) = 19px -->
</div>
```
