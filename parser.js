// Parser em cascata das sugestões. Módulo puro: testável com node --test.
//
// Ordem (para no primeiro passo que render pelo menos 1 item depois do pós-processamento):
//   1. JSON   2. tags <choice>   3. lista numerada   4. lista com marcadores   5. linhas

const CJK = /[぀-ヿ㐀-鿿豈-﫿가-힯]/g;
const NUM_MARK = /^\s*(?:[0-9０-９]+[.)．）:：、]|\([0-9]+\))\s*/;
const BULLET_MARK = /^\s*[-*•・●▪‣–—]\s+/;
const PREFIX = /^(?:[0-9０-９]+[.)．）:：、]|\([0-9]+\)|[-*•・●▪‣–—])\s+/;
// Rótulos que o modelo costuma colar no começo: **Cauteloso:** texto, **Cauteloso**: texto, Cauteloso: texto
const BOLD_LABEL = /^\*{1,2}[^*:\n]{1,40}:\*{1,2}\s*/;
const BOLD_LABEL_COLON_OUT = /^\*{1,2}[^*:\n]{1,40}\*{1,2}\s*:\s*/;
const FLAVOR_LABEL = /^(?:ação|acao|fala|ousado|proativo|cauteloso|observador|brincalh[ãa]o|carinhoso|provocador|action|dialogue|bold|cautious|playful|tender|teasing|sabor|flavor)\s*[:：]\s+/iu;

/** Palavras; para escritas sem espaço (japonês, chinês, coreano) estima por caracteres. */
export function countWords(text) {
    const t = String(text ?? '').trim();
    if (!t) return 0;
    const cjk = (t.match(CJK) ?? []).length;
    if (cjk > t.length * 0.3) return Math.ceil(cjk / 2);
    return (t.match(/\S+/g) ?? []).length;
}

/** Remove blocos de raciocínio (think/reasoning) e cercas de código; mantém o conteúdo das cercas. */
export function stripNoise(raw) {
    let t = String(raw ?? '');
    t = t.replace(/<(think|thinking|reasoning|thought|reflection)>[\s\S]*?<\/\1>/gi, '');
    t = t.replace(/<(think|thinking|reasoning|thought|reflection)>[\s\S]*$/i, ''); // raciocínio cortado
    t = t.replace(/^[\s\S]*<\/(?:think|thinking|reasoning)>/i, ''); // só a tag de fechamento
    t = t.replace(/```[\w-]*[ \t]*\n?([\s\S]*?)```/g, '$1');
    t = t.replace(/```[\w-]*[ \t]*\n?/g, ''); // cerca sem fechamento
    return t.trim();
}

function balancedEnd(t, start, open, close) {
    let depth = 0;
    let inStr = false;
    for (let i = start; i < t.length; i++) {
        const ch = t[i];
        if (inStr) {
            if (ch === '\\') i++;
            else if (ch === '"') inStr = false;
        } else if (ch === '"') inStr = true;
        else if (ch === open) depth++;
        else if (ch === close && --depth === 0) return i;
    }
    return -1;
}

const tryParse = (s) => {
    try {
        const v = JSON.parse(s);
        return v && typeof v === 'object' ? v : undefined;
    } catch {
        return undefined;
    }
};

/** Primeiro objeto/array JSON válido do texto, ou undefined. */
export function extractJson(text) {
    const t = String(text ?? '').trim();
    const whole = tryParse(t);
    if (whole) return whole;
    for (const [open, close] of [['{', '}'], ['[', ']']]) {
        const i = t.indexOf(open);
        if (i < 0) continue;
        const j = balancedEnd(t, i, open, close);
        if (j > i) {
            const v = tryParse(t.slice(i, j + 1));
            if (v) return v;
        }
    }
    return undefined;
}

const TEXT_KEYS = ['text', 'suggestion', 'action', 'content', 'texto', 'sugestao', 'sugestão', 's'];
const LIST_KEYS = ['suggestions', 'choices', 'options', 'actions', 'replies', 'items', 'sugestoes', 'sugestões', 'opcoes', 'opções', 's'];

function itemText(x) {
    if (typeof x === 'string') return x;
    if (x && typeof x === 'object') {
        for (const k of TEXT_KEYS) if (typeof x[k] === 'string') return x[k];
        const first = Object.values(x).find(v => typeof v === 'string');
        if (first) return first;
    }
    return '';
}

function jsonItems(v) {
    if (Array.isArray(v)) return v.map(itemText).filter(Boolean);
    if (v && typeof v === 'object') {
        for (const k of LIST_KEYS) if (Array.isArray(v[k])) return v[k].map(itemText).filter(Boolean);
        const arr = Object.values(v).find(Array.isArray);
        if (arr) return arr.map(itemText).filter(Boolean);
    }
    return [];
}

/** JSON truncado: aproveita as strings completas (seguidas de vírgula ou colchete). */
function salvageJson(t) {
    const out = [];
    for (const m of t.matchAll(/"((?:[^"\\]|\\.)*)"\s*(?=[,\]])/g)) {
        try {
            out.push(JSON.parse(`"${m[1]}"`));
        } catch {
            out.push(m[1]);
        }
    }
    return out;
}

function fromJson(t) {
    const v = extractJson(t);
    if (v) return jsonItems(v);
    if (/^\s*[[{]/.test(t) || /"(?:suggestions|choices|options)"\s*:/i.test(t)) return salvageJson(t);
    return [];
}

function fromTags(t) {
    return [...t.matchAll(/<choice>([\s\S]*?)(?=<\/choice>|<choice>|$)/gi)].map(m => m[1]);
}

function listItems(t, marker) {
    const out = [];
    let cur = null;
    for (const line of t.split('\n')) {
        if (marker.test(line)) {
            if (cur !== null) out.push(cur);
            cur = line.replace(marker, '');
        } else if (cur !== null) {
            if (line.trim()) cur += ` ${line.trim()}`;
            else { out.push(cur); cur = null; } // linha em branco encerra o item
        }
    }
    if (cur !== null) out.push(cur);
    return out;
}

function fromLines(t) {
    // JSON que não deu para aproveitar não vira "linhas"
    if (/^\s*[[{]/.test(t)) return [];
    return t.split('\n')
        .map(l => l.trim())
        .filter(l => l && !/[:：]$/.test(l) && !/^#{1,6}\s/.test(l) && !/^[-=_*#~\s]{3,}$/.test(l));
}

/** Tira prefixo numérico/marcador, aspas envolventes e espaços extras. */
export function cleanItem(s) {
    let t = String(s ?? '').replace(/<\/?choice>/gi, '').replace(/\s+/g, ' ').trim();
    for (;;) {
        const n = t.replace(PREFIX, '').replace(BOLD_LABEL, '').replace(BOLD_LABEL_COLON_OUT, '').replace(FLAVOR_LABEL, '');
        if (n === t) break;
        t = n;
    }
    const pairs = [['"', '"'], ['“', '”'], ['«', '»'], ['「', '」'], ['『', '』']];
    for (const [a, b] of pairs) {
        if (t.length >= 2 && t.startsWith(a) && t.endsWith(b) && !t.slice(1, -1).includes(a)) {
            t = t.slice(1, -1).trim();
            break;
        }
    }
    return t;
}

const norm = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();

export function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        for (let j = 1; j <= b.length; j++) {
            cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        }
        prev = cur;
    }
    return prev[b.length];
}

/** Similaridade normalizada em [0, 1] (1 = idêntico), ignorando caixa, acento e pontuação. */
export function similarity(a, b) {
    const x = norm(a).slice(0, 300);
    const y = norm(b).slice(0, 300);
    const m = Math.max(x.length, y.length);
    if (!m) return 1;
    return 1 - levenshtein(x, y) / m;
}

export function dedupe(items, threshold = 0.8) {
    const kept = [];
    for (const it of items) if (!kept.some(k => similarity(k, it) > threshold)) kept.push(it);
    return kept;
}

/** Limpa, descarta vazios e itens longos demais, tira duplicatas e corta em `count`. */
export function postprocess(items, { count = 5, maxWords = 60 } = {}) {
    const cleaned = items
        .map(cleanItem)
        .filter(s => /[\p{L}\p{N}]/u.test(s))
        .filter(s => countWords(s) <= maxWords);
    return dedupe(cleaned).slice(0, count);
}

/** Só o passo das tags <choice>: usado no modo embutido, em que a resposta é prosa com tags no fim. */
export function parseTagged(raw, opts = {}) {
    return postprocess(fromTags(stripNoise(raw)), opts);
}

const STEPS = [
    ['json', fromJson],
    ['tags', fromTags],
    ['numbered', t => listItems(t, NUM_MARK)],
    ['bullets', t => listItems(t, BULLET_MARK)],
    ['lines', fromLines],
];

/**
 * @returns {{items: string[], method: string|null}} method é o passo da cascata que funcionou.
 */
export function parseSuggestions(raw, { count = 3, maxWords = 60 } = {}) {
    const text = stripNoise(raw);
    if (!text) return { items: [], method: null };
    for (const [method, step] of STEPS) {
        const items = postprocess(step(text), { count, maxWords });
        if (items.length) return { items, method };
    }
    return { items: [], method: null };
}

const PRONOUNS = new Set(['eu', 'i', 'ele', 'ela', 'he', 'she', 'they', 'we', 'nós', 'nos', 'você', 'voce', 'you', 'me', 'me,']);

/** Palavra de abertura (o verbo, ignorando pronome) de cada sugestão, sem repetição, em ordem. */
export function leadVerbs(items) {
    const seen = new Set();
    const out = [];
    for (const s of items) {
        const words = String(s).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
        const w = words.find(x => !PRONOUNS.has(x));
        const verb = w && [...w].slice(0, 8).join('');
        if (verb && verb.length >= 2 && !seen.has(verb)) {
            seen.add(verb);
            out.push(verb);
        }
    }
    return out;
}
