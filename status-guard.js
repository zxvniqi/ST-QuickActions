// Keeps status panels drawn. Panels made by Tavern Helper (an HTML code block turned into a
// frame) are drawn when a message is shown or edited; anything that redraws the message text
// without telling (a translation, a reload, a swipe back, another extension) leaves the raw code
// on screen. Such messages are drawn again (as after an edit), keeping the translation.
import { MODULE, isOn } from './settings.js';
import { announceUpdated } from './util.js';

const CHECK_DELAY_MS = 600;
// A panel still raw after a redraw is tried again a few times (the renderer may not have been
// ready: a chat reloaded twice in a row, as when Sideleaf puts a message in), then left alone
const MAX_TRIES = 3;
const RETRY_DELAY_MS = 1500;
// Code the frame renderer would have turned into a panel
const PANEL_CODE = /<(?:!DOCTYPE|html|body)\b/i;

// Messages redrawn for their current text: message → { text, tries, at } (a chat read anew has
// new messages, so their tries start over)
const redrawn = new WeakMap();
// Old messages the renderer may leave alone (it draws only the last ones, as set): tried a few at a time
const OLD_AT_ONCE = 3;
let timer = null;

const renderer = () => typeof window.TavernHelper === 'object' || document.querySelector('#chat .TH-render');

/** Messages showing panel code as plain text. */
function brokenMessages() {
    const ids = new Set();
    for (const code of document.querySelectorAll('#chat .mes_text pre')) {
        // (The text first: asking whether it's shown makes the browser lay the page out)
        if (PANEL_CODE.test(code.textContent) && code.offsetParent !== null) {
            ids.add(Number(code.closest('.mes')?.getAttribute('mesid')));
        }
    }
    return [...ids].filter(Number.isInteger);
}

/**
 * Redraws a message and announces it as edited, which makes the frame renderer draw its panels.
 * Only when the text really is unchanged: the translator drops a translation whose original
 * changed, and that must not happen here.
 */
async function redraw(messageId) {
    const context = SillyTavern.getContext();
    const message = context.chat[messageId];
    if (!message) {
        return;
    }
    const shown = message.extra?.display_text ?? message.mes;
    const before = redrawn.get(message);
    const tries = before?.text === shown ? before.tries : 0;
    if (tries >= MAX_TRIES) {
        return;
    }
    // Redrawn a moment ago (the redraw itself brings a check): the renderer gets its time first
    if (tries > 0 && Date.now() - before.at < RETRY_DELAY_MS) {
        return;
    }
    const remembered = message.extra?.original_text_for_translation;
    if (message.extra?.display_text && remembered && remembered !== context.substituteParams(message.mes, context.name1, message.name)) {
        return;
    }
    redrawn.set(message, { text: shown, tries: tries + 1, at: Date.now() });
    context.updateMessageBlock(messageId, message);
    await announceUpdated(messageId);
    // Looked at again a little later, in case the renderer wasn't ready this time
    if (tries + 1 < MAX_TRIES) {
        setTimeout(scheduleCheck, RETRY_DELAY_MS);
    }
}

function check() {
    timer = null;
    if (!isOn('keepStatusPanels') || !renderer()) {
        return;
    }
    // A reply being written is redrawn by itself when it's done
    const stop = document.getElementById('mes_stop');
    if (stop && getComputedStyle(stop).display !== 'none') {
        scheduleCheck();
        return;
    }
    const broken = brokenMessages();
    if (!broken.length) {
        return;
    }
    // The renderer draws panels from some message on: those after it are its to draw. Of the
    // older ones only the newest few are tried (drawn, the next few follow; not drawn, they end
    // after their tries, and a long chat is not gone through redrawing every message)
    const drawn = [...document.querySelectorAll('#chat .TH-render')].map(element => Number(element.closest('.mes')?.getAttribute('mesid'))).filter(Number.isInteger);
    const from = drawn.length ? Math.min(...drawn) : Infinity;
    const old = broken.filter(id => id < from).sort((a, b) => b - a).slice(0, OLD_AT_ONCE);
    // One after another: all at once is one long halt of the page
    (async () => {
        for (const messageId of [...broken.filter(id => id >= from), ...old]) {
            await redraw(messageId);
        }
    })().catch(error => console.error(`[${MODULE}] Status panel redraw failed`, error));
}

function scheduleCheck() {
    clearTimeout(timer);
    timer = setTimeout(check, CHECK_DELAY_MS);
}

export function initStatusGuard() {
    const { eventSource, eventTypes } = SillyTavern.getContext();
    eventSource.on(eventTypes.CHAT_CHANGED, scheduleCheck);
    // A reply swiped away and back (or edited) is drawn anew: it may need redrawing again
    for (const event of [eventTypes.MESSAGE_SWIPED, eventTypes.MESSAGE_EDITED, eventTypes.MESSAGE_DELETED]) {
        eventSource.on(event, (messageId) => {
            // (A deletion tells the chat's new length: no message of that number)
            const message = event === eventTypes.MESSAGE_DELETED ? null : SillyTavern.getContext().chat[Number(messageId)];
            message && redrawn.delete(message);
            scheduleCheck();
        });
    }
    const chat = document.getElementById('chat');
    if (chat) {
        // Any redraw of messages (translation shown or hidden, more messages loaded, ...)
        new MutationObserver(() => {
            // (Switched off: nothing to look for)
            isOn('keepStatusPanels') && scheduleCheck();
        }).observe(chat, { childList: true, subtree: true });
    }
}
