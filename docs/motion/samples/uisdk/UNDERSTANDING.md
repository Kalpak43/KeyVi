# UI SDK: understanding

## What it is
UI SDK (ui-sdk.dev, Vercel Labs) is a library of **behaviors**: the pieces that make a component work, such as
keyboard navigation, focus, selection, popups, drag and drop and screen reader support (50+ of them, e.g.
`createPopup`, `createSelection`, `createTypeahead`, `createListbox`, `createChange`). An agent with the UI SDK
skill learns the behaviors and puts them together into components, in React, Vue, Svelte, Solid or Web Components.
Through an agent bridge the agent can then drive what it built: it reads a snapshot of the page and calls actions
(e.g. `setValue`) directly, without screenshots, and the app decides which actions to allow.

## Who it is for
Developers who build interfaces with coding agents (Claude Code and the like) and want the agent to produce
correct, accessible components in their own framework, and later to operate the UI itself.

## The one idea
**Don't hand your agent components. Hand it the pieces (behaviors), and it can build any component,
then use it.**

## Supporting points
1. A component is made of behaviors. A Select = a popup + selection + typeahead.
2. The same pieces build other things: an autocomplete, a combobox, a component nobody has thought of yet.
3. You don't build components; you ask your agent. It assembles behaviors (popup, listbox, selection, change) into
   a new component, in your framework.
4. The agent uses what it builds: it reads the page and works the controls directly, more than twice as fast at
   less than half the cost; your app approves the actions.

## Visual metaphors (taken from the site)
- **The exploded view / engineering drawing**: the site's numbered blue callout squares (1, 2, 3) on thin leader
  lines and dimension lines with end ticks. A Select comes apart into its pieces like a technical drawing. Carries
  points 1 and 2.
- **The bento of numbered behavior cards** ("01"–"08", mono name, one line) in hairline-split cells. The pieces
  become cards in the library. Carries "behaviors" and "50+".
- **The bordered code panel** with a filename label (`user-picker.ts`) and framework tabs
  (REACT · VUE · SVELTE · SOLID · WEB COMPONENTS). Carries point 3.
- **The picker demo** ("Assign to", Grace Hopper selected) and the **agent bridge** (`agent.snapshot()`,
  `setValue`, `allow`). Carries point 4.
- Throughout: near-black #0a0a0a, white light-weight Geist, Geist Mono labels, square panels with 10%-white
  hairlines on a faint hairline grid, one blue accent. The film should look like the homepage assembling itself.
