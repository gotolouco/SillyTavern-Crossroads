# SillyTavern-Crossroads

A SillyTavern extension that suggests what to do next. After each AI reply, Crossroads asks your connected LLM for a few possible next actions or lines for your character and shows them as buttons above the input box.

Built for narrative roleplay and ERP: short suggestions in your character's voice, continuity across swipes, content limits that stay out of the chat, and a mobile-first interface.

| Suggestions | Loading | Error |
| --- | --- | --- |
| ![Suggestion chips](docs/chips.png) | ![Loading state](docs/loading.png) | ![Error state](docs/error.png) |

> These images are the extension's real code and CSS rendered in a headless browser against a stub, not captures from a live SillyTavern. Fonts and theme colors will follow your own theme.

## Features

- Automatic suggestions after every AI message, or manual-only mode
- 1 to 5 suggestions, each in the voice of your character, 8 to 25 words
- Suggestions are kept per swipe and restored when you reopen the chat
- Tap fills the input, double tap or ▶ sends, long press copies, ✎ rerolls one chip
- Flavors, explicitness, pace, kinks, limits and a glossary, all editable
- Per-character kinks and limits
- Scene state (place, time, who is present, clothing and position, open threads)
- Cascade parser that copes with JSON, tags, lists and loose lines
- `/crossroads` slash command
- No network calls beyond the LLM you already configured. No telemetry.

## Installation

### From GitHub

1. In SillyTavern, open **Extensions → Install extension**.
2. Paste `https://github.com/gotolouco/SillyTavern-Crossroads`.
3. Choose **Install just for me** (or for all users) and reload SillyTavern.

The installer cannot clone a private repository. If the repository is private, use the manual install.

### Manual

1. Copy the `SillyTavern-Crossroads` folder into `data/<your-user>/extensions/`. `manifest.json` must sit directly inside that folder, with no extra folder in between.
2. Restart SillyTavern and reload the page.

Written against the SillyTavern 1.12+ extension API. Works with any API you already use for chatting.

## Usage

Chat as usual. When the AI replies, the buttons appear.

| Action | Result |
| --- | --- |
| Tap a chip | Fills the input box and moves the cursor to the end. Never sends. |
| Double tap a chip, or tap ▶ | Sends it |
| Long press a chip | Copies it to the clipboard |
| ✎ on a chip | Replaces only that suggestion, with a different flavor |
| ↻ | Generates a new set |
| ◐ | Appears when the scene state is stale. Tap to refresh it. |

On a phone, tapping a chip opens the keyboard. Use ▶ if you want to send without a double tap.

### Slash command

| Command | Effect |
| --- | --- |
| `/crossroads` or `/crossroads reroll` | Generates a new set |
| `/crossroads on` / `off` | Turns the extension on or off |
| `/crossroads flavor <name>` | Fixes a flavor. Use `mixed` to go back to a mix. |

`/choices` still works as an alias.

## Settings

Open **Extensions** and expand **Crossroads**.

| Setting | Default | Description |
| --- | --- | --- |
| Enabled | on | Master switch |
| Manual only | off | Nothing is generated until you tap ↻ |
| Track scene state | on | One extra short call every 6 messages |
| Embedded mode | off | The chat AI appends the suggestions itself. Experimental. See below. |
| JSON schema output | off | Asks for structured output when the API supports it. Falls back silently. |
| Include World Info / Author's Note | on | Added to the suggestion prompt |
| Suggestions | 3 | 1 to 5 |
| Recent messages | 6 | 2 to 20 messages of context |
| Context budget | 800 | Tokens for the context blocks the extension adds. Oldest messages are trimmed first. |
| Explicitness | fade | `sfw`, `fade` (insinuate, cut before the explicit act) or `explicit` |
| Pace | hold | `hold` keeps the current scene, `advance` pushes it forward |
| Flavor | mixed | A single flavor, or a mix of the active ones |
| Active flavors | 6 of 7 | action, dialogue, bold, cautious, playful, tender, teasing |
| Kinks | empty | One per line. Suggestions may lean on these. |
| Limits | empty | One per line. Suggestions never go there. |
| Glossary | empty | `term = meaning`, to keep the model on your vocabulary |
| Output language | empty | Empty follows the last message. Fill it (for example `Português do Brasil`) to force a language. |
| Prompt template | built in | Editable, with a reset button |

### Template placeholders

`{{char}}` `{{user}}` `{{persona}}` `{{card}}` `{{lastMessage}}` `{{recentChat}}` `{{worldInfo}}` `{{scene}}` `{{limits}}` `{{kinks}}` `{{explicitness}}` `{{pace}}` `{{count}}` `{{countRule}}` `{{flavor}}` `{{glossary}}` `{{language}}` `{{avoid}}`

The default template is written in Portuguese and tells the model to answer in the language of the last message, so it works for English roleplay too. You can translate it freely. Your own template survives updates.

## Using it for RP and ERP

- **Flavors** steer the tone of the options. With the mixed setting each suggestion takes a different flavor, so you get a real choice and not three copies of one idea. Turn flavors off if they do not fit your story.
- **Explicitness** is a ceiling for the suggestions, not for the story. `fade` is the default. `explicit` allows sexual content between adult characters and still obeys your limits.
- **Limits and kinks** go only into the suggestion prompt. They are never added to the chat, never sent with your messages and never saved in the message text. A character can add its own in the **This character** section. It can add limits, not remove yours.
- **Pace** decides whether options deepen the current moment or move it forward.
- **Manual only** is for when you want full control, or want to save tokens. The bar then shows just ↻.
- **Scene state** keeps the options consistent with where everyone is and what they wear. Turn **Track scene state** off if you do not want the extra call.
- **Glossary** is useful when your setting has its own words.

Suggestions are one call per reply (two when the scene refreshes). They use your active model and cost tokens like any other generation.

### Embedded mode

When on, Crossroads injects an instruction asking the chat AI to append the suggestions in `<choice>` tags at the end of its reply. Crossroads then removes the tags from the message and keeps the options. It saves one call per reply, but it changes the AI message text (it removes the tags) and it **ignores kinks and limits on purpose**, so that they never enter the chat prompt. It turns itself off if your SillyTavern lacks `setExtensionPrompt`.

## How it works

1. After an AI message, the extension gathers persona, character card, World Info, Author's Note, recent messages and scene state.
2. It trims them to the token budget, oldest first, and fills the template.
3. It sends one silent generation request through your configured API. Nothing is written to the chat.
4. The parser reads the reply: JSON, then `<choice>` tags, then numbered lists, bulleted lists and loose lines. It cleans, removes duplicates and keeps up to the number you asked for.
5. The set is stored in `message.extra.crossroads` under the current swipe and shown as chips.

Data lives in the chat file: `{ v: 2, bySwipe: { "<swipeId>": { s: [...], flavor, ts } }, scene }`. Chats from versions 1.0 and 1.1 are migrated silently the first time they are read.

## Troubleshooting

**Nothing appears in the Extensions panel.** Check the folder: `data/<user>/extensions/SillyTavern-Crossroads/manifest.json` must exist directly. If you used **Install for all users**, an earlier failed attempt can leave an empty folder in `public/scripts/extensions/third-party/`, which makes the installer say that the directory already exists. Use **Install just for me**, or delete that folder.

**No buttons after a reply.** Make sure the extension is enabled and Manual only is off. Open the browser console (F12) and look for `[Crossroads]`. Try `/crossroads reroll`.

**The error state keeps showing "nenhuma sugestão válida na resposta".** The model did not return usable lines. Lower the number of suggestions, try another model, or simplify a custom template. Reasoning models that spend the whole budget thinking may need a larger response length.

**Suggestions come out in the wrong language.** Set **Output language** to the one you want. With the field empty, the extension follows the last message and says so in the prompt, but a model can still be pulled by a card or World Info written in another language.

**Suggestions repeat or narrate what the character does.** Raise the number of recent messages, add the offending phrasing to the glossary, or use a stronger flavor setting. The restriction block lives in the template and you can tighten it.

**The scene state looks wrong.** Tap ◐ to refresh it, or turn **Track scene state** off.

**Embedded mode shows `<choice>` tags in the message.** Your SillyTavern cannot redraw the message. Turn the mode off.

**The suggestion prompt seems to include chat history twice.** SillyTavern attaches its own context to a silent generation. The budget governs only the block the extension adds.

## Development

No build step and no runtime dependencies. The pure modules (`store.js`, `prompt.js`, `parser.js`, `scene.js`) run under Node.

```
node --test
```

The suite covers the parser (53 fixtures: valid and truncated JSON, tags, numbered and bulleted lists, loose text, reasoning blocks, code fences, duplicates, long items, empty input, Portuguese, English and Japanese, mixed formats), the v1 to v2 migration, per-swipe storage, the prompt (with a snapshot in `tests/snapshots/prompt.txt`) and the scene state. To refresh the snapshot after an intended prompt change, run `UPDATE_SNAPSHOT=1 node --test`.

## Known limitations

- SillyTavern gives no way to cancel a silent generation, so a cancelled request still finishes on the server and its result is dropped.
- Token counts are an estimate (characters divided by 3.6).
- World Info is read only if your SillyTavern exposes the API for it.
- The flavor is stored per set, not per chip.

## License

[AGPL-3.0](LICENSE), the same license as SillyTavern.

## Credits

Built from ideas in [SillyTavern-Choices](https://github.com/RPFiend/SillyTavern-Choices), [Sillytavern-CYOA](https://github.com/vitorfdl/Sillytavern-CYOA) and the Roadway extension. No code was copied from them.
