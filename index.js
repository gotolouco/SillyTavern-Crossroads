(() => {
    const MODULE = 'choices';
    const DEFAULT_PROMPT =
        '[Pause the story. Write {{count}} distinct next actions or lines for {{user}}, ' +
        "in {{user}}'s voice, first person, 1-2 sentences each, different in tone " +
        '(bold, cautious, playful, etc). Do not continue the story. ' +
        'Output only the options, one per tag: <choice>option</choice>]';
    const DEFAULTS = Object.freeze({ enabled: true, count: 3, prompt: DEFAULT_PROMPT });

    let busy = false;
    const ctx = () => SillyTavern.getContext();

    function settings() {
        const { extensionSettings } = ctx();
        const s = (extensionSettings[MODULE] ??= {});
        for (const k of Object.keys(DEFAULTS)) if (!(k in s)) s[k] = DEFAULTS[k];
        return s;
    }

    function parse(text, max) {
        let out = [...text.matchAll(/<choice>([\s\S]*?)<\/choice>/gi)].map(m => m[1]);
        if (!out.length) {
            out = text.split('\n')
                .map(l => l.match(/^\s*(?:\d+[.)]|[-*•])\s+(.+)$/))
                .filter(Boolean)
                .map(m => m[1]);
        }
        return out.map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, max);
    }

    function bar() {
        let $b = $('#choices_bar');
        if (!$b.length) {
            $b = $('<div id="choices_bar"></div>');
            $('#send_form').before($b);
        }
        return $b;
    }

    function render(list) {
        const $b = bar().empty();
        if (!list.length) return;
        list.forEach(t =>
            $('<button class="choices_btn menu_button"></button>')
                .text(t).on('click', () => pick(t)).appendTo($b));
        $('<button class="choices_btn menu_button" title="Regenerar" style="flex:0 0 auto">↻</button>')
            .on('click', () => generate()).appendTo($b);
    }

    async function store(list) {
        const { chat, saveChat } = ctx();
        const m = chat[chat.length - 1];
        if (!m) return;
        if (list.length) (m.extra ??= {}).choices = list;
        else if (m.extra?.choices) delete m.extra.choices;
        else return;
        await saveChat();
    }

    function clear() {
        bar().empty();
        return store([]);
    }

    function pick(text) {
        clear();
        $('#send_textarea').val(text).trigger('input');
        $('#send_but').trigger('click');
    }

    async function generate() {
        const s = settings();
        const c = ctx();
        const last = c.chat[c.chat.length - 1];
        if (busy || !s.enabled || !last || last.is_user || last.is_system) return;

        busy = true;
        bar().empty().append('<span class="choices_status">…</span>');
        try {
            let prompt = s.prompt.replaceAll('{{count}}', String(s.count));
            if (c.substituteParams) prompt = c.substituteParams(prompt);
            const raw = await c.generateQuietPrompt(prompt, false, false);
            if (c.chat[c.chat.length - 1] !== last) { bar().empty(); return; } // chat moved on
            const list = parse(String(raw ?? ''), s.count);
            if (!list.length) {
                bar().empty();
                toastr.warning('Choices: nenhuma sugestão válida na resposta.');
                return;
            }
            await store(list);
            render(list);
        } catch (err) {
            console.error('[Choices]', err);
            bar().empty();
            toastr.error('Choices: falha ao gerar. Veja o console.');
        } finally {
            busy = false;
        }
    }

    function restore() {
        const { chat } = ctx();
        const last = chat[chat.length - 1];
        render(last && !last.is_user ? (last.extra?.choices ?? []) : []);
    }

    function buildUI() {
        const s = settings();
        $('#extensions_settings2').append(`
            <div class="inline-drawer">
                <div class="inline-drawer-toggle inline-drawer-header">
                    <b>Choices</b>
                    <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
                </div>
                <div class="inline-drawer-content">
                    <label class="checkbox_label"><input id="choices_enabled" type="checkbox"><span>Ativo</span></label>
                    <label>Sugestões (1-5)
                        <input id="choices_count" type="number" min="1" max="5" class="text_pole"></label>
                    <label>Prompt</label>
                    <textarea id="choices_prompt" class="text_pole" rows="8"></textarea>
                    <div id="choices_reset" class="menu_button">Restaurar prompt</div>
                </div>
            </div>`);
        const save = () => ctx().saveSettingsDebounced();
        $('#choices_enabled').prop('checked', s.enabled).on('change', e => {
            s.enabled = e.target.checked;
            if (!s.enabled) bar().empty();
            save();
        });
        $('#choices_count').val(s.count).on('change', e => {
            s.count = Math.min(5, Math.max(1, parseInt(e.target.value, 10) || DEFAULTS.count));
            e.target.value = s.count;
            save();
        });
        $('#choices_prompt').val(s.prompt).on('input', e => { s.prompt = e.target.value; save(); });
        $('#choices_reset').on('click', () => {
            s.prompt = DEFAULT_PROMPT;
            $('#choices_prompt').val(s.prompt);
            save();
        });
    }

    function registerCommand() {
        const { SlashCommandParser, SlashCommand } = ctx();
        if (!SlashCommandParser || !SlashCommand) {
            console.warn('[Choices] slash command API ausente; /choices não registrado.');
            return;
        }
        SlashCommandParser.addCommandObject(SlashCommand.fromProps({
            name: 'choices',
            callback: async () => { await generate(); return ''; },
            helpString: 'Gera sugestões de próxima ação.',
        }));
    }

    jQuery(() => {
        const { eventSource, event_types } = ctx();
        buildUI();
        registerCommand();
        eventSource.on(event_types.MESSAGE_RECEIVED, () => setTimeout(generate, 300));
        eventSource.on(event_types.CHAT_CHANGED, restore);
        eventSource.on(event_types.MESSAGE_SWIPED, clear);
        eventSource.on(event_types.MESSAGE_SENT, clear);
        eventSource.on(event_types.GENERATION_STARTED, type => { if (type !== 'quiet') clear(); });
        restore();
    });
})();
