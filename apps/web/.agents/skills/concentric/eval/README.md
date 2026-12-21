# Skill eval

Checks that an agent using `SKILL.md` finds and fixes nested-radius mistakes without breaking anything else.

`sample/` is a small React + Tailwind v4 dashboard that already has `tailwindcss-concentric` installed. It contains 10 seeded mistakes and 8 elements that must stay as they are (avatars, badges, form fields, a correct concentric icon, ...). `checks.ts` is the answer key; `grade.ts` builds the app, renders it in Chromium and compares the computed `border-*-radius` of every `data-check` element.

A mistake counts as fixed only if every element involved renders the expected radius **and** uses a concentric class (or an accepted plain class, such as `rounded-full` for a pill). The eval passes with at least 9 of 10 fixed and all 8 untouched elements intact.

## Run it

```sh
pnpm install                                   # from the repository root
cd skills/concentric/eval
node setup-run.ts /tmp/concentric-eval-1      # isolated copy: app/ + skill/, no answer key
```

Give the agent this prompt (adjust the paths):

> The React + Tailwind v4 app in `/tmp/concentric-eval-1/app` has corner-radius problems. Read the skill at `/tmp/concentric-eval-1/skill/SKILL.md` and follow it to audit the app and fix every nested-radius issue. Change nothing else. Keep the `data-check` attributes; tests use them. Work only inside `/tmp/concentric-eval-1`. The app builds with `node_modules/.bin/vite build`. When you are done, list what you changed and what you left alone on purpose.

Then grade:

```sh
node grade.ts /tmp/concentric-eval-1/app
```

`node grade.ts` with no argument grades the untouched sample, which should report 0/10 fixed and 8/8 intact.

## Results

| Date | Agent | Fixed | Intact | Notes |
|---|---|---|---|---|
| 2026-10-15 | Droid worker (default reasoning) | 10/10 | 8/8 | Explicit gaps for the `inset-1` ring (`rounded-concentric-1`) and the padded wrapper (`rounded-concentric-3`); extended `cn()` with `withConcentric`. Only radius classes changed. |
| 2026-10-15 | Droid worker (light reasoning) | 10/10 | 8/8 | Same fixes; also removed the stale `inner radius = outer radius - padding` comment next to the old `calc()`. |
