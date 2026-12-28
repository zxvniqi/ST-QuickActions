// Small helpers several features share.

// ST's regex scripts (what turns a message into what the screen shows)
let regexEngine = null;
try {
    regexEngine = await import('../../regex/engine.js');
} catch {
    // Without it previews show the text as written
}

// What ST puts in the chat on its start screen: the assistant's greeting and a row of buttons
const START_MESSAGES = Object.freeze(['assistant_message', 'welcome_prompt']);

/**
 * ST's start screen: no character, group or chat open, and nothing in the chat but ST's own start
 * messages. Things done to "the chat" there would be done to those messages, and ST loading the
 * chat again there takes the start screen away (what is left looks like a chat with the assistant).
 */
export function atStartScreen() {
    const context = SillyTavern.getContext();
    return context.characterId === undefined && !context.groupId && context.getCurrentChatId() === undefined
        && (context.chat ?? []).every(message => START_MESSAGES.includes(message?.extra?.type));
}

/**
 * A reply being written. ST shows its stop button only then (by its display; a theme that places
 * the button fixed leaves it no offsetParent, so that is not looked at).
 */
export function isGenerating() {
    const stop = document.getElementById('mes_stop');
    return Boolean(stop) && getComputedStyle(stop).display !== 'none';
}

/**
 * A message drawn again announced as updated, so screen renderers (Tavern Helper) draw their
 * panels again. ST's translator takes that for an edit: in manual mode it drops the translation,
 * in automatic mode it translates anew (over a translation corrected by hand). The text didn't
 * change here, so the translation is put back as it was.
 */
export async function announceUpdated(id) {
    const context = SillyTavern.getContext();
    const message = context.chat[id];
    const text = message?.mes;
    const translation = message?.extra?.display_text;
    await context.eventSource.emit(context.eventTypes.MESSAGE_UPDATED, id);
    if (translation && context.chat[id] === message && message.mes === text && message.extra?.display_text !== translation) {
        (message.extra ??= {}).display_text = translation;
        syncShownSwipe(message);
        context.updateMessageBlock(id, message);
        await context.saveChat();
    }
}

/**
 * A message changed in place (its text, its translation): the copy ST keeps of the reply on
 * show, among the message's swipes, follows. ST takes the message from that copy again when it
 * comes back to the reply without having left it by a swipe (a new reply stopped or failed, or
 * another swipe deleted): left as it was, the change would be undone then.
 */
export function syncShownSwipe(message) {
    if (!message || !Array.isArray(message.swipes)) {
        return;
    }
    // (No reply marked as the one on show: the first is, as ST takes it)
    const shown = typeof message.swipe_id === 'number' ? message.swipe_id : 0;
    // (No such reply yet: one being written, which ST puts among the swipes itself)
    if (typeof message.swipes[shown] !== 'string') {
        return;
    }
    message.swipes[shown] = message.mes;
    // No copy kept of the reply's other data (an old or imported chat): ST would make an empty
    // one when it comes back to the reply, and take the message's from that
    if (!Array.isArray(message.swipe_info)) {
        message.swipe_info = message.swipes.map(() => ({ send_date: message.send_date, gen_started: undefined, gen_finished: undefined, extra: {} }));
    }
    if (!message.swipe_info[shown] || typeof message.swipe_info[shown] !== 'object') {
        message.swipe_info[shown] = { send_date: message.send_date, gen_started: message.gen_started, gen_finished: message.gen_finished };
    }
    message.swipe_info[shown].extra = structuredClone(message.extra ?? {});
}

/** The name, or the name with (2), (3)... while `taken` says another has it already. */
export function freeName(name, taken) {
    let result = name;
    for (let n = 2; taken(result); n++) {
        result = `${name} (${n})`;
    }
    return result;
}

/**
 * An element's text, written only where it is another one: with a long chat on the page anything
 * written in it, the same text too, has the browser look the whole page over again.
 */
export function setText(element, text) {
    if (element.textContent !== String(text)) {
        element.textContent = text;
    }
}

/** Text safe to put into HTML. */
export function escapeHtml(text) {
    return String(text ?? '').replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
}

/**
 * A message's text as the screen shows it, as plain text (for previews): ST's regex scripts for
 * the screen applied (what they hide is gone, what they turn into a panel is that panel's words),
 * tags taken off. Nothing is kept: worked out each time. `brief`: for a line or two of preview,
 * code blocks (status panels at the top of every message) left out where there is other text.
 */
export function screenText(text, isUser = false, brief = false) {
    let shown = String(text ?? '');
    try {
        const placement = regexEngine?.regex_placement;
        if (placement && regexEngine.getRegexedString) {
            shown = regexEngine.getRegexedString(shown, isUser ? placement.USER_INPUT : placement.AI_OUTPUT, { isMarkdown: true });
        }
    } catch {
        // As written
    }
    if (/<[a-z!/]/i.test(shown)) {
        const html = shown.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h[1-6]|details|summary|section|table)>/gi, '$&\n');
        const page = new DOMParser().parseFromString(html, 'text/html');
        page.querySelectorAll('style, script, template').forEach(element => element.remove());
        shown = page.body.textContent ?? shown;
    }
    // (Lines left with nothing but spaces, where a panel's tags were)
    shown = shown.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (brief) {
        const plain = shown.replace(/```[\s\S]*?(```|$)/g, ' ').trim();
        return plain || shown;
    }
    return shown;
}
