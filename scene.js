// Estado de cena: local, hora, presentes, roupa/posição e fios narrativos abertos.
// Módulo puro (sem globais do SillyTavern): testável com node --test.

import { extractJson, stripNoise } from './parser.js';

/** A cena é considerada desatualizada depois deste número de mensagens. */
export const SCENE_EVERY = 6;

const FIELD_MAX = 200;
const ITEM_MAX = 80;
const LIST_MAX = 8;

const clip = (v, n = FIELD_MAX) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

function list(v, sep) {
    const raw = Array.isArray(v) ? v : (typeof v === 'string' && v.trim() ? v.split(sep) : []);
    return raw.map(x => clip(x, ITEM_MAX)).filter(Boolean).slice(0, LIST_MAX);
}

/** Lê o JSON da resposta e normaliza. Devolve null se não houver nada aproveitável. */
export function parseScene(raw, at = 0) {
    const v = extractJson(stripNoise(raw));
    if (!v || Array.isArray(v) || typeof v !== 'object') return null;
    const scene = {
        local: clip(v.local ?? v.location),
        hora: clip(v.hora ?? v.time),
        presentes: list(v.presentes ?? v.present, /[,;]/),
        estado: clip(v.estado ?? v.state),
        fios: list(v.fios ?? v.threads, /[;\n]/),
        at,
    };
    const empty = !scene.local && !scene.hora && !scene.presentes.length && !scene.estado && !scene.fios.length;
    return empty ? null : scene;
}

/** Texto que entra em {{scene}}. Vazio quando não há cena. */
export function sceneToText(scene) {
    if (!scene) return '';
    return [
        ['Local', scene.local],
        ['Hora', scene.hora],
        ['Presentes', scene.presentes?.join(', ')],
        ['Roupa e posição', scene.estado],
        ['Fios abertos', scene.fios?.join('; ')],
    ].filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n');
}

export const sceneAge = (scene, chatLength) => (scene ? Math.max(0, chatLength - (scene.at ?? 0)) : Infinity);

export const isSceneStale = (scene, chatLength, every = SCENE_EVERY) => sceneAge(scene, chatLength) >= every;

const escapeMacros = (s) => String(s ?? '').replaceAll('{{', '{​{');

/** Prompt curto, só para o estado de cena. A saída esperada é um JSON pequeno. */
export function buildScenePrompt({ names = {}, previous = null, recent = [] } = {}) {
    const user = names.user || 'User';
    const char = names.char || 'Char';
    const before = sceneToText(previous) || '(nenhum)';
    const chat = recent
        .filter(m => m && String(m.text ?? '').trim())
        .map(m => `${m.name ?? '?'}: ${String(m.text).trim().slice(0, 600)}`)
        .join('\n');
    return `[Pare a história. Atualize o estado da cena entre ${user} e ${char}, usando apenas o que está na conversa.

Estado anterior:
${before}

Conversa recente:
${escapeMacros(chat) || '(vazia)'}

Responda SOMENTE com JSON, sem texto fora dele, neste formato:
{"local":"","hora":"","presentes":[],"estado":"","fios":[]}
- local e hora: poucas palavras.
- presentes: nomes de quem está na cena.
- estado: roupa e posição de cada presente, numa frase curta.
- fios: até 4 pendências ou promessas narrativas ainda abertas, cada uma em poucas palavras.
- Máximo 15 palavras por campo. Não invente nada que não esteja na conversa.]`;
}
