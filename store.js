// Armazenamento de sugestões em message.extra.crossroads (schema v2, por swipe).
// Módulo puro: sem dependência de globais do SillyTavern, testável com node --test.

export const SCHEMA_VERSION = 2;

/** Chave do swipe: sempre string, sempre vinda de message.swipe_id (nunca da posição no chat). */
export const swipeKey = (swipeId) => String(swipeId ?? 0);

const emptyState = () => ({ v: SCHEMA_VERSION, bySwipe: {}, scene: null });

function legacySet(items) {
    const s = items.filter(x => typeof x === 'string' && x.trim());
    return { s, flavor: 'mixed', ts: Date.now() };
}

/**
 * Migra extra legado para v2. Aceita extra.crossroads como array simples (v1 do spec)
 * e extra.choices (formato gravado pelas versões 1.0/1.1). Retorna true se alterou algo.
 */
export function migrateExtra(extra) {
    if (!extra || typeof extra !== 'object') return false;
    let changed = false;

    if (Array.isArray(extra.crossroads)) {
        const items = extra.crossroads;
        extra.crossroads = emptyState();
        extra.crossroads.bySwipe['0'] = legacySet(items);
        changed = true;
    }

    if (Array.isArray(extra.choices)) {
        extra.crossroads ??= emptyState();
        // não sobrescreve um set v2 já existente no swipe 0
        extra.crossroads.bySwipe['0'] ??= legacySet(extra.choices);
        delete extra.choices;
        changed = true;
    }

    const cur = extra.crossroads;
    if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
        if (cur.v !== SCHEMA_VERSION || typeof cur.bySwipe !== 'object' || !cur.bySwipe) {
            cur.v = SCHEMA_VERSION;
            cur.bySwipe = (cur.bySwipe && typeof cur.bySwipe === 'object') ? cur.bySwipe : {};
            cur.scene ??= null;
            changed = true;
        }
    }
    return changed;
}

/**
 * Cria o acesso aos sets.
 * @param {{getChat: () => any[], save?: () => any}} deps
 */
export function createStore({ getChat, save }) {
    const persist = () => {
        try {
            Promise.resolve(save?.()).catch(err => console.warn('[Crossroads] falha ao salvar o chat', err));
        } catch (err) {
            console.warn('[Crossroads] falha ao salvar o chat', err);
        }
    };

    const message = (id) => {
        const chat = getChat();
        return Number.isInteger(id) ? chat?.[id] : undefined;
    };

    /** Lê o estado v2 da mensagem, migrando e gravando de volta na primeira leitura. */
    function state(m, create = false) {
        if (!m) return null;
        if (m.extra && migrateExtra(m.extra)) persist();
        if (!m.extra?.crossroads) {
            if (!create) return null;
            m.extra ??= {};
            m.extra.crossroads = emptyState();
        }
        return m.extra.crossroads;
    }

    function getSet(messageId, swipeId) {
        const st = state(message(messageId));
        return st?.bySwipe[swipeKey(swipeId)] ?? null;
    }

    function setSet(messageId, swipeId, data) {
        const st = state(message(messageId), true);
        if (!st) return null;
        const entry = {
            s: Array.isArray(data?.s) ? data.s.slice() : [],
            flavor: data?.flavor ?? 'mixed',
            ts: data?.ts ?? Date.now(),
        };
        st.bySwipe[swipeKey(swipeId)] = entry;
        persist();
        return entry;
    }

    function invalidateSwipe(messageId, swipeId) {
        const st = state(message(messageId));
        const key = swipeKey(swipeId);
        if (!st || !(key in st.bySwipe)) return false;
        delete st.bySwipe[key];
        persist();
        return true;
    }

    /** Remove sets de swipes que não existem mais e o container vazio. Retorna true se alterou. */
    function gcMessage(messageId) {
        const m = message(messageId);
        const st = state(m);
        if (!st) return false;
        let changed = false;
        const count = Array.isArray(m.swipes) ? m.swipes.length : 1;
        for (const key of Object.keys(st.bySwipe)) {
            const n = Number(key);
            if (!Number.isInteger(n) || n < 0 || n >= count) {
                delete st.bySwipe[key];
                changed = true;
            }
        }
        if (!Object.keys(st.bySwipe).length && !st.scene) {
            delete m.extra.crossroads;
            changed = true;
        }
        if (changed) persist();
        return changed;
    }

    /** MESSAGE_DELETED não informa qual mensagem sumiu: varre o chat inteiro. */
    function gcAll() {
        const chat = getChat() ?? [];
        let changed = false;
        for (let i = 0; i < chat.length; i++) changed = gcMessage(i) || changed;
        return changed;
    }

    function getScene(messageId) {
        return state(message(messageId))?.scene ?? null;
    }

    function setScene(messageId, scene) {
        const st = state(message(messageId), true);
        if (!st) return null;
        st.scene = scene;
        persist();
        return scene;
    }

    /** Cena mais recente do chat (a última mensagem que tiver uma). */
    function latestScene() {
        const chat = getChat() ?? [];
        for (let i = chat.length - 1; i >= 0; i--) {
            const scene = getScene(i);
            if (scene) return { scene, messageId: i };
        }
        return null;
    }

    return { getSet, setSet, invalidateSwipe, gcMessage, gcAll, getScene, setScene, latestScene };
}
