// Parts of a message that the user's regex scripts hide on screen: a block removed outright
// (e.g. <thinking>) or turned into a card / code block (status panels). They aren't readable
// text, so matching and searching should ignore them. Uses SillyTavern's own regex engine, with
// the same rules it applies when drawing a message (display-only scripts, depth, allowed scopes).

let engine = null;
try {
    const [regex, utils] = await Promise.all([import('../../regex/engine.js'), import('../../../utils.js')]);
    engine = { getRegexScripts: regex.getRegexScripts, regexFromString: utils.regexFromString };
} catch (error) {
    console.warn('[st_quick_actions] Regex engine not available; hidden parts are not skipped', error);
}

const AI_OUTPUT = 2;
const USER_INPUT = 1;
// (What ST draws a narrator's message as: /sys)
const SLASH_COMMAND = 3;
// Replacements that leave no readable text: nothing, or a card / code block
const HIDING_REPLACEMENT = /^\s*(?:$|```|<!DOCTYPE|<html|<style|<script)/i;
// A script's "macros in find regex" setting, as ST's regex engine has it
const SUBSTITUTE_RAW = 1;
const SUBSTITUTE_ESCAPED = 2;
const ESCAPES = { '\n': '\\n', '\r': '\\r', '\t': '\\t', '\v': '\\v', '\f': '\\f', '\0': '\\0' };
const escapeMacro = value => (value && typeof value === 'string' ? value.replace(/[\n\r\t\v\f\0.^$*+?{}[\]\\/|()]/g, char => ESCAPES[char] ?? `\\${char}`) : value);

function appliesAt(script, depth) {
    // (A hidden message has no depth: ST runs every script on it)
    if (typeof depth !== 'number') {
        return true;
    }
    // As ST's regex engine compares them (a depth kept as text, in an imported script, counts too)
    const below = !isNaN(script.minDepth) && script.minDepth !== null && script.minDepth >= -1 && depth < script.minDepth;
    const above = !isNaN(script.maxDepth) && script.maxDepth !== null && script.maxDepth >= 0 && depth > script.maxDepth;
    return !below && !above;
}

/** The script's find regex with its macros filled in, the way ST does before running it. */
function findRegexOf(script) {
    const find = script.findRegex ?? '';
    const mode = Number(script.substituteRegex);
    if (mode !== SUBSTITUTE_RAW && mode !== SUBSTITUTE_ESCAPED) {
        return find;
    }
    try {
        const { substituteParamsExtended } = SillyTavern.getContext();
        return mode === SUBSTITUTE_RAW ? substituteParamsExtended(find) : substituteParamsExtended(find, {}, escapeMacro);
    } catch {
        // As written
        return find;
    }
}

/**
 * Ranges of `text` that the display regex scripts hide for this message.
 * @param {{ isUser: boolean, narrator?: boolean, depth?: number }} message
 * @returns {{ start: number, end: number }[]}
 */
function hiddenRanges(text, { isUser, narrator, depth }) {
    const { extensionSettings } = SillyTavern.getContext();
    if (!engine || !text || extensionSettings.disabledExtensions?.includes('regex')) {
        return [];
    }
    const placement = isUser ? USER_INPUT : narrator ? SLASH_COMMAND : AI_OUTPUT;
    const ranges = [];
    for (const script of engine.getRegexScripts({ allowedOnly: true })) {
        if (script.disabled || !script.markdownOnly || !script.placement?.includes(placement)
            || !HIDING_REPLACEMENT.test(script.replaceString ?? '') || !appliesAt(script, depth)) {
            continue;
        }
        const regex = engine.regexFromString(findRegexOf(script));
        if (!regex) {
            continue;
        }
        const global = regex.global ? regex : new RegExp(regex.source, `${regex.flags}g`);
        for (const match of text.matchAll(global)) {
            if (match[0]) {
                ranges.push({ start: match.index, end: match.index + match[0].length });
            }
            // A non-global script only replaces its first match
            if (!regex.global) {
                break;
            }
        }
    }
    return ranges;
}

/** The text with its hidden parts blanked out (offsets unchanged, line breaks kept). */
export function maskHidden(text, message) {
    let masked = text;
    for (const { start, end } of hiddenRanges(text, message)) {
        masked = masked.slice(0, start) + masked.slice(start, end).replace(/[^\n]/g, ' ') + masked.slice(end);
    }
    return masked;
}

/** What `hiddenRanges` needs to know about a chat message. */
export function messageInfo(chat, messageId) {
    const message = chat[messageId];
    // Depth as ST counts it when it draws a message: hidden messages aren't counted, and have none
    const depth = !message || message.is_system ? undefined : chat.slice(messageId + 1).filter(later => !later?.is_system).length;
    return { isUser: Boolean(message?.is_user), narrator: message?.extra?.type === 'narrator', depth };
}
