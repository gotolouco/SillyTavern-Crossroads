import { createStore } from './store.js';
import { buildPrompt, buildEmbeddedInstruction, DEFAULT_TEMPLATE, DEFAULT_FLAVORS, FLAVOR_NAMES, PREVIOUS_TEMPLATES } from './prompt.js';
import { parseSuggestions, parseTagged, leadVerbs, similarity } from './parser.js';
import { SCENE_EVERY, buildScenePrompt, isSceneStale, parseScene, sceneToText } from './scene.js';

(() => {
    const MODULE = 'crossroads';
    const LEGACY_MODULE = 'choices'; // chave das versões 1.0/1.1
    // prompt das versões 1.0/1.1; só serve para saber se o usuário o personalizou
    const LEGACY_PROMPT =
        '[Pause the story. Write {{count}} distinct next actions or lines for {{user}}, ' +
        "in {{user}}'s voice, first person, 1-2 sentences each, different in tone " +
        '(bold, cautious, playful, etc). Do not continue the story. ' +
        'Output only the options, one per tag: <choice>option</choice>]';
    const DEFAULTS = Object.freeze({
        enabled: true,
        count: 3,
        template: DEFAULT_TEMPLATE,
        budget: 800,
        depth: 6,
        flavors: [...DEFAULT_FLAVORS],
        flavor: 'mixed',
        // padrões conservadores: cortar antes do explícito, manter o ritmo
        explicitness: 'fade',
        pace: 'hold',
        kinks: [],
        limits: [],
        glossary: '',
        language: '',
        includeWI: true,
        includeAN: true,
        useJsonSchema: false,
        manual: false,
        embedded: false,
        scene: true,
    });

    const ctx = () => SillyTavern.getContext();

    // Request em voo: { id, cancelled, chatId }. Só existe um por vez.
    let current = null;
    let reqSeq = 0;
    // true enquanto a própria extensão gera: seus eventos não podem disparar nova geração
    let own = false;
    let swipeTimer = null;

    const store = createStore({ getChat: () => ctx().chat, save: () => ctx().saveChat() });
    const lastIndex = () => ctx().chat.length - 1;
    // swipe_id vem da mensagem, nunca da posição no array
    const swipeOf = (m) => m?.swipe_id ?? 0;
    const chatId = () => ctx().getCurrentChatId?.() ?? null;
    const isAiMessage = (m) => Boolean(m) && !m.is_user && !m.is_system;
    const plainText = (t) => String(t ?? '').replace(/<[^>]+>/g, '').trim();
    const union = (a, b) => [...new Set([...a, ...b].map(x => String(x).trim()).filter(Boolean))];

    // O SillyTavern não expõe cancelamento da geração silenciosa:
    // o cancelamento é lógico (o resultado é descartado e nenhuma nova tentativa sai).
    function abortCurrent() {
        clearTimeout(swipeTimer);
        swipeTimer = null;
        if (current) {
            current.cancelled = true;
            current = null;
        }
    }

    function settings() {
        const { extensionSettings } = ctx();
        if (!extensionSettings[MODULE] && extensionSettings[LEGACY_MODULE]) {
            // migração: copia as configurações antigas; a chave antiga fica intocada
            extensionSettings[MODULE] = structuredClone(extensionSettings[LEGACY_MODULE]);
        }
        const s = (extensionSettings[MODULE] ??= {});
        if (typeof s.prompt === 'string') {
            // migração: prompt personalizado da v1.x vira template; o padrão antigo é descartado
            if (s.prompt !== LEGACY_PROMPT && !s.template) s.template = s.prompt;
            delete s.prompt;
        }
        for (const k of Object.keys(DEFAULTS)) {
            if (!(k in s)) s[k] = structuredClone(DEFAULTS[k]);
        }
        // template padrão de versão anterior (não editado): troca pelo atual
        if (PREVIOUS_TEMPLATES.includes(s.template)) s.template = DEFAULT_TEMPLATE;
        return s;
    }

    // Texto do mundo ativo, se esta versão do SillyTavern expõe a API. Falhou: vazio.
    async function activeWorldInfo(mid) {
        const c = ctx();
        if (typeof c.getWorldInfoPrompt !== 'function') return '';
        try {
            const texts = c.chat.slice(0, mid + 1).filter(m => !m.is_system).map(m => m.mes).reverse();
            const r = await c.getWorldInfoPrompt(texts, c.maxContext ?? 8192, true);
            return String(r?.worldInfoString ?? [r?.worldInfoBefore, r?.worldInfoAfter].filter(Boolean).join('\n')).trim();
        } catch (err) {
            console.warn('[Crossroads] World Info indisponível', err);
            return '';
        }
    }

    // Sugestões recentes (todos os swipes das últimas mensagens, menos o set atual) para {{avoid}}.
    function suggestionHistory(mid, swipe) {
        const { chat } = ctx();
        const items = [];
        for (let i = Math.max(0, mid - 4); i <= mid; i++) {
            const n = chat[i]?.swipes?.length ?? 1;
            for (let k = 0; k < n; k++) {
                if (i === mid && k === swipe) continue;
                items.push(...(store.getSet(i, k)?.s ?? []));
            }
        }
        return items;
    }

    // Contexto do prompt de sugestão. Tudo é opcional: o que o SillyTavern não expõe vira vazio.
    async function gatherContext(s, mid) {
        const c = ctx();
        const last = c.chat[mid];
        const ch = c.characters?.[c.characterId];
        const data = ch?.data ?? ch ?? {};
        const ov = characterOverride();
        const user = c.name1 || 'User';
        const char = c.name2 || last?.name || 'Char';
        const recent = c.chat.slice(Math.max(0, mid - s.depth), mid)
            .filter(m => !m.is_system && m.mes?.trim())
            .map(m => ({ name: m.name || (m.is_user ? user : char), text: plainText(m.mes) }));
        const history = suggestionHistory(mid, swipeOf(last));
        const card = [
            data.description,
            data.personality && `Personalidade: ${data.personality}`,
            data.scenario && `Cenário: ${data.scenario}`,
        ].filter(Boolean).join('\n');
        return {
            names: { user, char },
            persona: c.powerUserSettings?.persona_description ?? '',
            card,
            worldInfo: s.includeWI ? await activeWorldInfo(mid) : '',
            authorsNote: s.includeAN ? (c.chatMetadata?.note_prompt ?? '') : '',
            lastMessage: plainText(last?.mes),
            scene: sceneToText(store.latestScene()?.scene),
            recent,
            limits: union(s.limits, ov.limits),
            kinks: union(s.kinks, ov.kinks),
            glossary: s.glossary,
            language: s.language,
            explicitness: s.explicitness,
            pace: s.pace,
            count: s.count,
            flavor: s.flavor,
            flavors: s.flavors,
            avoid: { items: history, verbs: leadVerbs(history).slice(-15) },
            budget: s.budget,
            maxContext: c.maxContext ?? 0,
        };
    }

    // ---------------------------------------------------------------- UI (mobile-first)
    const DOUBLE_TAP_MS = 350;
    const LONG_PRESS_MS = 500;
    const MOVE_CANCEL_PX = 10;

    function ensureRoot() {
        let $root = $('#crossroads-root');
        if ($root.length) return $root;
        $root = $(`
            <div id="crossroads-root" class="crossroads-root" role="toolbar" aria-label="Sugestões do Crossroads" hidden>
                <div class="crossroads-bar"></div>
                <div class="crossroads-side">
                    <button type="button" class="crossroads-reroll" aria-label="Gerar novas sugestões" title="Gerar novas sugestões">↻</button>
                    <button type="button" class="crossroads-scene" aria-label="Estado da cena desatualizado. Atualizar." title="Cena desatualizada: tocar para atualizar" hidden>◐</button>
                </div>
            </div>`);
        $root.find('.crossroads-reroll').on('click', () => enqueueGenerate());
        $root.find('.crossroads-scene').on('click', onSceneClick);
        $root.on('keydown', onToolbarKeys);
        $('#send_form').before($root);
        refreshRoving();
        return $root;
    }

    const bar = () => ensureRoot().find('.crossroads-bar');
    const setVisible = (visible) => ensureRoot().prop('hidden', !visible);

    function setBusy(busy) {
        ensureRoot().attr('aria-busy', busy ? 'true' : 'false');
        bar().prop('inert', busy);
    }

    function clearUI() {
        bar().empty().css('min-height', '');
        setBusy(false);
        setVisible(false);
    }

    function fillInput(text) {
        const ta = document.getElementById('send_textarea');
        if (!ta) return;
        ta.value = text;
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        ta.focus({ preventScroll: true });
        ta.setSelectionRange(text.length, text.length);
    }

    function sendText(text) {
        fillInput(text);
        $('#send_but').trigger('click');
        clearUI();
    }

    async function copyText(text) {
        let copied = false;
        try {
            // sem foco ou sem permissão a promessa pode nunca resolver: limita a espera
            await Promise.race([
                navigator.clipboard.writeText(text),
                new Promise((_, reject) => setTimeout(() => reject(new Error('clipboard timeout')), 800)),
            ]);
            copied = true;
        } catch {
            const tmp = document.createElement('textarea');
            tmp.value = text;
            tmp.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
            document.body.appendChild(tmp);
            tmp.select();
            try { copied = document.execCommand('copy'); } catch { copied = false; } finally { tmp.remove(); }
        }
        if (copied) {
            navigator.vibrate?.(15);
            toastr.info('Copiado', '', { timeOut: 1200, positionClass: 'toast-bottom-center' });
        } else {
            toastr.warning('Crossroads: could not copy to the clipboard.');
        }
    }

    // Toque simples preenche, toque duplo envia, segurar copia. Toque simples nunca envia.
    function bindMain($main, text) {
        let timer = null;
        let longFired = false;
        let lastTap = 0;
        let x0 = 0;
        let y0 = 0;
        const cancel = () => { clearTimeout(timer); timer = null; };
        $main
            .on('pointerdown', (e) => {
                longFired = false;
                x0 = e.originalEvent.clientX;
                y0 = e.originalEvent.clientY;
                cancel();
                timer = setTimeout(() => { longFired = true; timer = null; copyText(text); }, LONG_PRESS_MS);
            })
            .on('pointermove', (e) => {
                if (timer && Math.hypot(e.originalEvent.clientX - x0, e.originalEvent.clientY - y0) > MOVE_CANCEL_PX) cancel();
            })
            .on('pointerup pointerleave pointercancel', cancel)
            .on('contextmenu', (e) => e.preventDefault())
            .on('click', (e) => {
                if (longFired) { longFired = false; e.preventDefault(); return; }
                const now = Date.now();
                if (now - lastTap < DOUBLE_TAP_MS) {
                    lastTap = 0;
                    sendText(text);
                    return;
                }
                lastTap = now;
                fillInput(text);
            });
    }

    function buildChip(text, i) {
        const $main = $('<button type="button" class="crossroads-chip-main"></button>')
            .text(text)
            .attr('aria-label', `Preencher a caixa de texto: ${text}`)
            .attr('title', 'Toque: preencher. Toque duplo: enviar. Segure: copiar.');
        bindMain($main, text);
        const $send = $('<button type="button" class="crossroads-chip-send" aria-label="Enviar esta sugestão" title="Enviar">▶</button>')
            .on('click', () => sendText(text));
        const $edit = $('<button type="button" class="crossroads-chip-edit" aria-label="Trocar só esta sugestão" title="Trocar só esta">✎</button>')
            .on('click', () => enqueueGenerate({ chip: i }));
        return $('<div class="crossroads-chip" role="group"></div>').attr('data-index', i).append($main, $send, $edit);
    }

    /** Mostra as sugestões. Sem sugestões, sobra só o ↻ (útil no modo manual). */
    function render(list, { focusIndex = null } = {}) {
        const $b = bar().empty().css('min-height', '');
        setBusy(false);
        setVisible(settings().enabled);
        list.forEach((text, i) => $b.append(buildChip(text, i)));
        refreshRoving();
        updateSceneIndicator();
        if (focusIndex !== null) {
            ensureRoot().find(`.crossroads-chip[data-index="${focusIndex}"] .crossroads-chip-edit`)
                .attr('tabindex', '0').trigger('focus');
        }
    }

    // Carregando e erro ocupam o lugar dos chips: nada de salto de layout.
    function showLoading(count) {
        const $b = bar();
        setVisible(true);
        if ($b.children('.crossroads-chip').length) {
            $b.css('min-height', $b.outerHeight()); // chips ficam esmaecidos, altura travada
        } else {
            $b.empty();
            for (let i = 0; i < count; i++) $b.append('<div class="crossroads-skeleton" aria-hidden="true"></div>');
        }
        setBusy(true);
    }

    function renderError(message) {
        const $b = bar();
        $b.css('min-height', $b.outerHeight()).empty();
        setBusy(false);
        setVisible(true);
        $b.append($('<div class="crossroads-error" role="alert"></div>')
            .append($('<span class="crossroads-status"></span>').text(`Crossroads: ${message}`))
            .append($('<button type="button" class="crossroads-retry">Tentar de novo</button>')
                .on('click', () => enqueueGenerate())));
        refreshRoving();
    }

    function markChip(index, busy) {
        ensureRoot().find(`.crossroads-chip[data-index="${index}"]`)
            .attr('aria-busy', busy ? 'true' : 'false')
            .find('button').prop('disabled', busy);
    }

    // Teclado: um único tab stop; setas, Home e End percorrem os botões da barra.
    function refreshRoving() {
        const $root = $('#crossroads-root');
        const $all = $root.find('button');
        if (!$all.length) return;
        $all.attr('tabindex', '-1');
        $all.first().attr('tabindex', '0');
    }

    function onToolbarKeys(e) {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        const $all = ensureRoot().find('button:not(:disabled)');
        const idx = $all.index(document.activeElement);
        if (idx < 0) return;
        let next = null;
        if (step) next = (idx + step + $all.length) % $all.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = $all.length - 1;
        if (next === null) return;
        e.preventDefault();
        $all.attr('tabindex', '-1');
        $($all[next]).attr('tabindex', '0').trigger('focus');
    }

    const MAX_ATTEMPTS = 2;
    const BACKOFF_MS = [1500, 3000];
    const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

    // Suporte a response_format com JSON schema, por API. Descoberto na prática e cacheado.
    const schemaSupport = new Map();
    const schemaFor = (count) => ({
        name: 'crossroads_suggestions',
        strict: true,
        value: {
            type: 'object',
            properties: { suggestions: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: count } },
            required: ['suggestions'],
            additionalProperties: false,
        },
    });

    /** Uma chamada ao modelo mais o parser. [] se nada aproveitável; lança em erro de API. */
    async function requestSuggestions(base, mid, stale, over = {}) {
        const c = ctx();
        const s = { ...base, ...over.settings };
        const gathered = await gatherContext(s, mid);
        if (over.avoid?.length) {
            gathered.avoid = { ...gathered.avoid, items: [...gathered.avoid.items, ...over.avoid] };
        }
        if (stale()) return [];
        const { prompt } = buildPrompt({
            ...gathered,
            template: s.template,
            substitute: c.substituteParams ? (t) => c.substituteParams(t) : null,
        });

        const api = String(c.mainApi ?? 'unknown');
        if (s.useJsonSchema && typeof c.generateRaw === 'function' && schemaSupport.get(api) !== false) {
            try {
                const rawJson = await c.generateRaw({
                    prompt: `${prompt}\n\n[Responda só com JSON: {"suggestions": ["..."]}]`,
                    jsonSchema: schemaFor(s.count),
                });
                if (stale()) return [];
                const out = parseSuggestions(String(rawJson ?? ''), { count: s.count });
                if (out.method === 'json' && out.items.length) {
                    schemaSupport.set(api, true);
                    return out.items;
                }
                schemaSupport.set(api, false); // o provider ignorou o schema
            } catch (err) {
                schemaSupport.set(api, false); // sem suporte: segue pelo caminho normal, em silêncio
                console.debug('[Crossroads] JSON schema indisponível', err);
            }
        }

        // Chamada efêmera: nada é gravado no chat. Com World Info própria no prompt,
        // pede ao SillyTavern para não injetar a dele de novo (skipWIAN).
        const raw = await c.generateQuietPrompt(prompt, false, Boolean(gathered.worldInfo));
        if (stale()) return [];
        return parseSuggestions(String(raw ?? ''), { count: s.count }).items;
    }

    // Sabor diferente do atual, sorteado entre os ativos
    function otherFlavor(flavor, active) {
        const pool = active.filter(f => f !== flavor);
        const list = pool.length ? pool : active;
        return list[Math.floor(Math.random() * list.length)] ?? 'mixed';
    }

    /** Gera um set novo ou, com { chip }, troca só aquela sugestão. */
    async function enqueueGenerate({ chip = null } = {}) {
        const s = settings();
        const mid = lastIndex();
        const last = ctx().chat[mid];
        if (!s.enabled || !isAiMessage(last)) return;
        const swipe = swipeOf(last);
        const base = chip === null ? null : store.getSet(mid, swipe);
        if (chip !== null && !base?.s[chip]) return;

        // geração concorrente (manual ou automática) cancela a anterior
        abortCurrent();
        const req = { id: ++reqSeq, cancelled: false, chatId: chatId() };
        current = req;
        // a resposta só vale se chat, mensagem e swipe continuam os mesmos
        const stale = () => req.cancelled || chatId() !== req.chatId
            || ctx().chat[mid] !== last || swipeOf(last) !== swipe;

        const over = chip === null ? {} : {
            settings: { count: 1, flavor: otherFlavor(base.flavor, s.flavors) },
            avoid: base.s,
        };
        if (chip === null) showLoading(s.count);
        else markChip(chip, true);

        own = true;
        try {
            if (chip === null && s.scene) {
                await updateScene(s, mid, stale);
                if (stale()) return;
            }
            let lastError = null;
            for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
                if (attempt > 0) {
                    await sleep(BACKOFF_MS[attempt - 1]);
                    if (stale()) return;
                }
                try {
                    const items = await requestSuggestions(s, mid, stale, over);
                    if (stale()) return;
                    const fresh = chip === null
                        ? items
                        : items.filter(it => !base.s.some(o => similarity(o, it) > 0.8));
                    if (fresh.length) {
                        if (chip === null) {
                            store.setSet(mid, swipe, { s: fresh, flavor: s.flavor });
                            render(fresh);
                        } else {
                            const next = base.s.slice();
                            next[chip] = fresh[0];
                            store.setSet(mid, swipe, { s: next, flavor: base.flavor });
                            render(next, { focusIndex: chip });
                        }
                        return;
                    }
                    lastError = new Error('nenhuma sugestão válida na resposta');
                } catch (err) {
                    if (stale()) return;
                    lastError = err;
                    console.warn(`[Crossroads] tentativa ${attempt + 1}/${MAX_ATTEMPTS} falhou`, err);
                }
            }
            const message = lastError?.message ?? 'falha ao gerar';
            if (chip === null) {
                renderError(message);
            } else {
                markChip(chip, false);
                toastr.warning(`Crossroads: ${message}`);
            }
        } finally {
            // se outra geração já assumiu, ela é quem desliga o flag
            if (current === req || !current) own = false;
            if (current === req) current = null;
        }
    }

    /** Mostra o set do swipe atual da última mensagem (ou nada). */
    function restore() {
        const mid = lastIndex();
        const m = ctx().chat[mid];
        if (!isAiMessage(m)) { clearUI(); return; }
        render(store.getSet(mid, swipeOf(m))?.s ?? []);
    }

    function onSwiped(mid) {
        abortCurrent();
        const id = Number.isInteger(mid) ? mid : lastIndex();
        const m = ctx().chat[id];
        if (!m || id !== lastIndex()) return;
        const swipe = swipeOf(m);
        const set = store.getSet(id, swipe);
        render(set?.s ?? []);
        if (set?.s.length || !settings().enabled || settings().manual || !isAiMessage(m)) return;
        // swipe novo: a geração do swipe dispara GENERATION_STARTED logo depois, que cancela este timer
        // e MESSAGE_RECEIVED gera as sugestões. Swipe para um texto já pronto: gera aqui.
        swipeTimer = setTimeout(() => {
            swipeTimer = null;
            const cur = ctx().chat[id];
            if (cur === m && swipeOf(cur) === swipe && cur.mes?.trim() && !store.getSet(id, swipe)) enqueueGenerate();
        }, 600);
    }

    // ---------------------------------------------------------------- Cena
    async function updateScene(s, mid, stale, force = false) {
        const c = ctx();
        const found = store.latestScene();
        if (!force && !isSceneStale(found?.scene, c.chat.length)) return;
        if (c.chat.length < 2) return;
        const user = c.name1 || 'User';
        const char = c.name2 || 'Char';
        const recent = c.chat.slice(Math.max(0, c.chat.length - SCENE_EVERY - 1))
            .filter(m => !m.is_system && m.mes?.trim())
            .map(m => ({ name: m.name || (m.is_user ? user : char), text: plainText(m.mes) }));
        try {
            const prompt = buildScenePrompt({ names: { user, char }, previous: found?.scene ?? null, recent });
            // skipWIAN: chamada barata, sem World Info nem Author's Note
            const raw = await c.generateQuietPrompt(prompt, false, true);
            if (stale()) return;
            const scene = parseScene(raw, c.chat.length);
            if (scene) store.setScene(mid, scene);
            else if (force) toastr.warning('Crossroads: could not read the scene update.');
        } catch (err) {
            if (stale()) return;
            console.warn('[Crossroads] scene update failed', err);
            if (force) toastr.warning('Crossroads: scene update failed.');
        }
    }

    function updateSceneIndicator() {
        const found = store.latestScene();
        const stale = settings().scene && isAiMessage(ctx().chat[lastIndex()])
            && isSceneStale(found?.scene, ctx().chat.length);
        ensureRoot().find('.crossroads-scene').prop('hidden', !stale);
    }

    async function onSceneClick() {
        if (current || own) return;
        const mid = lastIndex();
        if (!isAiMessage(ctx().chat[mid])) return;
        const $btn = ensureRoot().find('.crossroads-scene').prop('disabled', true);
        own = true;
        try {
            await updateScene(settings(), mid, () => false, true);
        } finally {
            own = false;
            $btn.prop('disabled', false);
            updateSceneIndicator();
        }
    }

    // ---------------------------------------------------------------- Modo embutido (opcional)
    // A própria IA do chat anexa as sugestões, em <choice>, ao fim da resposta.
    function applyEmbedded() {
        const c = ctx();
        const s = settings();
        if (typeof c.setExtensionPrompt !== 'function') {
            if (s.embedded) {
                s.embedded = false;
                $('#crossroads_embedded').prop('checked', false);
                toastr.warning('Crossroads: embedded mode needs a newer SillyTavern.');
            }
            return;
        }
        let text = '';
        if (s.embedded && s.enabled) {
            // Kinks e limites nunca vão para o prompt do chat: o modo embutido os ignora de propósito.
            text = buildEmbeddedInstruction({
                names: { user: c.name1, char: c.name2 },
                count: s.count,
                explicitness: s.explicitness,
                pace: s.pace,
                flavor: s.flavor,
                flavors: s.flavors,
            });
        }
        c.setExtensionPrompt(MODULE, text, 1, 0); // 1 = IN_CHAT, profundidade 0
    }

    /** Tira as tags da mensagem e guarda as sugestões. Retorna true se achou algo. */
    async function handleEmbedded(mid) {
        const c = ctx();
        const m = c.chat[mid];
        if (!isAiMessage(m) || typeof c.updateMessageBlock !== 'function') return false;
        const items = parseTagged(String(m.mes ?? ''), { count: settings().count });
        if (!items.length) return false;
        const cleaned = String(m.mes).replace(/\s*<choice>[\s\S]*?(?:<\/choice>|$)/gi, '').trimEnd();
        const swipe = swipeOf(m);
        m.mes = cleaned;
        if (Array.isArray(m.swipes)) m.swipes[swipe] = cleaned;
        c.updateMessageBlock(mid, m);
        store.setSet(mid, swipe, { s: items, flavor: settings().flavor });
        if (mid === lastIndex()) render(items);
        return true;
    }

    // ---------------------------------------------------------------- Settings
    const FIELDS = [
        ['check', 'enabled', 'Enabled'],
        ['check', 'manual', 'Manual only (generate just when I tap ↻)'],
        ['check', 'scene', 'Track scene state (one extra call every 6 turns)'],
        ['check', 'embedded', 'Embedded mode: the chat AI appends the suggestions (experimental; ignores kinks and limits)'],
        ['check', 'useJsonSchema', 'Ask for JSON schema output when the API supports it'],
        ['check', 'includeWI', 'Include active World Info'],
        ['check', 'includeAN', "Include Author's Note"],
        ['number', 'count', 'Suggestions (1-5)', 1, 5, 1],
        ['number', 'depth', 'Recent messages in the prompt (2-20)', 2, 20, 1],
        ['number', 'budget', 'Context budget in tokens', 100, 4000, 50],
        ['select', 'explicitness', 'Explicitness', [['sfw', 'SFW'], ['fade', 'Fade to black'], ['explicit', 'Explicit']]],
        ['select', 'pace', 'Pace', [['hold', 'Hold the scene'], ['advance', 'Advance the scene']]],
        ['select', 'flavor', 'Flavor', [['mixed', 'Mixed'], ...FLAVOR_NAMES.map(n => [n, n])]],
        ['list', 'kinks', 'Kinks (one per line)'],
        ['list', 'limits', 'Limits: never suggest (one per line)'],
        ['text', 'glossary', 'Glossary (term = meaning)'],
        ['text', 'language', 'Output language (empty = same as the last message), e.g. Português do Brasil'],
    ];

    const toList = (text) => text.split('\n').map(x => x.trim()).filter(Boolean);
    const saveSettings = () => ctx().saveSettingsDebounced();

    function fieldHtml([type, key, label, a, b, c]) {
        const id = `crossroads_${key}`;
        if (type === 'check') {
            return `<label class="checkbox_label"><input id="${id}" type="checkbox"><span>${label}</span></label>`;
        }
        if (type === 'number') {
            return `<label>${label}<input id="${id}" type="number" min="${a}" max="${b}" step="${c}" class="text_pole"></label>`;
        }
        if (type === 'select') {
            const opts = a.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
            return `<label>${label}<select id="${id}" class="text_pole">${opts}</select></label>`;
        }
        return `<label>${label}<textarea id="${id}" class="text_pole" rows="${type === 'list' ? 3 : 2}"></textarea></label>`;
    }

    function onFieldChanged(key) {
        if (key === 'enabled') {
            if (settings().enabled) restore();
            else { abortCurrent(); clearUI(); }
        }
        if (['enabled', 'embedded', 'explicitness', 'pace', 'flavor', 'count'].includes(key)) applyEmbedded();
        if (key === 'scene') updateSceneIndicator();
    }

    function bindField([type, key, , a, b]) {
        const s = settings();
        const $el = $(`#crossroads_${key}`);
        if (type === 'check') {
            $el.prop('checked', s[key]).on('change', e => { s[key] = e.target.checked; onFieldChanged(key); saveSettings(); });
        } else if (type === 'number') {
            $el.val(s[key]).on('change', e => {
                const n = Math.min(b, Math.max(a, parseInt(e.target.value, 10) || DEFAULTS[key]));
                s[key] = n;
                e.target.value = n;
                onFieldChanged(key);
                saveSettings();
            });
        } else if (type === 'select') {
            $el.val(s[key]).on('change', e => { s[key] = e.target.value; onFieldChanged(key); saveSettings(); });
        } else if (type === 'list') {
            $el.val(s[key].join('\n')).on('input', e => { s[key] = toList(e.target.value); onFieldChanged(key); saveSettings(); });
        } else {
            $el.val(s[key]).on('input', e => { s[key] = e.target.value; saveSettings(); });
        }
    }

    // Override por personagem: character.data.extensions.crossroads = { kinks, limits }.
    // Soma-se aos globais: o personagem acrescenta limites, nunca remove os do usuário.
    function characterOverride() {
        const c = ctx();
        const o = c.characters?.[c.characterId]?.data?.extensions?.crossroads;
        return {
            kinks: Array.isArray(o?.kinks) ? o.kinks : [],
            limits: Array.isArray(o?.limits) ? o.limits : [],
        };
    }

    function loadCharacterFields() {
        const c = ctx();
        const usable = c.characterId !== undefined && c.characterId !== null && typeof c.writeExtensionField === 'function';
        const ov = characterOverride();
        $('#crossroads_char_name').text(usable ? (c.name2 ?? '') : '(no single character selected)');
        $('#crossroads_char_kinks').val(ov.kinks.join('\n')).prop('disabled', !usable);
        $('#crossroads_char_limits').val(ov.limits.join('\n')).prop('disabled', !usable);
    }

    let charSaveTimer = null;
    function saveCharacterFields() {
        clearTimeout(charSaveTimer);
        charSaveTimer = setTimeout(async () => {
            const c = ctx();
            try {
                await c.writeExtensionField(c.characterId, MODULE, {
                    kinks: toList($('#crossroads_char_kinks').val()),
                    limits: toList($('#crossroads_char_limits').val()),
                });
            } catch (err) {
                console.error('[Crossroads] could not save the character override', err);
                toastr.error('Crossroads: could not save the character settings.');
            }
        }, 600);
    }

    function setEnabled(value) {
        const s = settings();
        s.enabled = value;
        $('#crossroads_enabled').prop('checked', value);
        onFieldChanged('enabled');
        saveSettings();
    }

    function buildUI() {
        const s = settings();
        const flavorBoxes = FLAVOR_NAMES.map(n =>
            `<label class="checkbox_label"><input type="checkbox" class="crossroads-flavor" value="${n}"><span>${n}</span></label>`).join('');
        $('#extensions_settings2').append(`
            <div class="inline-drawer">
                <div class="inline-drawer-toggle inline-drawer-header">
                    <b>Crossroads</b>
                    <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
                </div>
                <div class="inline-drawer-content crossroads-settings">
                    ${FIELDS.slice(0, 7).map(fieldHtml).join('')}
                    <hr>
                    ${FIELDS.slice(7, 10).map(fieldHtml).join('')}
                    <hr>
                    ${FIELDS.slice(10, 13).map(fieldHtml).join('')}
                    <label>Active flavors</label>
                    <div class="crossroads-flavors">${flavorBoxes}</div>
                    ${FIELDS.slice(13).map(fieldHtml).join('')}
                    <hr>
                    <b>This character</b> <small id="crossroads_char_name"></small>
                    <label>Extra kinks (one per line)<textarea id="crossroads_char_kinks" class="text_pole" rows="2"></textarea></label>
                    <label>Extra limits (one per line)<textarea id="crossroads_char_limits" class="text_pole" rows="2"></textarea></label>
                    <hr>
                    <label>Prompt template<textarea id="crossroads_template" class="text_pole" rows="10"></textarea></label>
                    <div id="crossroads_reset" class="menu_button">Reset prompt</div>
                </div>
            </div>`);

        FIELDS.forEach(bindField);

        const $flavors = $('.crossroads-flavor');
        const syncFlavors = () => $flavors.each(function () { $(this).prop('checked', s.flavors.includes(this.value)); });
        syncFlavors();
        $flavors.on('change', () => {
            s.flavors = $flavors.filter(':checked').map((_, el) => el.value).get();
            if (!s.flavors.length) { s.flavors = [...DEFAULT_FLAVORS]; syncFlavors(); } // ao menos um sabor ativo
            applyEmbedded();
            saveSettings();
        });

        $('#crossroads_char_kinks, #crossroads_char_limits').on('input', saveCharacterFields);
        loadCharacterFields();

        $('#crossroads_template').val(s.template).on('input', e => { s.template = e.target.value; saveSettings(); });
        $('#crossroads_reset').on('click', () => {
            s.template = DEFAULT_TEMPLATE;
            $('#crossroads_template').val(s.template);
            saveSettings();
        });
    }

    // ---------------------------------------------------------------- Slash command
    async function runCommand(text) {
        const [cmd = 'reroll', ...rest] = text.trim().split(/\s+/).filter(Boolean);
        const arg = rest.join(' ').toLowerCase();
        switch (cmd.toLowerCase()) {
            case 'on':
            case 'off':
                setEnabled(cmd.toLowerCase() === 'on');
                break;
            case 'reroll':
                await enqueueGenerate();
                break;
            case 'flavor': {
                const name = arg === 'mix' ? 'mixed' : arg;
                if (name === 'mixed' || FLAVOR_NAMES.includes(name)) {
                    settings().flavor = name;
                    $('#crossroads_flavor').val(name);
                    applyEmbedded();
                    saveSettings();
                } else {
                    toastr.warning(`Crossroads: unknown flavor "${arg}". Use: mixed, ${FLAVOR_NAMES.join(', ')}.`);
                }
                break;
            }
            default:
                toastr.warning('Crossroads: use /crossroads on, off, reroll or flavor <name>.');
        }
    }

    function registerCommand() {
        const { SlashCommandParser, SlashCommand } = ctx();
        if (!SlashCommandParser || !SlashCommand) {
            console.warn('[Crossroads] slash command API missing; /crossroads not registered.');
            return;
        }
        SlashCommandParser.addCommandObject(SlashCommand.fromProps({
            name: 'crossroads',
            aliases: ['choices'],
            callback: async (_named, value) => { await runCommand(String(value ?? '')); return ''; },
            helpString: 'Usage: /crossroads [on|off|reroll|flavor &lt;name&gt;]. No argument rerolls.',
        }));
    }

    jQuery(() => {
        const { eventSource, event_types } = ctx();
        buildUI();
        registerCommand();
        applyEmbedded();
        eventSource.on(event_types.MESSAGE_RECEIVED, async (mid) => {
            if (own || !settings().enabled) return;
            const id = Number.isInteger(mid) ? mid : lastIndex();
            if (settings().embedded && await handleEmbedded(id)) return;
            if (!settings().manual) setTimeout(enqueueGenerate, 300);
        });
        eventSource.on(event_types.MESSAGE_SWIPED, onSwiped);
        eventSource.on(event_types.MESSAGE_DELETED, () => { abortCurrent(); store.gcAll(); restore(); });
        eventSource.on(event_types.MESSAGE_EDITED, (mid) => {
            const m = ctx().chat[mid];
            if (m) store.invalidateSwipe(mid, swipeOf(m));
            if (mid === lastIndex()) { abortCurrent(); restore(); }
        });
        if (event_types.MESSAGE_SWIPE_DELETED) {
            eventSource.on(event_types.MESSAGE_SWIPE_DELETED, () => { store.gcAll(); restore(); });
        }
        eventSource.on(event_types.CHAT_CHANGED, () => {
            abortCurrent();
            clearUI();
            loadCharacterFields();
            applyEmbedded();
            restore();
        });
        eventSource.on(event_types.MESSAGE_SENT, () => { abortCurrent(); clearUI(); });
        eventSource.on(event_types.GENERATION_STARTED, type => {
            if (type === 'quiet' || own) return;
            abortCurrent();
            clearUI();
        });
        restore();
    });
})();
