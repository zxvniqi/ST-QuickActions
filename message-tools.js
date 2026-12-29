// Buttons on each message:
//  - under the newest reply (left, middle or right, as set): previous / next reply (the swipe arrows as
//    plain buttons; "next" on the last version generates a new one)
//  - under every message: to its first line, in a look that goes with the one above
//  - in the message menu: "draw it again" (regex screens that came out as code)
// ST clones #message_template for every new message, so patching the template covers all
// future messages; already-rendered messages are patched once. Which buttons show is set by
// classes on <body>, so switching them costs nothing per message.
import { MODULE, getSettings, isOn } from './settings.js';
import { announceUpdated, isGenerating, setText } from './util.js';

/** Where ‹ 1/3 › sits under the message. */
export const FOOTER_POSITIONS = Object.freeze([
    { value: 'left', label: '위치: 왼쪽' },
    { value: 'center', label: '위치: 가운데' },
    { value: 'right', label: '위치: 오른쪽' },
]);

/** How ‹ 1/3 › looks. */
export const FOOTER_LOOKS = Object.freeze([
    { value: 'box', label: '기본' },
    { value: 'bare', label: '글자만' },
    { value: 'pill', label: '알약' },
    { value: 'round', label: '동그라미' },
    { value: 'dots', label: '점' },
    { value: 'bar', label: '막대' },
    { value: 'page', label: '쪽번호' },
    { value: 'wide', label: '양끝' },
    { value: 'word', label: '한글' },
]);
/** How the button to a message's first line looks. 맞춤: as ‹ 1/3 › does. */
export const TOP_LOOKS = Object.freeze([
    { value: 'same', label: '맞춤' },
    { value: 'box', label: '기본' },
    { value: 'bare', label: '화살표만' },
    { value: 'pill', label: '알약' },
    { value: 'round', label: '동그라미' },
    { value: 'page', label: '긴 줄' },
    { value: 'word', label: '한글' },
]);
// The looks of ‹ 1/3 › that have none of that name here, and what goes with them
const TOP_BESIDE = Object.freeze({ dots: 'bare', bar: 'bare', wide: 'bare' });
// Dots shown at most: with more versions, those around the one shown
const DOTS = 7;

const FOOTER_CLASS = 'stqa_mes_footer';
const REDRAW_CLASS = 'stqa_mes_redraw';
const TOP_CLASS = 'stqa_mes_top';
const FOOTER_BUTTONS = Object.freeze([
    { action: 'prev', icon: 'fa-chevron-left', title: '이전 답변', word: '이전' },
    { action: 'count', title: '답변 번호' },
    { action: 'next', icon: 'fa-chevron-right', title: '다음 답변', word: '다음' },
]);

/** The look chosen. */
export function footerLook() {
    const { footerSwipeLook } = getSettings();
    return FOOTER_LOOKS.some(look => look.value === footerSwipeLook) ? footerSwipeLook : 'box';
}

/** The look the button to the first line is chosen to have ('same': goes with ‹ 1/3 ›). */
export function topLook() {
    const { messageTopLook } = getSettings();
    return TOP_LOOKS.some(look => look.value === messageTopLook) ? messageTopLook : 'same';
}

/** The look it is drawn in. */
function drawnTopLook(look = topLook()) {
    const beside = footerLook();
    return look === 'same' ? TOP_BESIDE[beside] ?? beside : look;
}

function setTopLook(button, look) {
    TOP_LOOKS.forEach(({ value }) => button.classList.toggle(`stqa_top_${value}`, value === look));
}

function buildTop(look) {
    const button = document.createElement('div');
    button.className = `${TOP_CLASS} fa-solid fa-chevron-up`;
    button.dataset.stqaAction = 'top';
    button.title = '이 메시지 처음으로';
    button.innerHTML = '<span>처음으로</span>';
    setTopLook(button, look);
    return button;
}

/** A sample of a look, for the settings window. */
export const topSample = look => buildTop(drawnTopLook(look));

/** The chat (not the page) scrolled so the message's first line is at its upper edge. */
function toFirstLine(message) {
    const chat = document.getElementById('chat');
    chat.scrollBy({ top: message.getBoundingClientRect().top - chat.getBoundingClientRect().top, behavior: 'smooth' });
}

function setLook(swipes, look) {
    FOOTER_LOOKS.forEach(({ value }) => swipes.classList.toggle(`stqa_look_${value}`, value === look));
}

/** ‹ 1/3 › itself, in a look. */
function buildSwipes(look) {
    const swipes = document.createElement('div');
    swipes.className = 'stqa_footer_swipe';
    setLook(swipes, look);
    for (const { action, icon, title, word } of FOOTER_BUTTONS) {
        const button = document.createElement('div');
        button.className = action === 'count' ? 'stqa_footer_count' : `stqa_footer_button fa-solid ${icon}`;
        button.dataset.stqaAction = action;
        button.title = title;
        if (word) {
            // (Shown in place of the arrow in the look with words)
            const text = document.createElement('span');
            text.textContent = word;
            button.append(text);
        }
        swipes.append(button);
    }
    return swipes;
}

/** Version `at` of `total` shown in it. `more`: › on the last one goes on; `makes`: to a new reply. */
function drawCount(swipes, at, total, more = true, makes = more) {
    const count = swipes.querySelector('.stqa_footer_count');
    if (swipes.classList.contains('stqa_look_dots')) {
        const shown = Math.min(total, DOTS);
        const first = Math.max(1, Math.min(at - Math.floor(DOTS / 2), total - shown + 1));
        const drawing = `${at}/${total}`;
        // (Drawn so already: see setText)
        count.stqaDots === drawing && count.childElementCount === shown || count.replaceChildren(...Array.from({ length: shown }, (_, index) => {
            const number = first + index;
            const dot = document.createElement('span');
            // (Small at an end with more past it)
            const cut = (index === 0 && number > 1) || (index === shown - 1 && number < total);
            dot.className = number === at ? 'stqa_dot_on' : cut ? 'stqa_dot_cut' : '';
            return dot;
        }));
        count.stqaDots = drawing;
    } else {
        setText(count, `${at}/${total}`);
    }
    count.style.setProperty('--stqa-at', at - 1);
    count.style.setProperty('--stqa-of', total);
    const last = at >= total;
    swipes.classList.toggle('stqa_footer_first', at <= 1);
    swipes.classList.toggle('stqa_footer_end', last && !more);
    const next = swipes.querySelector('[data-stqa-action="next"]');
    const title = last && more ? (makes ? '새 답변 생성' : '첫 답변으로') : '다음 답변';
    next.title === title || (next.title = title);
    setText(next.querySelector(':scope > span'), last && makes ? '새 답변' : '다음');
}

/** A sample of a look, for the settings window. */
export function footerSample(look) {
    const swipes = buildSwipes(look);
    drawCount(swipes, 2, 4);
    return swipes;
}

/** The number on a message drawn (its `.mes` element, the version shown and how many there are). */
export function showFooterCount(element, at, total) {
    const swipes = element?.querySelector(`.${FOOTER_CLASS} > .stqa_footer_swipe`);
    swipes && drawCount(swipes, at, total, leadsOn(element), canMakeNew(element) && !goesRound(element));
}

function injectFooter(block) {
    if (block.querySelector(`:scope > .${FOOTER_CLASS}`)) {
        return;
    }
    const footer = document.createElement('div');
    footer.className = FOOTER_CLASS;
    footer.append(buildTop(drawnTopLook()), buildSwipes(footerLook()));
    block.append(footer);
}

function injectRedraw(box) {
    if (box.querySelector(`.${REDRAW_CLASS}`)) {
        return;
    }
    const button = document.createElement('div');
    button.className = `mes_button ${REDRAW_CLASS} fa-solid fa-arrows-rotate`;
    button.title = '다시 그리기';
    box.append(button);
}

/**
 * The message drawn again from its text (regexes, HTML screens) and announced as updated, so
 * screen renderers (Tavern Helper) draw their panels again too. Its text is not changed.
 */
async function redraw(element) {
    // (A reply being written is drawn as it comes; announcing it as changed would hand half of it on)
    if (isGenerating()) {
        return;
    }
    const context = SillyTavern.getContext();
    const id = Number(element.getAttribute('mesid'));
    const message = context.chat[id];
    if (!message || typeof context.updateMessageBlock !== 'function') {
        return;
    }
    context.updateMessageBlock(id, message);
    await announceUpdated(id);
}

function patchMessages(root = document) {
    root.querySelectorAll('#message_template .mes_block, #chat .mes .mes_block').forEach(injectFooter);
    root.querySelectorAll('#message_template .extraMesButtons, #chat .mes .extraMesButtons').forEach(injectRedraw);
}

/**
 * ST's own swipe, so all its rules and events apply. Started as from a slash command: that
 * works even with ST's swipe arrows / gestures switched off (the point of these buttons).
 */
async function swipe(message, direction) {
    // ST skips its own checks for a swipe from a slash command: a reply being written, or a
    // message being edited, is never swiped from here
    if (isGenerating() || document.querySelector('#chat .edit_textarea')) {
        return;
    }
    const context = SillyTavern.getContext();
    // Nor a message in the middle of a swipe (a second tap before the first is done)
    const state = context.swipe?.state?.();
    if (state && state !== 'none') {
        return;
    }
    const target = context.chat[Number(message.getAttribute('mesid'))];
    const to = context.swipe?.to;
    if (typeof to === 'function') {
        await to(null, direction === 'prev' ? 'left' : 'right', { source: 'slash_command', message: target });
        return;
    }
    message.querySelector(direction === 'prev' ? '.swipe_left' : '.swipe_right')?.click();
}

/** "2/3" between the arrows, for the newest reply (the only one the arrows show on). */
function updateCount() {
    const { chat } = SillyTavern.getContext();
    const last = chat.length - 1;
    const message = chat[last];
    if (message) {
        const total = Math.max(1, message.swipes?.length ?? 1);
        showFooterCount(document.querySelector(`#chat .mes[mesid="${last}"]`), Math.min((message.swipe_id ?? 0) + 1, total), total);
    }
}

/**
 * Whether › may make a new version here. On its last version ST would write a normal reply in its
 * place, which a note (/comment, /sys: ST itself never swipes those) must never get. Notes a QR
 * made are made again by the QR instead (qr-input), before this is reached.
 */
function canMakeNew(element) {
    const { chat } = SillyTavern.getContext();
    const message = chat[Number(element.getAttribute('mesid'))];
    if (message?.extra?.stqa_qr && isOn('qrSwipe')) {
        return true;
    }
    const onLast = (message?.swipe_id ?? 0) >= (message?.swipes?.length ?? 1) - 1;
    const note = message?.extra?.isSmallSys || ['comment', 'narrator'].includes(message?.extra?.type);
    return !onLast || !(note || message?.extra?.swipeable === false || message?.is_user);
}

/** Whether › on the last version goes back to the first (ST: a greeting nobody answered yet, a hidden message). */
function goesRound(element) {
    const { chat, chatMetadata } = SillyTavern.getContext();
    const id = Number(element.getAttribute('mesid'));
    if (chat[id]?.extra?.stqa_qr && isOn('qrSwipe')) {
        return false;
    }
    return Boolean(chat[id]?.is_system) || (id === 0 && !chatMetadata?.tainted);
}

/** Whether › leads anywhere: going round the only version there is (a card with one greeting) does not. */
function leadsOn(element) {
    const message = SillyTavern.getContext().chat[Number(element.getAttribute('mesid'))];
    return canMakeNew(element) && !((message?.swipes?.length ?? 1) <= 1 && goesRound(element));
}

function onChatClick(event) {
    const button = event.target.closest(`.${FOOTER_CLASS} [data-stqa-action], .${REDRAW_CLASS}`);
    const message = button?.closest('.mes');
    if (!message) {
        return;
    }
    const action = button.dataset.stqaAction;
    try {
        if (button.classList.contains(REDRAW_CLASS)) {
            redraw(message).catch(error => console.error(`[${MODULE}] Redraw failed`, error));
            return;
        }
        if (action === 'top') {
            toFirstLine(message);
            return;
        }
        if (action === 'prev' || action === 'next') {
            // (Nothing happens, as with ST's own arrows on messages it doesn't swipe)
            if (action === 'next' && !leadsOn(message)) {
                return;
            }
            // (On its first version: nothing before it, and a swipe back would make it swipeable)
            if (action === 'prev' && !(Number(SillyTavern.getContext().chat[Number(message.getAttribute('mesid'))]?.swipe_id) > 0)) {
                return;
            }
            swipe(message, action).catch(error => console.error(`[${MODULE}] Swipe failed`, error));
        }
    } catch (error) {
        console.error(`[${MODULE}] Message button failed`, error);
    }
}

export function applyMessageToolSettings() {
    const settings = getSettings();
    document.body.classList.toggle('stqa_footer_swipe_on', isOn('footerSwipe'));
    const look = footerLook();
    document.querySelectorAll(`#message_template .${FOOTER_CLASS} > .stqa_footer_swipe, #chat .${FOOTER_CLASS} > .stqa_footer_swipe`).forEach(swipes => setLook(swipes, look));
    for (const { value } of FOOTER_POSITIONS) {
        document.body.classList.toggle(`stqa_swipe_at_${value}`, value === settings.footerSwipePos);
    }
    document.body.classList.toggle('stqa_message_top_on', isOn('messageTop'));
    const topDrawn = drawnTopLook();
    document.querySelectorAll(`#message_template .${TOP_CLASS}, #chat .${TOP_CLASS}`).forEach(button => setTopLook(button, topDrawn));
    for (const { value } of FOOTER_POSITIONS) {
        document.body.classList.toggle(`stqa_top_at_${value}`, value === settings.messageTopPos);
    }
    // (Those two take the whole line: the button stands at an end of it)
    document.body.classList.toggle('stqa_swipe_full', ['page', 'wide'].includes(look));
    document.body.classList.toggle('stqa_redraw_on', isOn('redrawButton'));
    updateCount();
}

export function initMessageTools() {
    patchMessages();
    applyMessageToolSettings();
    const chat = document.getElementById('chat');
    chat?.addEventListener('click', onChatClick);
    // ST's own arrow (and swipe gesture, which taps it) on a note's last version: no normal reply there
    document.addEventListener('click', (event) => {
        const arrow = event.target.closest?.('#chat .swipe_right');
        const message = arrow?.closest('.mes');
        // Part of QR swipes: with that off, ST's arrows are left entirely to ST
        if (message && isOn('qrSwipe') && !canMakeNew(message)) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, true);
    // The number is filled in as soon as messages are drawn (chat opened, more loaded, a reply
    // added), not after: only the chat's own children are watched, so streaming text costs nothing
    if (chat) {
        new MutationObserver(updateCount).observe(chat, { childList: true });
    }
    const { eventSource, eventTypes } = SillyTavern.getContext();
    for (const event of [eventTypes.MESSAGE_SWIPED, eventTypes.MESSAGE_SWIPE_DELETED, eventTypes.CHARACTER_MESSAGE_RENDERED, eventTypes.MESSAGE_UPDATED, eventTypes.MESSAGE_DELETED]) {
        event && eventSource.on(event, updateCount);
    }
}
