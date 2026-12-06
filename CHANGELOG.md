# Changelog

## 1.2.2

- Fix: suggestions came out in English when the rest of the context (card, World Info, earlier messages) was in English and the last message was in Portuguese. The prompt now has an explicit language line: the language you choose, or the one detected in the last message (Portuguese, English or Spanish), or the generic "same as the last message" when detection is unsure.
- New setting: Output language. Empty means automatic. Fill it (for example `Português do Brasil`) to force it.
- A stored default template from 1.2.0 or 1.2.1 that you never edited is replaced by the new default.

## 1.2.1

- Fix: chip text wrapped to a single clipped line under some themes, with ▶ and ✎ drawn over it. The chip now forces wrapping and clips inside itself.
- Fix: models that glue a flavor label to the start of a suggestion (`**Cauteloso:** ...`, `Carinhoso: ...`) no longer show it. The parser strips it, and the default template now asks the model not to write labels or markdown.
- A stored default template from 1.2.0 that you never edited is replaced by the new default. Edited templates are left alone.

## 1.2.0

Hardening release for serious roleplay and ERP use. Six blocks, one commit each.

### 1. Per-swipe storage and lifecycle
- Suggestions are stored per swipe in `message.extra.crossroads` (schema v2), so swiping no longer throws the work away.
- Silent, automatic migration from the v1 formats (`extra.crossroads` as a plain array and the `extra.choices` key written by 1.0 and 1.1).
- Hooks for swipe, delete, edit and chat change. Changing chat cancels the request in flight and clears the UI.
- The extension ignores the events its own generation fires.

### 2. Prompt engine
- New `prompt.js` with `buildPrompt(context)`, an editable template and a fixed block of form constraints (next action or line of the user only, 8 to 25 words, no clichés, no invented names).
- Context assembly: persona, character card, active World Info, Author's Note, last N messages, scene block. Own token budget, trimmed from oldest to newest.
- Ephemeral call: nothing is written to the chat because of suggestion generation.

### 3. Cascade parser, retry and queue
- New `parser.js`: JSON, `<choice>` tags, numbered list, bulleted list, plain lines. Stops at the first step that yields an item.
- Strips reasoning blocks and code fences, drops empty and over-long items, removes near-duplicates (normalized Levenshtein above 0.8).
- At most two attempts with backoff. A visible error state with a retry button replaces silent failure.
- Previous suggestions and the last 15 opening verbs feed `{{avoid}}` to reduce repetition.

### 4. Mobile UI
- Tap fills the input box and never sends. Double tap or the ▶ button sends. Long press copies.
- 44 px targets, two-row grid with horizontal scroll, safe-area padding.
- ✎ rerolls a single chip with a different flavor.
- Toolbar semantics, labels on every button, arrow-key navigation.
- Manual-only mode. Loading and error states keep the chips' space, so the layout does not jump.

### 5. Settings, limits and scene state
- Settings for template, budget, depth, count, flavors, explicitness, pace, kinks, limits, glossary, manual mode and embedded mode.
- Per-character kinks and limits in `character.data.extensions.crossroads`.
- `/crossroads on|off|reroll|flavor <name>` (alias `/choices` kept).
- Scene state (place, time, who is present, clothing and position, open narrative threads) refreshed every 6 messages and injected only into the suggestion prompt. A small ◐ button shows when it is stale.
- Optional embedded mode (off by default).

### 6. Packaging
- AGPL-3.0 license, manifest bump to 1.2.0, this changelog, a rewritten README.

### Tests
- `node --test` runs the parser (53 fixtures), store and migration, prompt (with a snapshot) and scene tests.

## 1.1.0
- `/crossroads` command with `/choices` alias, English interface.

## 1.0.0
- First version: AI-generated next-step buttons after each reply.
