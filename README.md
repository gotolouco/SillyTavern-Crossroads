# SillyTavern-Crossroads

A SillyTavern extension that suggests what to do next. After each AI reply, Crossroads asks your connected LLM for a few possible next actions or lines and shows them as buttons above the input box. Click one and it is sent as your message.

> Status: early version, not yet tested on a live SillyTavern install. Expect rough edges.

## Features

- Automatic suggestions after every AI message
- 1 to 5 suggestions, set in the settings panel
- Regenerate button (↻) for a fresh set without sending anything
- Suggestions are saved in the chat file and restored when you reload or reopen the chat
- Suggestions clear when you send a message, start a generation or swipe
- Tolerant parser: reads `<choice>...</choice>` tags, numbered lists and bulleted lists
- Editable generation prompt with a reset button
- `/choices` slash command to generate suggestions manually

## Installation

### From GitHub

1. In SillyTavern, open **Extensions → Install Extension**.
2. Paste the repository URL: `https://github.com/gotolouco/SillyTavern-Crossroads`
3. Reload SillyTavern.

The repository is private while in testing, so the installer needs access to it. If it fails, use the manual install.

### Manual

1. Copy the `SillyTavern-Crossroads` folder into `data/<your-user>/extensions/` inside your SillyTavern directory.
2. Restart SillyTavern.

## Usage

1. Chat as usual. Suggestions appear after each AI reply.
2. Click a suggestion to send it, or click ↻ to regenerate.
3. Run `/choices` to generate suggestions on demand.

## Settings

Open **Extensions** and expand **Crossroads**.

| Setting | Description |
| --- | --- |
| Ativo | Turns the extension on or off |
| Sugestões (1-5) | Number of suggestions to request |
| Prompt | Instruction sent to the LLM. `{{count}}` is replaced by the number of suggestions and `{{user}}` by your persona name |

## How it works

Crossroads uses the API you already configured in SillyTavern. It sends a quiet generation request with the prompt above, parses the reply into options and renders them as buttons. Each suggestion request costs one extra LLM call.

## Known limitations

- Suggestions are stored per message, not per swipe
- No automatic retry if a request is cancelled
- No option yet to include World Info or Author's Note in the request
- The `/choices` command and part of the interface text still use the old working name

## Files

- `manifest.json`: extension metadata
- `index.js`: logic and settings panel
- `style.css`: button bar styling

## Credits

Built from ideas in [SillyTavern-Choices](https://github.com/RPFiend/SillyTavern-Choices), [Sillytavern-CYOA](https://github.com/vitorfdl/Sillytavern-CYOA) and the Roadway extension. No code was copied from them.

## License

No license chosen yet.
