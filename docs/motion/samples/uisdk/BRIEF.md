# UI SDK (ui-sdk.dev): research brief

Captured 2026-11-24 from https://ui-sdk.dev/, /docs and /docs/agents with a browser. A Vercel Labs project (▲ logo in
the nav; GitHub `vercel-labs/ui`). Use only facts from this brief; do not invent features, numbers or API names.

## What it is

- Tagline (homepage H1): "A library of behaviors for agents to build and drive the next generation of user interfaces."
- **Behaviors** are the pieces that make a component work: keyboard navigation, focus, selection, popups, drag and drop,
  screen reader support. "We built 50+ behaviors for your agents."
- The homepage's core argument ("/wait-what"): give an agent a Select component and it can build a Select. Give it the
  *pieces* of a Select instead — the popup (`createPopup`), choosing from the list (`createSelection`) and finding an
  option by typing (`createTypeahead`) — and it can build a Select, an autocomplete, a combobox, or a component nobody
  has thought of yet. "We abstracted the complex interactions of user interfaces into reusable behaviors. And we taught
  agents how to build and how to use them."
- Behaviors shown with their one-line jobs:
  - `createRovingFocus` — Arrow keys move through a list, with one Tab stop.
  - `createTypeahead` — Type a few letters to jump to an item.
  - `createPopup` — Opens next to its button and stays on screen. (Also: "Open. Position. Dismiss.")
  - `createSelection` — Pick one or many, with Shift and Ctrl like a file manager.
  - `createReorder` — Sort a list with a pointer or the keyboard.
  - `createResize` — Resize boxes from their handles.
  - `createViewport` — Pan and zoom a canvas.
  - `createVirtualizer` — Renders only the rows you can see.
  - `createListbox` — Arrow keys or typing move from one person to the next.
  - `createChange` — Tells your app who you picked.
- **How you build components:** "You don't. Ask your agent." The agent picks the behaviors it needs and puts them
  together in your framework. Homepage steps: (1) You ask your agent for a picker. (2) It builds one from behaviors
  (`createPopup`, `createListbox`, `createSelection`, `createChange`). (3) You get a new component, in your framework.
- **Frameworks:** React, Vue, Svelte, Solid and Web Components. Every component in their library is made from the same
  behaviors and works in all five.
- **Component library to start from:** Color Picker, Token Input, Number Input, Switch, Resizable, Slider, Command,
  Accordion, Rating, Segmented Control, Calendar, Tabs (also in docs: Select, Field, Combobox, Date Picker, Menu).
- **Agents generate:** "Add the UI SDK skill to your agent. It learns all the behaviors and how they fit together. It
  writes less code and gets more of it right." Setup is one pasted prompt (install `@ui-sdk/react` + `@ui-sdk/core`,
  add a note to AGENTS.md, `npx skills@latest add vercel-labs/ui --skill ui-sdk`).
- **Agents use what they build:** "They read the page and work the controls directly, without screenshots. That makes
  them more than twice as fast, at less than half the cost." Docs: connect an agent bridge; `agent.snapshot()` lists
  components, their state and available actions; the agent calls actions such as an input's `setValue`; your app can
  approve or refuse actions (`allow`); change callbacks receive `source: "agent"`. Also works through WebMCP (the
  agent built into a browser). Benchmark (docs): one settings-screen task (rename project, change visibility, update two
  members and notifications, save), React/Vue/Svelte, other libraries driven by browser tools (accessibility tree,
  click, type) vs ui-sdk's agent bridge, Sonnet through Claude Code, medians of 3 runs. Use only the homepage summary
  ("more than twice as fast, at less than half the cost"); no other numbers were captured.
- Calls to action: "Read the Docs", "Copy Prompt", "Browse Components", "Start building."

## Real code (from the homepage; can be shown on screen, abridged)

```ts
const userPicker = definePrimitive({
  name: "user-picker",
  api: (context) => {
    const change = createChange(context)
    const popup = createPopup(context, { preset: popoverPreset })
    const listbox = createListbox(context, { key: "highlighted" })
    const selection = createSelection(context, {
      key: "value",
      set: (value, details) => change("value", value, details),
    })
    return { ...popup, listbox, selection }
  },
  ...
})
```

```tsx
<UserPicker>
  <UserPickerTrigger>Assign to</UserPickerTrigger>
  <UserPickerContent>
    {people.map((person) => (
      <UserPickerOption key={person.value} value={person.value}>{person.label}</UserPickerOption>
    ))}
  </UserPickerContent>
</UserPicker>
```

The homepage demo of the picker uses "Assign to" with "Grace Hopper" selected; the Select demo uses environments
"Development / Staging / Production".

## Theme (measured from the site's CSS; dark scheme)

| Token | Value |
| --- | --- |
| background | `#0a0a0a` (page canvas `#101010`) |
| foreground | `#fafafa` |
| card / popover | `#171717` |
| secondary / muted | `#262626` |
| muted-foreground | `#a1a1a1`; subtle `#a4a4a4` |
| border | `#ffffff1a` (10% white); input `#ffffff26`; hairline `#1b1b1b`; frame `#303030` |
| accent (blue) | solid `#2466c3` (the "Copy Prompt" button), light `#5fa1f3` (code highlights, brand `#6fa7ee`) |
| selection | `#0b3d91` |
| destructive | `#ff6568` |
| radius | **0** everywhere (square corners) |
| fonts | **Geist** (UI and headings; H1 72px, weight 450, letter-spacing −3.24px ≈ −0.045em) and **Geist Mono** (code, behavior names, labels) — both on Google Fonts |

Visual language seen on the page:
- Huge, tight, light-weight (450) Geist headlines in white on near-black; body text in muted grey.
- Everything in square bordered panels with 1px 10%-white borders, laid on faint hairline grids; panels split by
  1px rules into cells (a bento of behavior cards, each with a number "01"…"08", a mono name and one line).
- Small UPPERCASE letter-spaced Geist Mono labels ("ANCHOR WIDTH", "SELECT · 1:1", "PICK A COLOR"), dimension lines
  with end ticks, small numbered blue squares as callouts (1, 2, 3) connected by thin lines.
- Buttons: flat rectangles, white with black text ("Read the Docs") or solid blue with white text ("Copy Prompt").
- Code blocks in Geist Mono on #0a0a0a inside bordered panels with a filename label (`user-picker.ts`) and framework
  tabs (REACT · VUE · SVELTE · SOLID · WEB COMPONENTS).
- Behavior icons are tiny line drawings (a popup box, arrows ↑↓, a check, a box with an arrow).
- Blue is used sparingly: one highlighted behavior, the primary button, a callout number, a highlighted code token.
