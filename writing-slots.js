// 작가 노트 슬롯: author's notes kept by name, in two rows over the chat's note: pick a slot to put
// it in the chat's note; 저장 writes the note back to it, 새 슬롯 keeps the note as a new one, 다른
// 채팅에서 takes the note of another chat of this character. Over ST's default note, two buttons
// copy the chat's note to the default and the default to the chat. Each is undone from its notice.
import { MODULE, getSettings, isOn } from './settings.js';
import { atStartScreen, isGenerating } from './util.js';
import { listChats } from './chat-api.js';

const ctx = () => SillyTavern.getContext();
const TITLE = '편의성 모음';
const save = () => ctx().saveSettingsDebounced();

const SLOTS_ID = 'stqa_note_slots';
const COPY_ID = 'stqa_note_copy';
// ST's own controls: the chat's note and the default note, field by field
const CHAT_NOTE = Object.freeze({ text: '#extension_floating_prompt', depth: '#extension_floating_depth', interval: '#extension_floating_interval', role: '#extension_floating_role', position: 'extension_floating_position' });
const DEFAULT_NOTE = Object.freeze({ text: '#extension_floating_default', depth: '#extension_default_depth', interval: '#extension_default_interval', role: '#extension_default_role', position: 'extension_default_position' });
// The slot picked last (what 저장 and the bin are for), while the note is not any slot as it is
let pickedSlot = -1;

function noteSlots() {
    const settings = getSettings();
    if (!Array.isArray(settings.noteSlotItems)) {
        settings.noteSlotItems = [];
    }
    return settings.noteSlotItems;
}

/** A note as its controls show it (null: the controls are not there). */
function readNote(fields) {
    const text = document.querySelector(fields.text);
    if (!text) {
        return null;
    }
    return {
        text: text.value,
        depth: document.querySelector(fields.depth)?.value ?? '',
        interval: document.querySelector(fields.interval)?.value ?? '',
        role: document.querySelector(fields.role)?.value ?? '',
        position: document.querySelector(`input[name="${fields.position}"]:checked`)?.value ?? '',
    };
}

/** A note put in its controls, which tell ST of it as typing would (so ST saves and counts as usual). */
function writeNote(fields, note) {
    const set = (selector, value, type) => {
        const element = document.querySelector(selector);
        if (element && value !== '' && value !== undefined && value !== null) {
            element.value = value;
            element.dispatchEvent(new Event(type, { bubbles: true }));
        }
    };
    const text = document.querySelector(fields.text);
    if (text) {
        text.value = note.text ?? '';
        text.dispatchEvent(new Event('input', { bubbles: true }));
    }
    set(fields.depth, note.depth, 'input');
    set(fields.interval, note.interval, 'input');
    // (ST hears its role picker by 'input')
    set(fields.role, note.role, 'input');
    const radio = document.querySelector(`input[name="${fields.position}"][value="${note.position}"]`);
    if (radio && !radio.checked) {
        radio.checked = true;
        radio.dispatchEvent(new Event('change', { bubbles: true }));
    }
}

const sameNote = (a, b) => ['text', 'depth', 'interval', 'role', 'position'].every(key => String(a?.[key] ?? '') === String(b?.[key] ?? ''));
const chatOpen = () => !atStartScreen() && Boolean(ctx().getCurrentChatId());

function canChange(needsChat) {
    if (isGenerating()) {
        toastr.info('답변 생성 중에는 바꿀 수 없습니다.', TITLE);
        return false;
    }
    if (needsChat && !chatOpen()) {
        toastr.info('열린 채팅이 없습니다.', TITLE);
        return false;
    }
    return true;
}

/** The slot the note is now (as it is), else the one picked last. */
function currentSlot() {
    const slots = noteSlots();
    const now = readNote(CHAT_NOTE);
    if (slots[pickedSlot] && sameNote(slots[pickedSlot], now)) return pickedSlot;
    const match = slots.findIndex(slot => sameNote(slot, now));
    // (The slot the note is counts as picked: edited from here on, it is that slot's edit to save)
    if (match >= 0) {
        pickedSlot = match;
    }
    return match >= 0 ? match : (pickedSlot < slots.length ? pickedSlot : -1);
}

function drawSlots() {
    const bar = document.getElementById(SLOTS_ID);
    if (!bar) {
        return;
    }
    const slots = noteSlots();
    const select = bar.querySelector('select');
    const current = currentSlot();
    const edited = current >= 0 && !sameNote(slots[current], readNote(CHAT_NOTE));
    select.replaceChildren(new Option(slots.length ? '슬롯 고르기' : '슬롯 없음', ''), ...slots.map((slot, index) => new Option(index === current && edited ? `${slot.name} (수정됨)` : slot.name, index)));
    select.value = current >= 0 ? String(current) : '';
    bar.querySelector('[data-act="save"]').classList.toggle('stqa_note_off', !edited);
    bar.querySelector('[data-act="delete"]').classList.toggle('stqa_note_off', current < 0);
}

function noteOwner() {
    const c = ctx();
    return JSON.stringify([c.groupId ?? null, c.characters?.[c.characterId]?.avatar ?? c.characterId, c.getCurrentChatId()]);
}

function undoNote(fields, before, restored) {
    const owner = noteOwner();
    const applied = readNote(fields);
    let restoredOnce = false;
    return async () => {
        const now = readNote(fields);
        if (restoredOnce) return;
        if (!now || owner !== noteOwner()) {
            toastr.info('채팅이 바뀌어 노트를 되돌리지 않았습니다.', TITLE);
            return;
        }
        if (!sameNote(now, applied)) {
            const { Popup, POPUP_TYPE, POPUP_RESULT } = ctx();
            const box = document.createElement('div');
            box.className = 'stqa_review';
            box.innerHTML = '<h3>수정한 노트를 되돌릴까요?</h3><strong>지금 쓴 노트</strong><div></div><strong>이전 노트</strong><div></div>';
            box.querySelectorAll('div').forEach((el, i) => {
                const n = i ? before : now;
                el.textContent = [n.text || '(빈 노트)', n.depth && `깊이 ${n.depth} · 간격 ${n.interval}`, n.role !== before.role && '역할 변경', n.position !== before.position && '위치 변경'].filter(Boolean).join('\n');
            });
            const result = await new Popup(box, POPUP_TYPE.CONFIRM, '', {
                okButton: '이전 노트로 되돌리기', cancelButton: '지금 쓴 노트 유지',
            }).show();
            if (result !== POPUP_RESULT.AFFIRMATIVE) return;
        }
        if (owner !== noteOwner() || !sameNote(readNote(fields), now) || !canChange(fields === CHAT_NOTE)) return;
        restoredOnce = true;
        writeNote(fields, before);
        restored?.();
    };
}

/** A note put in the chat's note, undone from the notice. */
function putInChat(note, said, picked = pickedSlot) {
    const before = readNote(CHAT_NOTE);
    if (!before || !canChange(true)) {
        drawSlots();
        return;
    }
    const was = noteSlots()[pickedSlot];
    pickedSlot = picked;
    writeNote(CHAT_NOTE, note);
    drawSlots();
    toastr.success(`${said} 이 알림을 누르면 되돌립니다.`, TITLE, {
        onclick: undoNote(CHAT_NOTE, before, () => {
            pickedSlot = noteSlots().indexOf(was);
            drawSlots();
        }),
    });
}

/** The note of another chat of this character, picked from a list of its chats. */
async function loadFromChat() {
    const context = ctx();
    const { Popup, POPUP_TYPE } = context;
    const character = context.groupId ? null : context.characters[context.characterId];
    if (!character) {
        toastr.info('캐릭터 채팅에서만 쓸 수 있습니다.', TITLE);
        return;
    }
    const here = context.getCurrentChatId();
    const owner = noteOwner();
    const chats = await listChats(character.avatar);
    if (!chats) {
        toastr.error('채팅 목록을 읽지 못했습니다.', TITLE);
        return;
    }
    const others = chats.filter(chat => chat.name !== here);
    if (!others.length) {
        toastr.info('다른 채팅이 없습니다.', TITLE);
        return;
    }
    const root = document.createElement('div');
    root.className = 'stqa_note_chats';
    root.innerHTML = '<h3>다른 채팅의 작가 노트</h3><div></div>';
    let chosen = null;
    let popup = null;
    /** A chat's note (read once): { text, depth, interval, role, position }, '' (it has none) or null (not read). */
    const read = new Map();
    const noteOf = async (name) => {
        if (!read.has(name)) {
            let note = null;
            try {
                const response = await fetch('/api/chats/get', {
                    method: 'POST',
                    headers: context.getRequestHeaders(),
                    body: JSON.stringify({ ch_name: character.name, file_name: name, avatar_url: character.avatar }),
                });
                const lines = response.ok ? await response.json() : null;
                const metadata = Array.isArray(lines) ? lines[0]?.chat_metadata : null;
                note = !metadata ? null : !String(metadata.note_prompt ?? '').trim() ? ''
                    : { text: metadata.note_prompt, depth: metadata.note_depth, interval: metadata.note_interval, role: metadata.note_role, position: metadata.note_position };
            } catch (error) {
                console.error(`[${MODULE}] Reading the other chat failed`, error);
            }
            read.set(name, note);
        }
        return read.get(name);
    };
    root.lastElementChild.append(...others.map((chat) => {
        const row = document.createElement('div');
        row.className = 'stqa_note_chat';
        row.innerHTML = '<div class="stqa_note_chat_head"><span></span><small></small><i class="fa-solid fa-chevron-down"></i></div><div class="stqa_note_chat_body" hidden></div>';
        row.querySelector('span').textContent = chat.name;
        row.querySelector('small').textContent = chat.moment?.isValid?.() ? chat.moment.format('YYYY.MM.DD') : '';
        const body = row.querySelector('.stqa_note_chat_body');
        // A tap unfolds the chat's note (read then); the button under it takes it
        row.querySelector('.stqa_note_chat_head').addEventListener('click', async () => {
            body.hidden = !body.hidden;
            row.querySelector('i').className = `fa-solid ${body.hidden ? 'fa-chevron-down' : 'fa-chevron-up'}`;
            if (body.hidden || body.childElementCount) {
                return;
            }
            body.textContent = '읽는 중…';
            const note = await noteOf(chat.name);
            if (!note) {
                body.textContent = note === '' ? '작가 노트가 없습니다.' : '읽지 못했습니다.';
                return;
            }
            const text = document.createElement('div');
            text.className = 'stqa_note_chat_text';
            text.textContent = note.text;
            const take = document.createElement('div');
            take.className = 'menu_button';
            take.textContent = '이 노트 넣기';
            take.addEventListener('click', () => {
                chosen = { name: chat.name, note };
                popup.completeAffirmative();
            });
            body.replaceChildren(text, take);
        });
        return row;
    }));
    popup = new Popup(root, POPUP_TYPE.TEXT, '', { okButton: '취소', allowVerticalScrolling: true });
    await popup.show();
    if (!chosen || noteOwner() !== owner) {
        return;
    }
    putInChat(chosen.note, `'${chosen.name}'의 작가 노트를 넣었습니다.`, -1);
}

async function slotAction(act) {
    const slots = noteSlots();
    const now = readNote(CHAT_NOTE);
    const current = currentSlot();
    if (!now) {
        return;
    }
    if (act === 'other') {
        await loadFromChat();
        return;
    }
    if (act === 'new') {
        const name = await ctx().Popup.show.input('새 슬롯 이름', '');
        if (name?.trim()) {
            slots.push({ name: name.trim(), ...now });
            pickedSlot = slots.length - 1;
        }
    } else if (act === 'save' && slots[current]) {
        Object.assign(slots[current], now);
        toastr.info(`'${slots[current].name}'에 저장했습니다.`, TITLE);
    } else if (act === 'delete' && slots[current]) {
        const [gone] = slots.splice(current, 1);
        pickedSlot = -1;
        toastr.success(`'${gone.name}'을(를) 지웠습니다. 이 알림을 누르면 되돌립니다.`, TITLE, {
            onclick: () => {
                if (noteSlots().includes(gone)) return;
                if (pickedSlot >= current) pickedSlot++;
                noteSlots().splice(current, 0, gone);
                save();
                drawSlots();
            },
        });
    }
    save();
    drawSlots();
}

/** The chat's note copied over the default one, or the default over the chat's (undone from the notice). */
function copyNote(toDefault) {
    if (!toDefault) {
        const note = readNote(DEFAULT_NOTE);
        note && putInChat(note, '기본 노트를 이 채팅에 넣었습니다.', -1);
        return;
    }
    const note = readNote(CHAT_NOTE);
    const before = readNote(DEFAULT_NOTE);
    if (!note || !before || !canChange(false)) {
        return;
    }
    writeNote(DEFAULT_NOTE, note);
    toastr.success('기본 노트로 저장했습니다. 이 알림을 누르면 되돌립니다.', TITLE, { onclick: undoNote(DEFAULT_NOTE, before) });
}

function mountNotes() {
    const text = document.querySelector(CHAT_NOTE.text);
    if (!isOn('noteSlots') || !text) {
        document.getElementById(SLOTS_ID)?.remove();
        document.getElementById(COPY_ID)?.remove();
        return;
    }
    if (!document.getElementById(SLOTS_ID)) {
        const bar = document.createElement('div');
        bar.id = SLOTS_ID;
        bar.innerHTML = `
            <div class="stqa_note_row">
                <select class="text_pole"></select>
                <div class="menu_button fa-solid fa-trash" data-act="delete" title="이 슬롯 지우기"></div>
            </div>
            <div class="stqa_note_row">
                <div class="menu_button" data-act="save" title="고친 노트를 이 슬롯에 저장">저장</div>
                <div class="menu_button" data-act="new" title="지금 노트를 새 슬롯으로">새 슬롯</div>
                <div class="menu_button" data-act="other" title="이 캐릭터의 다른 채팅에서 작가 노트 가져오기">다른 채팅에서 가져오기</div>
            </div>`;
        bar.querySelector('select').addEventListener('change', (event) => {
            const index = event.target.value === '' ? -1 : Number(event.target.value);
            const slot = noteSlots()[index];
            if (slot) {
                putInChat(slot, `‘${slot.name}’ 노트를 불러왔습니다.`, index);
            } else {
                pickedSlot = -1;
                drawSlots();
            }
        });
        bar.addEventListener('click', (event) => {
            const act = event.target.closest('[data-act]')?.dataset.act;
            act && slotAction(act).catch(error => console.error(`[${MODULE}] Note slot failed`, error));
        });
        text.before(bar);
        text.addEventListener('input', drawSlots);
        // (Its other controls too: a note differs by them as well)
        for (const selector of [CHAT_NOTE.depth, CHAT_NOTE.interval, CHAT_NOTE.role]) {
            document.querySelector(selector)?.addEventListener('input', drawSlots);
        }
        document.querySelectorAll(`input[name="${CHAT_NOTE.position}"]`).forEach(radio => radio.addEventListener('change', drawSlots));
    }
    drawSlots();
    const defaultText = document.querySelector(DEFAULT_NOTE.text);
    if (defaultText && !document.getElementById(COPY_ID)) {
        const row = document.createElement('div');
        row.id = COPY_ID;
        row.className = 'stqa_note_row';
        row.innerHTML = `
            <div class="menu_button" data-to="default">기본 노트로 저장</div>
            <div class="menu_button" data-to="chat">기본 노트 불러오기</div>`;
        row.addEventListener('click', (event) => {
            const to = event.target.closest('[data-to]')?.dataset.to;
            to && copyNote(to === 'default');
        });
        defaultText.before(row);
    }
}

let cleanup = null;

export function applyWritingSlots() {
    cleanup?.();
    mountNotes();
    if (!isOn('noteSlots')) {
        return;
    }
    const { eventSource, eventTypes } = ctx();
    const onChat = () => {
        pickedSlot = -1;
        // (ST fills the note's controls for the chat first)
        setTimeout(mountNotes);
    };
    eventSource.on(eventTypes.CHAT_CHANGED, onChat);
    eventSource.on(eventTypes.APP_READY, mountNotes);
    cleanup = () => {
        eventSource.removeListener(eventTypes.CHAT_CHANGED, onChat);
        eventSource.removeListener(eventTypes.APP_READY, mountNotes);
        cleanup = null;
    };
}
