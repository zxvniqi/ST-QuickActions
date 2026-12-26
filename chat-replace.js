// "채팅 단어 바꾸기" in the Options menu: one word or phrase replaced in every message of the
// open chat (e.g. a year in a status panel, 2024 → 2205). Covers the other replies (swipes)
// and translations shown in place of the original. Plain text, not a pattern; as a word of its
// own only (not part of a longer word or number) if asked, and in a range of messages if given. The places it
// would change are shown before anything is changed (each can be left out by unticking it), and a
// change can be taken back until the page is reloaded (its notice, or the list in the window).
import { MODULE, isOn } from './settings.js';
import { isGenerating, atStartScreen, syncShownSwipe } from './util.js';

const OPTION_ID = 'stqa_option_replace';
const TITLE = '편의성 모음';
// Text shown around each place in the preview
const AROUND = 18;
// Rows of the preview made in one go
const PREVIEW_BATCH = 100;

// Changes made since the page was loaded, newest last: { chatId, word, replacement, count, changes }
const done = [];

/** The open chat: whose it is and its name (two characters may each have a chat of one name). */
function chatKey() {
    const context = SillyTavern.getContext();
    const owner = context.groupId ? `g:${context.groupId}` : `c:${context.characters[context.characterId]?.avatar ?? ''}`;
    return `${owner}:${context.getCurrentChatId()}`;
}

/**
 * The texts of a message that can hold the word: [holder, key, label] (the label tells where it
 * is: the message, its translation, another reply...).
 */
function textSlots(message, swipes) {
    const slots = [[message, 'mes', '']];
    if (message.extra && typeof message.extra.display_text === 'string') {
        slots.push([message.extra, 'display_text', '번역']);
    }
    if (swipes && Array.isArray(message.swipes)) {
        // (No swipe marked as the one on show: the first is, as ST takes it)
        const shown = message.swipe_id ?? 0;
        message.swipes.forEach((_, index) => index !== shown && slots.push([message.swipes, index, `스와이프 ${index + 1}`]));
        (message.swipe_info ?? []).forEach((info, index) => {
            if (index !== shown && typeof info?.extra?.display_text === 'string') {
                slots.push([info.extra, 'display_text', `스와이프 ${index + 1} 번역`]);
            }
        });
    }
    return slots.filter(([holder, key]) => typeof holder[key] === 'string');
}

const DIGIT = /\p{N}/u;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/**
 * Where the word is in a text. `whole`: not as a part of a longer word or number: 20 then isn't
 * found in 2025, but is in "20년", "(20)" or "<b>20</b>" (a number ends where digits do, a word
 * where letters and digits do).
 */
function findAll(text, word, whole) {
    const found = [];
    if (!word) {
        return found;
    }
    // The letter next to the word's edge `edge` at `at` (going on in direction `step`) doesn't
    // join on to it (a number goes on over a decimal point too: 20 isn't found in 20.5)
    const apart = (at, edge, step) => {
        const next = text[at];
        if (next === undefined) {
            return true;
        }
        if (DIGIT.test(edge)) {
            return !DIGIT.test(next) && !('.,'.includes(next) && DIGIT.test(text[at + step] ?? ''));
        }
        return !LETTER_OR_DIGIT.test(edge) || !LETTER_OR_DIGIT.test(next);
    };
    for (let at = text.indexOf(word); at !== -1;) {
        const fits = !whole || (apart(at - 1, word[0], -1) && apart(at + word.length, word[word.length - 1], 1));
        fits && found.push(at);
        // Past a find; one letter on from a place that didn't fit (a fitting one may start inside it)
        at = text.indexOf(word, at + (fits ? word.length : 1));
    }
    return found;
}

/**
 * The messages searched: [message, index] of those in the range (`start` / `end`: message
 * numbers, either left empty for the chat's start / end).
 */
const inRange = (chat, { start, end }) => chat.map((message, index) => [message, index])
    .filter(([, index]) => (start === null || index >= start) && (end === null || index <= end));

function countIn(chat, word, options) {
    let count = 0;
    for (const [message] of inRange(chat, options)) {
        for (const [holder, key] of textSlots(message, options.swipes)) {
            count += findAll(holder[key], word, options.whole).length;
        }
    }
    return count;
}

const oneLine = text => text.replace(/\s+/g, ' ');

/** A place the word is found at: the message, which of its texts, and which find in that text. */
const placeId = (index, label, nth) => `${index}|${label}|${nth}`;

/** Every place the word is found: [{ id, index, name, label, before, after }]. */
function previewOf(chat, word, options) {
    const found = [];
    inRange(chat, options).forEach(([message, index]) => {
        for (const [holder, key, label] of textSlots(message, options.swipes)) {
            const text = holder[key];
            let nth = 0;
            for (const at of findAll(text, word, options.whole)) {
                const start = Math.max(0, at - AROUND);
                const end = Math.min(text.length, at + word.length + AROUND);
                found.push({
                    id: placeId(index, label, nth++),
                    index,
                    name: message.name ?? '',
                    label,
                    before: (start > 0 ? '…' : '') + oneLine(text.slice(start, at)),
                    after: oneLine(text.slice(at + word.length, end)) + (end < text.length ? '…' : ''),
                });
            }
        }
    });
    return found;
}

/**
 * Draws the preview: each place with the word struck out and its replacement after it, and a box
 * to leave it out (`skipped`: the ids left out; `onPick` is told when one is ticked or unticked).
 */
function drawPreview(list, places, replacement, skipped, onPick) {
    list.stqaReplacement = replacement;
    const rowOf = ({ id, index, name, label, before, after }) => {
        const row = document.createElement('label');
        row.className = 'stqa_replace_row';
        row.innerHTML = '<input type="checkbox"><span class="stqa_replace_body"><span class="stqa_replace_where"></span><span class="stqa_replace_text"><span></span><del></del><ins></ins><span></span></span></span>';
        const box = row.querySelector('input');
        box.checked = !skipped.has(id);
        row.classList.toggle('stqa_replace_skipped', !box.checked);
        box.addEventListener('change', () => {
            box.checked ? skipped.delete(id) : skipped.add(id);
            row.classList.toggle('stqa_replace_skipped', !box.checked);
            if (list.classList.contains('stqa_only_changes')) row.hidden = !box.checked;
            onPick();
        });
        // Message text is set as text: messages hold anything
        row.querySelector('.stqa_replace_where').textContent = `#${index} ${name}${label ? ` · ${label}` : ''}`;
        const parts = row.querySelectorAll('.stqa_replace_text > *');
        parts[0].textContent = before;
        parts[1].textContent = list.dataset.word;
        parts[2].textContent = list.stqaReplacement;
        parts[3].textContent = after;
        return row;
    };
    list.replaceChildren();
    let at = 0;
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'menu_button stqa_more_rows';
    function add() {
        more.remove();
        const rows = [];
        while (at < places.length && rows.length < PREVIEW_BATCH) {
            const item = places[at++];
            if (!list.classList.contains('stqa_only_changes') || !skipped.has(item.id)) rows.push(rowOf(item));
        }
        list.append(...rows);
        if (at < places.length) {
            more.textContent = '더 보기';
            list.append(more);
        }
    }
    more.addEventListener('click', add);
    add();
}

/**
 * Every text of the chat that can be changed, by place: { 'index|path': value }. Kept before and
 * after a change, so the change is known place by place (by message number: the chat is loaded
 * again after saving, so the message objects themselves don't stay the same).
 */
function textsOf(chat) {
    const texts = new Map();
    chat.forEach((message, index) => {
        const put = (path, value) => typeof value === 'string' && texts.set(`${index}|${path}`, value);
        put('mes', message.mes);
        put('extra.display_text', message.extra?.display_text);
        (Array.isArray(message.swipes) ? message.swipes : []).forEach((swipe, at) => put(`swipes.${at}`, swipe));
        (message.swipe_info ?? []).forEach((info, at) => put(`swipe_info.${at}.extra.display_text`, info?.extra?.display_text));
    });
    return texts;
}

/** Writes one text back by its place (the message must still be the one it was, by its date). */
function setText(message, path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    let holder = message;
    for (const key of keys) {
        holder = holder?.[key];
    }
    if (holder && typeof holder[last] === 'string') {
        holder[last] = value;
        return true;
    }
    return false;
}

function getText(message, path) {
    return path.split('.').reduce((holder, key) => holder?.[key], message);
}

/** The original as translators compare it (macros filled in). */
function comparable(message) {
    const context = SillyTavern.getContext();
    return context.substituteParams(message.mes, context.name1, message.name);
}

/** Messages whose translation is marked as made from the original as it is now (LLM Translator's mark). */
const markedCurrent = chat => chat.filter(message => typeof message?.extra?.original_text_for_translation === 'string' && message.extra.original_text_for_translation === comparable(message));

/** They stay so after their originals changed here (else the translator takes the translation for an old one). */
const markCurrent = messages => messages.forEach(message => message.extra && (message.extra.original_text_for_translation = comparable(message)));

/** Takes one change back: only places still as the change left them (not edited since). */
async function undo(record) {
    const context = SillyTavern.getContext();
    // (Tapped twice: taken back once)
    if (!done.includes(record)) {
        return;
    }
    if (chatKey() !== record.chatId || atStartScreen()) {
        toastr.warning('그 채팅을 연 상태에서 되돌릴 수 있습니다.', TITLE);
        return;
    }
    if (isGenerating()) {
        toastr.info('답변 생성 중에는 되돌릴 수 없습니다.', TITLE);
        return;
    }
    let restored = 0;
    let kept = 0;
    const marked = markedCurrent(context.chat);
    // The places taken back: [index, path, text]
    const places = [];
    // Messages whose text or translation on show was taken back
    const shownChanged = new Set();
    for (const { index, sentAt, path, before, after } of record.changes) {
        const message = context.chat[index];
        // The same message (its time may be another reply's now, after a swipe), still as the change left it
        const times = [message?.send_date, ...(Array.isArray(message?.swipe_info) ? message.swipe_info.map(info => info?.send_date) : [])];
        if (message && times.includes(sentAt) && getText(message, path) === after && setText(message, path, before)) {
            restored++;
            places.push([index, path, before]);
            (path === 'mes' || path === 'extra.display_text') && shownChanged.add(message);
            // The swipe on show (another one may be on show than when the words were replaced):
            // the message's own text follows it, or ST would write the old text back over the swipe
            const shown = message.swipe_id ?? 0;
            if (path === `swipes.${shown}` && typeof message.swipes?.[shown] === 'string') {
                message.mes = message.swipes[shown];
            }
            // Its translation likewise (the message's own is the one shown, and ST writes it over the swipe's)
            if (path === `swipe_info.${shown}.extra.display_text` && message.extra?.display_text === after) {
                message.extra.display_text = before;
            }
        } else {
            kept++;
        }
    }
    // Their copy among the swipes follows (one made since the words were replaced still has the
    // replaced text, and ST would bring it back); after all places, each compared as the change left it
    shownChanged.forEach(message => syncShownSwipe(message));
    markCurrent(marked);
    const at = done.indexOf(record);
    done.splice(at, 1);
    if (!restored) {
        toastr.info('되돌릴 수 있는 변경 사항이 없습니다.', TITLE);
        return;
    }
    await context.saveChat();
    await context.reloadCurrentChat();
    // ST's save doesn't say when it failed: the chat read back tells (none of it is there then),
    // and the change can still be taken back another time
    const now = SillyTavern.getContext().chat;
    if (chatKey() === record.chatId && !places.some(([index, path, text]) => getText(now[index], path) === text)) {
        done.splice(Math.min(at, done.length), 0, record);
        toastr.error('되돌린 내용을 저장하지 못했습니다. 잠시 뒤 다시 해 주세요.', TITLE);
        return;
    }
    toastr.success(kept ? `변경을 되돌렸습니다. 이후에 수정한 ${kept}곳은 그대로 두었습니다.` : '되돌렸습니다.', TITLE);
}

// One at a time: each saves the chat and loads it again
let undoing = false;
const runUndo = (record) => {
    if (undoing) {
        return;
    }
    undoing = true;
    undo(record).catch(error => console.error(`[${MODULE}] Undoing failed`, error)).finally(() => (undoing = false));
};

async function openReplace() {
    const context = SillyTavern.getContext();
    const { Popup, POPUP_TYPE } = context;
    // (ST's start messages are no chat: changed, the start screen would go)
    if (atStartScreen()) {
        toastr.info('열린 채팅이 없습니다.', TITLE);
        return;
    }
    if (!context.chat.length) {
        toastr.info('열린 채팅이 없습니다.', TITLE);
        return;
    }
    if (isGenerating()) {
        toastr.info('답변을 만드는 중에는 쓸 수 없습니다.', TITLE);
        return;
    }
    // The chat this window is about
    const chatId = chatKey();
    const chat = context.chat;
    const content = document.createElement('div');
    content.className = 'stqa_replace';
    content.innerHTML = `
        <h3>채팅 단어 바꾸기</h3>
        <label>찾을 문구<input class="text_pole" data-field="find" type="text"></label>
        <label>새 문구<input class="text_pole" data-field="to" type="text"></label>
        <label class="checkbox_label"><input type="checkbox" data-field="swipes" checked><span>다른 답변(스와이프)에서도 바꾸기</span></label>
        <label class="checkbox_label"><input type="checkbox" data-field="whole"><span>단어 단위로만</span></label>
        <div class="stqa_replace_range"><span>범위 #</span><input class="text_pole" data-field="start" type="number" min="0" inputmode="numeric"><span>~ #</span><input class="text_pole" data-field="end" type="number" min="0" inputmode="numeric"></div>
        <div class="stqa_replace_count"><i class="fa-solid fa-chevron-right"></i><span></span><label class="checkbox_label stqa_replace_all" hidden><input type="checkbox" checked><span>전체</span></label></div>
        <label class="checkbox_label stqa_only" hidden><input type="checkbox"><span>바뀔 문장만 보기</span></label>
        <div class="stqa_replace_preview" hidden></div>
        <div class="stqa_replace_undo"></div>`;
    const field = name => content.querySelector(`[data-field="${name}"]`);
    // The range starts out as the whole chat (empty boxes: its first / last message)
    field('start').placeholder = '0';
    field('end').placeholder = String(chat.length - 1);
    const number = (name) => {
        const value = field(name).value.trim();
        return value === '' || !Number.isFinite(Number(value)) ? null : Math.max(0, Math.floor(Number(value)));
    };
    const optionsNow = () => ({ swipes: field('swipes').checked, whole: field('whole').checked, start: number('start'), end: number('end') });
    // What the places found depend on (other options: other places)
    const optionsKey = options => JSON.stringify(options);
    const list = content.querySelector('.stqa_replace_preview');
    const counter = content.querySelector('.stqa_replace_count');
    // The places are folded under the count; tapping it shows them all (drawn only while shown)
    let unfolded = false;
    const only = content.querySelector('.stqa_only');
    let baseline = null;
    let matches = null;
    only.querySelector('input').onchange = event => {
        list.classList.toggle('stqa_only_changes', event.target.checked);
        draw();
    };
    // Places unticked in the list: left as they are (for the word and swipes choice they were made for)
    const skipped = new Set();
    let skippedFor = '';
    let total = 0;
    const allBox = counter.querySelector('.stqa_replace_all input');
    const showCount = () => {
        counter.querySelector('span').textContent = total ? (skipped.size ? `${total - skipped.size}/${total}곳` : `${total}곳`) : '0곳';
        allBox.checked = !skipped.size;
    };
    const draw = () => {
        const word = field('find').value;
        list.dataset.word = word;
        if (unfolded && word) baseline ??= textsOf(chat);
        only.hidden = !unfolded || !word;
        drawPreview(list, unfolded && word ? (matches ??= previewOf(chat, word, optionsNow())) : [], field('to').value, skipped, showCount);
        list.hidden = !unfolded || !word;
        counter.classList.toggle('stqa_open', unfolded);
        counter.querySelector('.stqa_replace_all').hidden = !unfolded || !total;
    };
    let timer = null;
    const update = () => {
        clearTimeout(timer);
        // A long chat is searched once typing pauses
        timer = setTimeout(() => {
            const word = field('find').value;
            const options = optionsNow();
            // Another word (or other texts searched): the places are other places
            if (skippedFor !== `${optionsKey(options)}|${word}`) {
                matches = null;
                skipped.clear();
                skippedFor = `${optionsKey(options)}|${word}`;
            }
            total = word ? countIn(chat, word, options) : 0;
            counter.hidden = !word;
            showCount();
            draw();
        }, chat.length > 300 ? 250 : 80);
    };
    counter.hidden = true;
    counter.addEventListener('click', (event) => {
        if (event.target.closest('.stqa_replace_all')) {
            return;
        }
        unfolded = !unfolded;
        draw();
    });
    // 전체: every place ticked, or none
    allBox.addEventListener('change', (event) => {
        event.stopPropagation();
        skipped.clear();
        allBox.checked || previewOf(chat, field('find').value, optionsNow()).forEach(place => skipped.add(place.id));
        showCount();
        draw();
    });
    const onField = event => {
        if (event.target === field('to')) {
            list.stqaReplacement = event.target.value;
            for (const ins of list.querySelectorAll('ins')) ins.textContent = list.stqaReplacement;
        } else if (event.target.matches('[data-field]')) {
            matches = null;
            update();
        }
    };
    content.addEventListener('input', onField);
    content.addEventListener('change', onField);
    // Changes made earlier in this chat (until the page is reloaded): each can be taken back
    const undoBox = content.querySelector('.stqa_replace_undo');
    let popup = null;
    for (const record of done.filter(entry => entry.chatId === chatId).reverse()) {
        const row = document.createElement('div');
        row.className = 'stqa_replace_done';
        row.innerHTML = '<span></span><div class="menu_button menu_button_icon" title="되돌리기"><i class="fa-solid fa-rotate-left"></i></div>';
        row.querySelector('span').textContent = `${record.word} → ${record.replacement || '(지움)'} · ${record.count}곳`;
        row.querySelector('.menu_button').addEventListener('click', () => {
            popup?.complete(null);
            runUndo(record);
        });
        undoBox.append(row);
    }
    popup = new Popup(content, POPUP_TYPE.CONFIRM, '', { okButton: '바꾸기', cancelButton: '취소' });
    const shown = popup.show();
    setTimeout(() => field('find').focus());
    const confirmed = await shown;
    // (A search still waiting for the typing to pause: the window is closed)
    clearTimeout(timer);
    if (!confirmed) {
        return;
    }
    // Another chat opened, or a reply started, while the window was up: nothing is touched
    if (chatKey() !== chatId || SillyTavern.getContext().chat !== chat) {
        toastr.warning('그사이 채팅이 바뀌어서 바꾸지 않았습니다.', TITLE);
        return;
    }
    if (isGenerating()) {
        toastr.warning('답변을 만드는 중에는 바꿀 수 없습니다.', TITLE);
        return;
    }
    const word = field('find').value;
    const replacement = field('to').value;
    const options = optionsNow();
    // The typing may still have been waiting to be searched: what was unticked for another word doesn't count
    skippedFor === `${optionsKey(options)}|${word}` || skipped.clear();
    const count = word && word !== replacement ? countIn(chat, word, options) - skipped.size : 0;
    if (count <= 0) {
        word && toastr.info(word === replacement ? '찾을 문구와 새 문구가 같습니다.' : skipped.size ? '바꿀 항목을 하나 이상 선택해 주세요.' : '찾은 곳이 없습니다.', TITLE);
        return;
    }
    if (!field('start').validity.valid || !field('end').validity.valid || [options.start, options.end].some(n => n !== null && n >= chat.length)) {
        toastr.warning('메시지 번호를 확인하세요. 변경하지 않았습니다.', TITLE);
        return;
    }
    const before = textsOf(chat);
    if (baseline && (before.size !== baseline.size || [...baseline].some(([key, value]) => before.get(key) !== value))) {
        toastr.warning('미리보기 이후 대화가 바뀌었습니다. 다시 확인해 주세요.', TITLE);
        return;
    }
    const marked = markedCurrent(chat);
    inRange(chat, options).forEach(([message, index]) => {
        let changed = false;
        for (const [holder, key, label] of textSlots(message, options.swipes)) {
            // Each find in turn, the unticked ones left as they are
            const text = holder[key];
            let out = '';
            let from = 0;
            findAll(text, word, options.whole).forEach((at, nth) => {
                out += text.slice(from, at) + (skipped.has(placeId(index, label, nth)) ? word : replacement);
                from = at + word.length;
            });
            const next = out + text.slice(from);
            changed ||= next !== text;
            holder[key] = next;
        }
        // (Nothing replaced here: its copies are left as they are, even if they differ)
        if (!changed) {
            return;
        }
        // The reply on show is kept twice (as the message and as its swipe): both say the same,
        // its translation too (ST's translator writes that on the message only)
        syncShownSwipe(message);
    });
    markCurrent(marked);
    const changes = [];
    for (const [place, after] of textsOf(chat)) {
        if (before.has(place) && before.get(place) !== after) {
            const [index, path] = [Number(place.slice(0, place.indexOf('|'))), place.slice(place.indexOf('|') + 1)];
            changes.push({ index, sentAt: chat[index].send_date, path, before: before.get(place), after });
        }
    }
    const record = { chatId, word, replacement, count, changes };
    done.push(record);
    await context.saveChat();
    await context.reloadCurrentChat();
    // ST's save doesn't say when it failed: the chat read back tells (none of the changes is there then)
    const now = SillyTavern.getContext().chat;
    if (chatKey() === chatId && changes.length && !changes.some(({ index, path, after }) => getText(now[index], path) === after)) {
        done.includes(record) && done.splice(done.indexOf(record), 1);
        toastr.error('바꾼 내용을 저장하지 못했습니다. 잠시 뒤 다시 해 주세요.', TITLE);
        return;
    }
    // Tapping the notice takes it back (the window also lists it until the page is reloaded)
    toastr.success(`${count}곳을 바꿨습니다. 이 알림을 누르면 되돌립니다.`, TITLE, { onclick: () => done.includes(record) && runUndo(record) });
}

export function applyChatReplace() {
    const item = document.getElementById(OPTION_ID);
    if (item) {
        item.hidden = !isOn('chatReplace');
    }
}

export function initChatReplace() {
    const menu = document.querySelector('#options .options-content');
    if (!menu) {
        return;
    }
    const item = document.createElement('a');
    item.id = OPTION_ID;
    item.innerHTML = '<i class="fa-lg fa-solid fa-right-left"></i><span>채팅 단어 바꾸기</span>';
    item.addEventListener('click', () => {
        // Close the Options menu the way its own button does
        if (document.getElementById('options')?.style.display !== 'none') {
            document.getElementById('options_button')?.click();
        }
        openReplace().catch(error => console.error(`[${MODULE}] Replacing failed`, error));
    });
    menu.append(item);
    applyChatReplace();
}
