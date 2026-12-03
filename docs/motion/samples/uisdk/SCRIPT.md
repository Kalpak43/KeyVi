# UI SDK: voiceover script (revised after review)

Voice: Kokoro `af_heart`. ONE take: `data-take` only on s1-a. `/` = one sentence split across keyframes.
Every claim is from BRIEF.md. The `data-say` text is respelled for the ear (right column); the words are the same.

| beat | line (on paper) | words | `data-say` respelling |
| --- | --- | --- | --- |
| s1-a | Give an AI agent a Select component, / | 7 | — |
| s1-b | and it can build a Select. | 6 | — |
| s1-c | And only a Select. | 4 | — |
| s2-a | Now give it the pieces instead. | 6 | — |
| s2-b | The popup: it opens next to its button. | 8 | — |
| s2-c | Selection, for picking one or many. | 6 | — |
| s2-d | And typeahead: type a few letters to jump to an item. | 11 | type-ahead |
| s3-a | With those three pieces, it can build a Select, / | 9 | — |
| s3-b | an autocomplete, / | 2 | — |
| s3-c | a combobox, / | 2 | a combo box, |
| s3-d | or a component nobody has thought of yet. | 8 | — |
| s4-a | UI SDK calls these pieces behaviors. | 6 | U I S D K |
| s4-b | Add the UI SDK skill to your agent, and it learns them all. | 12 | U I S D K |
| s4-c | More than fifty, built for your agents. | 7 | — |
| s5-a | (silent: "How do you build a component?" on screen) | 0 | — |
| s5-b | You don't. Ask your agent. | 5 | — |
| s5-c | Say you need a picker, / | 5 | — |
| s5-d | and it puts one together from behaviors: / | 7 | — |
| s5-e | a popup, / | 2 | — |
| s5-f | a listbox, / | 2 | a list box, |
| s5-g | selection, / | 1 | — |
| s5-h | and a change that tells your app who you picked. | 10 | — |
| s5-i | You get a new component, in React, Vue, Svelte, Solid, or Web Components. | 13 | View, Svelt |
| s6-a | Then the agent uses what it built. | 7 | — |
| s6-b | It reads the page and works the controls, without screenshots. | 10 | — |
| s6-c | And your app decides which actions to allow. | 8 | — |
| s6-d0 | (silent: cut zoom into the direct line) | 0 | — |
| s6-d | Working the controls directly makes it more than twice as fast, / | 11 | — |
| s6-e | at less than half the cost. | 6 | — |
| s7-a | UI SDK: a library of behaviors / | 6 | U I S D K |
| s7-b | for agents to build and drive the next generation of user interfaces. | 12 | — |
| s7-c | Start building at ui-sdk dot dev. | 6 | U I S D K dot dev |

**Total: 206 words** (S1 17, S2 31, S3 21, S4 25, S5 45, S6 42, S7 24).
At 150 wpm: 82 s of speech; plus 0.4 s lead, 1.0 s tail, silent beats (s0 0.5, s5-a 1.0 + whip, s6-d0 0.5 + zoom),
short-line minimums and the 5 s end hold: **estimate 88-92 s**.

## v4 changes (render review)
- s4-b split: s4-b1 "Paste one prompt, and your agent gets the UI SDK skill." / s4-b2 "It learns them all, and how they fit together."
- s5-a spoken: "So how do you build a component?"
- s6-a2 added: "It sees every component, and the actions it can take."
- Total about 230 words (the voice runs about 177 wpm).
