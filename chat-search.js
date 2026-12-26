// "채팅에서 찾기" in the Options menu. The search box shows above the chat (under the top bar, or
// under a chat top bar extension's bar), the ▲ / ▼ / ✕ buttons in place of the input. Typing a word
// goes to the last place it shows in the newest message that has it; ▲ goes to the next place up
// the chat (the one above in the same message, then into older messages), ▼ back down. Every place
// in the message is marked, the current one more strongly (CSS highlights: the message's own text
// is never touched). The search runs over the chat's text in memory, so even long chats answer at
// once; a message whose shown text turns out not to have the word (a regex hides it, it is in a
// status panel's code) is skipped when it is reached. Messages not drawn yet are loaded the way
// 번호로 이동 does. A message drawn again meanwhile (a translation coming in) is marked again.
import { MODULE, isOn } from './settings.js';
import { atStartScreen } from './util.js';
import { showForReal } from './floating-panel.js';

const OPTION_ID = 'stqa_option_search';
const TOP_ID = 'stqa_search_top';
const BAR_ID = 'stqa_search_bar';
const HIGHLIGHT = 'stqa-find';
const HIGHLIGHT_CURRENT = 'stqa-find-current';
const TYPING_DELAY_MS = 250;
// Checks after a jump: messages are still being drawn (translations, pictures, status panels)
const RECHECK_MS = [150, 500, 1200];

let top = null;
let bar = null;
// Messages with the word, newest first; the one shown; the places in it; the place shown
let results = [];
let current = -1;
let places = [];
let place = -1;
let formDisplay = '';
let timer = null;
let rechecks = [];

// The word last searched for, and whether this is a phone (a finger, no mouse)
let searched = '';
const TOUCH = () => window.matchMedia('(pointer: coarse)').matches;

const highlights = () => (typeof Highlight === 'function' && CSS.highlights ? CSS.highlights : null);
const wordOf = () => top?.querySelector('input').value.trim() ?? '';

// Marks that only change how words look: a phrase goes on across them
const INLINE_TAGS = /<\/?(?:a|abbr|b|big|cite|code|del|em|font|i|ins|kbd|mark|q|s|small|span|strike|strong|sub|sup|u)(?:\s[^>]*)?>/gi;
const MARKDOWN = /[*_~`]+/g;

/**
 * Whether a message's text as read has the words: the translation shown (if any) and the
 * original, tags left out; also with the marks of italics, bold and the like left out.
 */
function hasWords(message, needle) {
    const shown = typeof message?.extra?.display_text === 'string' ? message.extra.display_text : '';
    const text = `${shown}\n${message?.mes ?? ''}`;
    const plain = one => one.replace(/<[^>]*>/g, ' ').toLowerCase();
    return plain(text).includes(needle) || (/[*_~`<]/.test(text) && plain(text.replace(INLINE_TAGS, '').replace(MARKDOWN, '')).includes(needle));
}

/**
 * Whether text in this element is drawn on screen. Messages keep text that isn't shown: the
 * original behind a translation, a folded <details>, parts a regex or an extension hides.
 */
function shows(element) {
    if (!element) {
        return false;
    }
    if (typeof element.checkVisibility === 'function') {
        return element.checkVisibility({ visibilityProperty: true });
    }
    return element.getClientRects().length > 0;
}

/**
 * Ranges of every place the word is in the message's shown text. A place may go on across italics,
 * bold and the like, but not from one line or paragraph into the next.
 * `once`: only the first one (to tell whether it shows at all).
 */
function rangesIn(element, word, once = false) {
    const needle = word.toLowerCase();
    const ranges = [];
    const root = element.querySelector('.mes_text') ?? element;
    // (Most messages: not there at all, told without asking for any style)
    if (!root.textContent.toLowerCase().includes(needle)) {
        return ranges;
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    // The message itself may be left undrawn by a chat virtualizer: its own visibility isn't asked
    const visible = new Map();
    const showsText = (node) => {
        const holder = node.parentElement;
        // (Asked once for each element: its style is not read again for every piece of text in it)
        if (!visible.has(holder)) {
            // An element without a box of its own (display: contents) shows through its parent
            let parent = holder;
            while (parent && getComputedStyle(parent).display === 'contents') {
                parent = parent.parentElement;
            }
            visible.set(holder, shows(parent));
        }
        return visible.get(holder);
    };
    // The block an element's text runs in
    const blocks = new Map();
    const blockOf = (holder) => {
        if (!blocks.has(holder)) {
            blocks.set(holder, holder === root || !/^(inline|contents|ruby)/.test(getComputedStyle(holder).display) ? holder : blockOf(holder.parentElement));
        }
        return blocks.get(holder);
    };
    // The pieces of text running on in one line of words: [the text node, where it starts in `text`]
    let pieces = [];
    let text = '';
    let block = null;
    /** The places in the pieces so far; then on with none. */
    const look = () => {
        const placeAt = (at, end) => {
            const index = pieces.findLastIndex(([, start]) => (end ? start < at : start <= at));
            return [pieces[index][0], at - pieces[index][1]];
        };
        for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) {
            const range = new Range();
            range.setStart(...placeAt(at, false));
            range.setEnd(...placeAt(at + needle.length, true));
            ranges.push(range);
            if (once) {
                break;
            }
        }
        pieces = [];
        text = '';
    };
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeType === Node.ELEMENT_NODE) {
            /^(BR|HR)$/.test(node.tagName) && look();
        } else if (node.nodeValue && showsText(node)) {
            const own = blockOf(node.parentElement);
            own === block || look();
            block = own;
            pieces.push([node, text.length]);
            text += node.nodeValue.toLowerCase();
        }
        if (once && ranges.length) {
            return ranges;
        }
    }
    look();
    return ranges;
}

const drawnMessage = index => document.querySelector(`#chat .mes[mesid="${index}"]`);

/** Messages with the word, newest first; drawn ones only where the word shows. */
function find(word) {
    const { chat } = SillyTavern.getContext();
    const needle = word.toLowerCase();
    const found = [];
    // The drawn messages, looked up once (not one by one for every message with the word)
    const drawn = new Map();
    for (const element of document.querySelectorAll('#chat .mes[mesid]')) {
        const id = element.getAttribute('mesid');
        drawn.has(id) || drawn.set(id, element);
    }
    for (let index = chat.length - 1; index >= 0; index--) {
        if (!hasWords(chat[index], needle)) {
            continue;
        }
        const element = drawn.get(String(index));
        if (!element || rangesIn(element, word, true).length) {
            found.push(index);
        }
    }
    return found;
}

function clearMarks() {
    highlights()?.delete(HIGHLIGHT);
    highlights()?.delete(HIGHLIGHT_CURRENT);
}

function cancelRechecks() {
    rechecks.forEach(clearTimeout);
    rechecks = [];
}

function setCount() {
    const count = bar?.querySelector('.stqa_search_count');
    if (!count) {
        return;
    }
    if (!results.length) {
        count.textContent = wordOf() ? '0' : '';
        return;
    }
    // Which message, and which place in it when it has several
    count.textContent = `${current + 1}/${results.length}${places.length > 1 ? ` · ${place + 1}/${places.length}` : ''}`;
}

/** Marks the places in the message shown, the current one more strongly. */
function mark() {
    clearMarks();
    if (!places.length) {
        return;
    }
    // (No highlights in this browser: going from one to the next still works, unmarked)
    const marks = highlights();
    if (!marks) {
        return;
    }
    marks.set(HIGHLIGHT, new Highlight(...places));
    const currentMark = new Highlight(places[place]);
    currentMark.priority = 1;
    marks.set(HIGHLIGHT_CURRENT, currentMark);
}

/** Brings the current place a third of the way down the chat (the message drawn for real first). */
function bringIntoView() {
    const chat = document.getElementById('chat');
    const range = places[place];
    if (!chat || !range) {
        return;
    }
    const element = range.startContainer.parentElement?.closest('.mes');
    if (element) {
        showForReal([element.previousElementSibling, element, element.nextElementSibling]);
    }
    const target = range.getBoundingClientRect();
    // Nothing drawn there (it was hidden meanwhile): stay put rather than jump to the top
    if (!target.width && !target.height) {
        return;
    }
    const box = chat.getBoundingClientRect();
    const wanted = box.top + box.height / 3;
    if (Math.abs(target.top - wanted) > 4) {
        chat.scrollTo({ top: chat.scrollTop + target.top - wanted, behavior: 'instant' });
    }
}

/**
 * The message may be drawn again just after the jump (a translation arriving, a status panel
 * filling in): its places are found again in the new text, and the current one brought back.
 */
function watchCurrent() {
    cancelRechecks();
    const word = wordOf();
    const index = results[current];
    rechecks = RECHECK_MS.map(delay => setTimeout(() => {
        if (word !== wordOf() || results[current] !== index || !places.length) {
            return;
        }
        // Redrawn: the text pieces may be gone, or kept and given new text (then the place no
        // longer holds the word)
        const stale = range => !range.startContainer.isConnected || range.toString().toLowerCase() !== word.toLowerCase();
        if (places.some(stale)) {
            const element = drawnMessage(index);
            const fresh = element ? rangesIn(element, word) : [];
            if (!fresh.length) {
                return;
            }
            // The same place counted from the same end it was reached from
            const fromEnd = places.length - 1 - place;
            place = fresh.length === places.length ? place : Math.max(0, fresh.length - 1 - fromEnd);
            places = fresh;
            setCount();
            mark();
        }
        bringIntoView();
    }, delay));
}

/** Shows a place in the message shown now. */
function showPlace(at) {
    place = at;
    setCount();
    mark();
    bringIntoView();
    watchCurrent();
}

// Counts the calls of showMessage: the newest one goes on, one still loading its message ends
let showTurn = 0;

/**
 * Goes to a found message (loading it if needed) and to its last place (`fromEnd`, coming from
 * below) or its first. One whose shown text hasn't the word is dropped, and the next one that way
 * is shown.
 */
async function showMessage(position, older, fromEnd) {
    const word = wordOf();
    const turn = ++showTurn;
    cancelRechecks();
    while (results.length) {
        current = (position + results.length) % results.length;
        const index = results[current];
        if (!drawnMessage(index)) {
            await SillyTavern.getContext().executeSlashCommandsWithOptions(`/chat-jump ${index}`);
        }
        // Typed something else meanwhile, or asked to go elsewhere (a second tap while the message loaded)
        if (turn !== showTurn || word !== wordOf() || results[current] !== index) {
            return;
        }
        const element = drawnMessage(index);
        // Drawn for real before measuring (chat virtualizers leave messages out of sight undrawn)
        if (element) {
            showForReal([element.previousElementSibling, element, element.nextElementSibling]);
        }
        places = element ? rangesIn(element, word) : [];
        if (!places.length) {
            results.splice(current, 1);
            // The next one the same way: older ones are after it in the list, newer before
            position = older ? current : current - 1;
            continue;
        }
        showPlace(fromEnd ? places.length - 1 : 0);
        return;
    }
    current = -1;
    places = [];
    clearMarks();
    setCount();
}

function search() {
    clearTimeout(timer);
    timer = null;
    cancelRechecks();
    const word = wordOf();
    searched = word;
    results = word ? find(word) : [];
    current = -1;
    places = [];
    clearMarks();
    setCount();
    // The newest message, its last place: the one nearest the bottom
    if (results.length) {
        showMessage(0, true, true).catch(error => console.error(`[${MODULE}] Search failed`, error));
    }
}

function step(direction) {
    // Typed but not searched yet: search first
    if (timer || current === -1) {
        search();
        return;
    }
    const up = direction < 0;
    // Within the message first
    if (up ? place > 0 : place < places.length - 1) {
        showPlace(place + (up ? -1 : 1));
        return;
    }
    // Up: the next older message (later in the list), reached from below, so its last place
    const next = up ? current + 1 : current - 1;
    showMessage(next, up, up).catch(error => console.error(`[${MODULE}] Search failed`, error));
}

function stop() {
    if (!bar) {
        return;
    }
    clearTimeout(timer);
    timer = null;
    cancelRechecks();
    clearMarks();
    results = [];
    current = -1;
    places = [];
    searched = '';
    top?.remove();
    bar.remove();
    top = bar = null;
    const form = document.getElementById('send_form');
    if (form) {
        form.style.display = formDisplay;
    }
}

/** Which chat is open (a temporary chat has no file name, so the character / group count too). */
function chatKey() {
    const context = SillyTavern.getContext();
    return [context.groupId ?? '', context.characterId ?? '', context.getCurrentChatId() ?? ''].join('|');
}

// The chat the search was opened in
let searchedChat = null;

/**
 * Another chat: the search closes. The same chat drawn again (it finishes loading, or another
 * extension reloads it): the search stays, and finds its places again in the new drawing, at
 * the same message and place where it can.
 */
function onChatChanged() {
    if (!bar) {
        return;
    }
    if (chatKey() !== searchedChat) {
        stop();
        return;
    }
    const word = wordOf();
    if (!word || timer) {
        return;
    }
    const keepIndex = results[current];
    const keepPlace = place;
    setTimeout(() => {
        if (!bar || word !== wordOf()) {
            return;
        }
        cancelRechecks();
        searched = word;
        results = find(word);
        const position = results.indexOf(keepIndex);
        clearMarks();
        if (position === -1) {
            current = -1;
            places = [];
            setCount();
            results.length && showMessage(0, true, true).catch(error => console.error(`[${MODULE}] Search failed`, error));
            return;
        }
        showMessage(position, true, false)
            .then(() => places.length && showPlace(Math.min(keepPlace, places.length - 1)))
            .catch(error => console.error(`[${MODULE}] Search failed`, error));
    }, 300);
}

function start() {
    const form = document.getElementById('send_form');
    const chat = document.getElementById('chat');
    // (ST's start messages are no chat)
    if (!form || !chat || !SillyTavern.getContext().chat.length || atStartScreen()) {
        toastr.info('찾을 메시지가 없습니다.', '편의성 모음');
        return;
    }
    if (bar) {
        top.querySelector('input').focus();
        return;
    }
    // The box: right above the chat, so under the top bar or a chat top bar extension's bar
    top = document.createElement('div');
    top.id = TOP_ID;
    top.innerHTML = '<input class="text_pole" type="search" enterkeyhint="search" placeholder="채팅에서 찾을 단어">';
    top.style.order = getComputedStyle(chat).order;
    chat.before(top);
    // The buttons: in place of the input
    bar = document.createElement('div');
    bar.id = BAR_ID;
    bar.innerHTML = `
        <span class="stqa_search_count"></span>
        <div class="menu_button fa-solid fa-chevron-up" data-step="up" title="위쪽 결과로 이동"></div>
        <div class="menu_button fa-solid fa-chevron-down" data-step="down" title="아래쪽 결과로 이동"></div>
        <div class="menu_button fa-solid fa-xmark" data-step="close" title="닫기"></div>`;
    const input = top.querySelector('input');
    input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(search, TYPING_DELAY_MS);
    });
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            // The Enter that only finishes a Korean (IME) word is not one of the user's
            if (event.isComposing || event.keyCode === 229) {
                return;
            }
            // Phones: Enter searches and puts the keyboard away (moving on is for ▲ / ▼, so a
            // second Enter can't skip the first result). Computers: Enter also goes on to the next
            if (TOUCH()) {
                if (timer || wordOf() !== searched) {
                    search();
                }
                input.blur();
                return;
            }
            step(-1);
        } else if (event.key === 'Escape') {
            stop();
        }
    });
    bar.addEventListener('click', (event) => {
        const action = event.target.closest('[data-step]')?.dataset.step;
        if (action === 'close') {
            stop();
        } else if (action) {
            step(action === 'up' ? -1 : 1);
        }
    });
    // Another mode standing in for the input (ST's or this extension's range delete / hide):
    // closed first, so the input bar is never put back hidden
    if (document.getElementById('dialogue_del_mes')?.style.display === 'block') {
        document.getElementById('dialogue_del_mes_cancel')?.click();
    }
    formDisplay = form.style.display === 'none' ? '' : form.style.display;
    form.style.display = 'none';
    form.after(bar);
    searchedChat = chatKey();
    input.focus();
}

export function applyChatSearch() {
    const item = document.getElementById(OPTION_ID);
    if (item) {
        item.hidden = !isOn('chatSearch');
    }
    if (!isOn('chatSearch')) {
        stop();
    }
}

export function initChatSearch() {
    const menu = document.querySelector('#options .options-content');
    if (!menu) {
        return;
    }
    const item = document.createElement('a');
    item.id = OPTION_ID;
    item.innerHTML = '<i class="fa-lg fa-solid fa-magnifying-glass"></i><span>채팅에서 찾기</span>';
    item.addEventListener('click', () => {
        // Close the Options menu the way its own button does
        if (document.getElementById('options')?.style.display !== 'none') {
            document.getElementById('options_button')?.click();
        }
        start();
    });
    menu.append(item);
    applyChatSearch();
    const { eventSource, eventTypes } = SillyTavern.getContext();
    eventSource.on(eventTypes.CHAT_CHANGED, onChatChanged);
}
