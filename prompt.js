// Motor de prompt do Crossroads. Módulo puro (sem globais do SillyTavern): testável com node --test.

export const FLAVORS = Object.freeze({
    action: 'ação física direta',
    dialogue: 'fala',
    bold: 'ousado e proativo',
    cautious: 'cauteloso e observador',
    playful: 'brincalhão',
    tender: 'carinhoso',
    teasing: 'provocador',
});
export const FLAVOR_NAMES = Object.freeze(Object.keys(FLAVORS));
export const DEFAULT_FLAVORS = Object.freeze(['action', 'dialogue', 'bold', 'cautious', 'playful', 'tender']);

export const EXPLICITNESS = Object.freeze({
    sfw: 'Mantenha tudo não sexual. Afeto e flerte leve são aceitáveis; nada explícito nem sugestivo demais.',
    fade: 'Romance e sensualidade são aceitáveis. Insinue e corte antes de qualquer ato sexual explícito.',
    explicit: 'Conteúdo sexual explícito é permitido, apenas entre personagens adultos, sempre respeitando os limites listados.',
});

export const PACE = Object.freeze({
    hold: 'Mantenha o ritmo atual da cena: aprofunde o momento, sem escalar nem pular etapas.',
    advance: 'Faça a cena avançar: cada opção leva a história ou a intimidade um passo adiante.',
});

// Bloco de restrições: texto literal exigido pelo projeto.
export const CONSTRAINTS = `- Escreva SOMENTE a próxima ação ou fala de {{user}}. Nunca narre a reação de {{char}}.
- 8 a 25 palavras. No máximo 2 frases. Presente do indicativo. 1ª pessoa ou 3ª impessoal.
- Nada de resumo do que já aconteceu. Nada de "O que você faz?". Nada de emoji.
- Proibido clichê corporal ("um arrepio percorreu a espinha"), advérbio de intensidade vazio e adjetivo empilhado.
- Use apenas nomes, objetos e lugares já presentes no contexto. Não invente personagem, item nem nome próprio.
- Escreva no idioma da última mensagem.
- Uma sugestão por linha. Sem numeração, sem marcadores, sem comentário fora das sugestões.`;

export const DEFAULT_TEMPLATE = `[Pare a história. Você é o assistente de direção de {{user}} num roleplay com {{char}}.
{{countRule}}

## Persona de {{user}}
{{persona}}

## Personagem {{char}}
{{card}}

## Mundo
{{worldInfo}}

## Cena
{{scene}}

## Conversa recente
{{recentChat}}

## Última mensagem de {{char}}
{{lastMessage}}

## Direção
- Sabor: {{flavor}} (use o sabor só no tom; nunca escreva o nome do sabor, rótulos nem markdown)
- Explicitude: {{explicitness}}
- Ritmo: {{pace}}
- Idioma: {{language}}
- Kinks permitidos: {{kinks}}
- Limites (nunca sugerir): {{limits}}
- Glossário: {{glossary}}
- Evite repetir: {{avoid}}

## Restrições
${CONSTRAINTS}]`;

// Templates padrão de versões anteriores: quem não editou é atualizado sozinho.
export const PREVIOUS_TEMPLATES = Object.freeze([
    "[Pare a história. Você é o assistente de direção de {{user}} num roleplay com {{char}}.\n{{countRule}}\n\n## Persona de {{user}}\n{{persona}}\n\n## Personagem {{char}}\n{{card}}\n\n## Mundo\n{{worldInfo}}\n\n## Cena\n{{scene}}\n\n## Conversa recente\n{{recentChat}}\n\n## Última mensagem de {{char}}\n{{lastMessage}}\n\n## Direção\n- Sabor: {{flavor}} (use o sabor só no tom; nunca escreva o nome do sabor, rótulos nem markdown)\n- Explicitude: {{explicitness}}\n- Ritmo: {{pace}}\n- Kinks permitidos: {{kinks}}\n- Limites (nunca sugerir): {{limits}}\n- Glossário: {{glossary}}\n- Evite repetir: {{avoid}}\n\n## Restrições\n- Escreva SOMENTE a próxima ação ou fala de {{user}}. Nunca narre a reação de {{char}}.\n- 8 a 25 palavras. No máximo 2 frases. Presente do indicativo. 1ª pessoa ou 3ª impessoal.\n- Nada de resumo do que já aconteceu. Nada de \"O que você faz?\". Nada de emoji.\n- Proibido clichê corporal (\"um arrepio percorreu a espinha\"), advérbio de intensidade vazio e adjetivo empilhado.\n- Use apenas nomes, objetos e lugares já presentes no contexto. Não invente personagem, item nem nome próprio.\n- Escreva no idioma da última mensagem.\n- Uma sugestão por linha. Sem numeração, sem marcadores, sem comentário fora das sugestões.]",
    "[Pare a história. Você é o assistente de direção de {{user}} num roleplay com {{char}}.\n{{countRule}}\n\n## Persona de {{user}}\n{{persona}}\n\n## Personagem {{char}}\n{{card}}\n\n## Mundo\n{{worldInfo}}\n\n## Cena\n{{scene}}\n\n## Conversa recente\n{{recentChat}}\n\n## Última mensagem de {{char}}\n{{lastMessage}}\n\n## Direção\n- Sabor: {{flavor}}\n- Explicitude: {{explicitness}}\n- Ritmo: {{pace}}\n- Kinks permitidos: {{kinks}}\n- Limites (nunca sugerir): {{limits}}\n- Glossário: {{glossary}}\n- Evite repetir: {{avoid}}\n\n## Restrições\n- Escreva SOMENTE a próxima ação ou fala de {{user}}. Nunca narre a reação de {{char}}.\n- 8 a 25 palavras. No máximo 2 frases. Presente do indicativo. 1ª pessoa ou 3ª impessoal.\n- Nada de resumo do que já aconteceu. Nada de \"O que você faz?\". Nada de emoji.\n- Proibido clichê corporal (\"um arrepio percorreu a espinha\"), advérbio de intensidade vazio e adjetivo empilhado.\n- Use apenas nomes, objetos e lugares já presentes no contexto. Não invente personagem, item nem nome próprio.\n- Escreva no idioma da última mensagem.\n- Uma sugestão por linha. Sem numeração, sem marcadores, sem comentário fora das sugestões.]",
]);

const LANG_WORDS = {
    português: 'não você uma está ela ele mas para com os as do da na um em eu isso nós tem muito'.split(' '),
    english: 'the and you her his she he was with that this for are not have what your it is to of'.split(' '),
    español: 'el los las una pero con por yo tú ella es muy qué eso nos tiene como esto del'.split(' '),
};

/** Idioma provável do texto (português, english, español) ou null se não houver margem clara. */
export function detectLanguage(text) {
    const words = String(text ?? '').toLowerCase().match(/\p{L}+/gu) ?? [];
    if (words.length < 4) return null;
    const scores = Object.entries(LANG_WORDS)
        .map(([lang, list]) => [lang, words.filter(w => list.includes(w)).length])
        .sort((a, b) => b[1] - a[1]);
    const [best, second] = scores;
    return best[1] >= 2 && best[1] >= second[1] * 1.5 ? best[0] : null;
}

/** Instrução de idioma: o escolhido pelo usuário ou o da última mensagem, mesmo com contexto em outra língua. */
export function languageText(language, lastMessage) {
    const chosen = String(language ?? '').trim();
    if (chosen && chosen.toLowerCase() !== 'auto') {
        return `escreva SOMENTE em ${chosen}, mesmo que o contexto esteja em outro idioma`;
    }
    const detected = detectLanguage(lastMessage);
    const same = 'o mesmo da última mensagem de {{char}}, mesmo que o resto do contexto esteja em outro idioma';
    return detected ? `${same} (${detected})` : same;
}

const NONE = '(nenhum)';
const MAX_MESSAGE_CHARS = 700;
const MAX_AVOID_ITEMS = 12;

/** Estimativa conservadora (PT/EN) quando não há contador de tokens real. */
export const estimateTokens = (s) => Math.ceil(String(s ?? '').length / 3.6);

/** Texto vindo do chat nunca pode virar macro: quebra "{{" com um zero-width. */
const escapeMacros = (s) => String(s ?? '').replaceAll('{{', '{​{');

const clip = (s, n) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

/** Regra de contagem; muda com count > 4 e com o modo embutido. */
export function countRule(count, embedded = false) {
    const n = Math.min(5, Math.max(1, Math.trunc(Number(count)) || 3));
    if (embedded) {
        return `Ao final da sua resposta de personagem, depois de uma linha em branco, escreva exatamente ${n} sugestão(ões) para {{user}}, cada uma dentro de <choice></choice>.`;
    }
    if (n > 4) {
        return `Escreva exatamente ${n} sugestões, todas bem curtas (8 a 15 palavras) e bem diferentes entre si. Não pare antes de completar ${n}.`;
    }
    return `Escreva exatamente ${n} sugestão(ões).`;
}

export function flavorText(flavor, activeFlavors = DEFAULT_FLAVORS) {
    if (flavor && flavor !== 'mixed' && FLAVORS[flavor]) {
        return `todas as sugestões no sabor "${FLAVORS[flavor]}"`;
    }
    const active = activeFlavors.filter(f => FLAVORS[f]).map(f => FLAVORS[f]);
    const list = active.length ? active : Object.values(FLAVORS);
    return `variado: cada sugestão com um sabor diferente entre ${list.join(', ')}`;
}

function avoidText(avoid) {
    const items = (avoid?.items ?? []).slice(-MAX_AVOID_ITEMS).map(s => `"${s}"`);
    const verbs = (avoid?.verbs ?? []).slice(-15);
    const parts = [];
    if (items.length) parts.push(`não repita nem parafraseie ${items.join(' | ')}`);
    if (verbs.length) parts.push(`evite abrir com os verbos ${verbs.join(', ')}`);
    return parts.length ? parts.join('; ') : '(nada ainda)';
}

function fill(template, values) {
    return template.replace(/\{\{(\w+)\}\}/g, (m, key) => (key in values ? values[key] : m));
}

/** Corta 25%; abaixo de 40 caracteres descarta. keep='head' mantém o começo, 'tail' mantém o fim. */
function shrink(text, keep = 'head') {
    const n = Math.floor(text.length * 0.75);
    if (n < 40) return '';
    return keep === 'tail' ? text.slice(text.length - n) : text.slice(0, n);
}

/**
 * Monta o prompt de sugestão.
 *
 * `budget` vale para os blocos de contexto (persona, cartão, mundo, cena, conversa, última
 * mensagem), não para o esqueleto do template. Trima do mais antigo para o mais novo:
 * conversa (mensagem mais velha primeiro), mundo, persona, cartão, cena, última mensagem.
 *
 * @returns {{prompt: string, tokens: number, budget: number, dropped: object}}
 */
export function buildPrompt(context) {
    const {
        template = DEFAULT_TEMPLATE,
        names = {},
        persona = '',
        card = '',
        worldInfo = '',
        authorsNote = '',
        scene = '',
        lastMessage = '',
        recent = [],
        limits = [],
        kinks = [],
        glossary = '',
        language = '',
        explicitness = 'fade',
        pace = 'hold',
        count = 3,
        flavor = 'mixed',
        flavors = DEFAULT_FLAVORS,
        avoid = {},
        budget = 800,
        maxContext = 0,
        embedded = false,
        countTokens = estimateTokens,
        substitute = null,
    } = context;

    const user = names.user || 'User';
    const char = names.char || 'Char';

    const parts = {
        persona: String(persona).trim(),
        card: String(card).trim(),
        worldInfo: [String(worldInfo).trim(), authorsNote ? `Nota do autor: ${String(authorsNote).trim()}` : '']
            .filter(Boolean).join('\n\n'),
        scene: String(scene).trim(),
        lastMessage: clip(String(lastMessage).trim(), MAX_MESSAGE_CHARS * 2),
        recent: recent
            .filter(m => m && String(m.text ?? '').trim())
            .map(m => ({ name: String(m.name ?? '?'), text: clip(String(m.text).trim(), MAX_MESSAGE_CHARS) })),
    };

    const contextText = () => [
        parts.persona, parts.card, parts.worldInfo, parts.scene, parts.lastMessage,
        ...parts.recent.map(m => `${m.name}: ${m.text}`),
    ].join('\n');

    const effective = maxContext > 0 ? Math.min(budget, Math.floor(maxContext * 0.5)) : budget;
    const dropped = { recent: 0, worldInfo: 0, persona: 0, card: 0, scene: 0, lastMessage: 0 };

    const guard = (key, keep) => {
        const before = parts[key].length;
        parts[key] = shrink(parts[key], keep);
        if (parts[key].length < before) dropped[key]++;
    };

    let tokens = countTokens(contextText());
    while (tokens > effective) {
        if (parts.recent.length) { parts.recent.shift(); dropped.recent++; }
        else if (parts.worldInfo) guard('worldInfo', 'head');
        else if (parts.persona) guard('persona', 'head');
        else if (parts.card) guard('card', 'head');
        else if (parts.scene) guard('scene', 'head');
        else if (parts.lastMessage) guard('lastMessage', 'tail');
        else break;
        tokens = countTokens(contextText());
    }

    const list = (arr, empty) => {
        const items = arr.map(s => String(s).trim()).filter(Boolean);
        return items.length ? items.join('; ') : empty;
    };

    const values = {
        char: escapeMacros(char),
        user: escapeMacros(user),
        persona: parts.persona || NONE,
        card: parts.card || NONE,
        worldInfo: parts.worldInfo || NONE,
        scene: escapeMacros(parts.scene) || NONE,
        lastMessage: escapeMacros(parts.lastMessage) || NONE,
        recentChat: parts.recent.length
            ? escapeMacros(parts.recent.map(m => `${m.name}: ${m.text}`).join('\n'))
            : '(início da conversa)',
        limits: list(limits, 'nenhum além do bom senso'),
        kinks: list(kinks, 'nenhum específico'),
        glossary: String(glossary).trim() || NONE,
        explicitness: EXPLICITNESS[explicitness] ?? EXPLICITNESS.fade,
        pace: PACE[pace] ?? PACE.hold,
        language: languageText(language, lastMessage),
        count: String(count),
        flavor: flavorText(flavor, flavors),
        avoid: escapeMacros(avoidText(avoid)),
        countRule: countRule(count, embedded),
    };

    // {{user}} e {{char}} dentro de countRule e das restrições são resolvidos aqui também
    let prompt = fill(template, values);
    prompt = fill(prompt, { user: values.user, char: values.char });
    if (typeof substitute === 'function') prompt = substitute(prompt);
    return { prompt, tokens, budget: effective, dropped };
}

/**
 * Instrução curta para o modo embutido: a própria IA do chat anexa as sugestões
 * ao fim da resposta, dentro de tags <choice>.
 */
export function buildEmbeddedInstruction(context) {
    const { names = {}, count = 3, explicitness = 'fade', pace = 'hold', limits = [], kinks = [], flavor = 'mixed', flavors = DEFAULT_FLAVORS } = context;
    const lim = limits.map(s => String(s).trim()).filter(Boolean);
    const kk = kinks.map(s => String(s).trim()).filter(Boolean);
    const text = [
        `[${countRule(count, true)}`,
        `Sabor: ${flavorText(flavor, flavors)}. ${EXPLICITNESS[explicitness] ?? EXPLICITNESS.fade} ${PACE[pace] ?? PACE.hold}`,
        kk.length ? `Kinks permitidos: ${kk.join('; ')}.` : '',
        lim.length ? `Limites (nunca sugerir): ${lim.join('; ')}.` : '',
        'Restrições das sugestões:',
        `${CONSTRAINTS.replace(/- Uma sugestão por linha\..*$/m, '- Cada sugestão dentro da sua tag <choice>, sem numeração nem marcadores.')}]`,
    ].filter(Boolean).join('\n');
    return fill(text, { user: names.user || 'User', char: names.char || 'Char' });
}
