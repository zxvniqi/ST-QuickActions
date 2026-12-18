// Two things for prompts that are not part of any one prompt preset.
// 공통 프롬프트: pieces of text sent whichever prompt is in use, each switched on or off on its own.
//   An icon at the top of the prompt manager (with the number switched on) opens their list.
// 작가 노트 슬롯: author's notes kept by name. Chips above the chat's note: a tap puts that slot in
//   the chat's note (text, position, depth, frequency, role), + keeps the note as a new slot, a
//   long press overwrites, renames or deletes. Two arrows by ST's default note copy the chat's note
//   to the default and back.
import { MODULE, getSettings, isOn } from './settings.js';
import { atStartScreen, isGenerating, escapeHtml } from './util.js';

const ctx = () => SillyTavern.getContext();
const TITLE = '편의성 모음';
const save = () => ctx().saveSettingsDebounced();

// ---------------------------------------------------------------- 공통 프롬프트

const PROMPT_KEY = 'stqa_shared_';
const SHARED_BUTTON = 'stqa_shared_open';
// ST's own numbers: where an extension's prompt goes, and as whom
const IN_CHAT = 1;
const BEFORE_PROMPT = 2;
const ROLES = Object.freeze(['시스템', '사용자', 'AI']);
let published = 0;

/** The list as kept, in today's shape (the first version kept only name, text and enabled). */
function sharedItems() {
    const settings = getSettings();
    if (!Array.isArray(settings.sharedItems)) {
        settings.sharedItems = [];
    }
    // (The same list each time, so one held across a window is still the one kept)
    const list = settings.sharedItems;
    for (let index = list.length - 1; index >= 0; index--) {
        const item = list[index];
        if (!item || typeof item.text !== 'string') {
            list.splice(index, 1);
            continue;
        }
        const on = Boolean(item.on ?? item.enabled);
        delete item.enabled;
        Object.assign(item, {
            name: String(item.name ?? ''),
            pos: item.pos === 'f' ? 'f' : 'd',
            depth: Number.isInteger(item.depth) && item.depth >= 0 ? item.depth : 4,
            role: [0, 1, 2].includes(item.role) ? item.role : 0,
            on,
        });
    }
    return list;
}

/** What is switched on handed to ST (and what no longer is, taken back). */
function publish() {
    const context = ctx();
    const items = isOn('sharedPrompts') ? sharedItems() : [];
    items.forEach((item, index) => {
        const text = item.on ? item.text : '';
        context.setExtensionPrompt(`${PROMPT_KEY}${index}`, text, item.pos === 'f' ? BEFORE_PROMPT : IN_CHAT, item.depth, false, item.role);
    });
    for (let index = items.length; index < published; index++) {
        delete context.extensionPrompts[`${PROMPT_KEY}${index}`];
    }
    published = items.length;
}

function showSharedCount() {
    const badge = document.querySelector(`#${SHARED_BUTTON} b`);
    if (badge) {
        const count = sharedItems().filter(item => item.on).length;
        badge.textContent = count;
        badge.hidden = !count;
    }
}

function sharedChanged() {
    publish();
    save();
    showSharedCount();
}

async function editShared(index) {
    const { Popup, POPUP_TYPE, POPUP_RESULT } = ctx();
    const items = sharedItems();
    const item = { ...(items[index] ?? { name: '', text: '', pos: 'd', depth: 4, role: 0, on: true }) };
    const form = document.createElement('div');
    form.className = 'stqa_shared_edit';
    form.innerHTML = `
        <input class="text_pole" placeholder="이름" maxlength="80">
        <textarea class="text_pole" rows="8" placeholder="내용"></textarea>
        <div class="stqa_shared_where">
            <select class="text_pole" data-field="pos"><option value="d">채팅 안 깊이</option><option value="f">프롬프트 맨 앞</option></select>
            <input class="text_pole" type="number" inputmode="numeric" min="0" max="999" data-field="depth">
            <select class="text_pole" data-field="role">${ROLES.map((name, role) => `<option value="${role}">${name}</option>`).join('')}</select>
        </div>`;
    const name = form.querySelector('input');
    const text = form.querySelector('textarea');
    const [pos, depth, role] = ['pos', 'depth', 'role'].map(field => form.querySelector(`[data-field="${field}"]`));
    name.value = item.name;
    text.value = item.text;
    pos.value = item.pos;
    depth.value = item.depth;
    role.value = item.role;
    const showDepth = () => { depth.hidden = pos.value !== 'd'; };
    pos.addEventListener('change', showDepth);
    showDepth();
    const fresh = index >= items.length;
    const popup = new Popup(form, POPUP_TYPE.CONFIRM, '', {
        okButton: '저장', cancelButton: '취소',
        customButtons: fresh ? [] : [{ text: '삭제', result: POPUP_RESULT.CUSTOM1, classes: ['stqa_shared_delete'] }],
    });
    const result = await popup.show();
    if (!isOn('sharedPrompts')) {
        return;
    }
    if (result === POPUP_RESULT.CUSTOM1) {
        const [gone] = items.splice(index, 1);
        sharedChanged();
        toastr.info('지웠습니다. 이 알림을 누르면 되돌립니다.', TITLE, {
            onclick: () => {
                sharedItems().splice(index, 0, gone);
                sharedChanged();
            },
        });
    } else if (result === POPUP_RESULT.AFFIRMATIVE && text.value.trim()) {
        const number = Number(depth.value);
        items[index] = {
            name: name.value.trim() || text.value.trim().slice(0, 20),
            text: text.value,
            pos: pos.value === 'f' ? 'f' : 'd',
            depth: Number.isInteger(number) && number >= 0 ? number : 4,
            role: Number(role.value),
            on: item.on,
        };
        sharedChanged();
    }
}

async function openShared() {
    const { Popup, POPUP_TYPE } = ctx();
    const root = document.createElement('div');
    root.className = 'stqa_shared';
    root.innerHTML = '<h3>공통 프롬프트</h3><div class="stqa_shared_list"></div><div class="menu_button menu_button_icon fa-solid fa-plus stqa_shared_add" title="새로 만들기"></div>';
    const list = root.querySelector('.stqa_shared_list');
    function draw() {
        list.replaceChildren(...sharedItems().map((item, index) => {
            const row = document.createElement('div');
            row.className = 'stqa_shared_row';
            row.innerHTML = `
                <i class="fa-solid ${item.on ? 'fa-toggle-on' : 'fa-toggle-off'}" data-act="toggle"></i>
                <span>${escapeHtml(item.name)}</span>
                <small>${item.pos === 'f' ? '앞' : `@${item.depth}`}</small>
                <div class="menu_button menu_button_icon fa-solid fa-pencil" data-act="edit" title="고치기"></div>`;
            row.classList.toggle('stqa_shared_off', !item.on);
            row.dataset.index = index;
            return row;
        }));
    }
    list.addEventListener('click', async (event) => {
        const act = event.target.closest('[data-act]')?.dataset.act;
        const index = Number(event.target.closest('.stqa_shared_row')?.dataset.index);
        if (act === 'toggle') {
            const item = sharedItems()[index];
            item.on = !item.on;
            sharedChanged();
        } else if (act === 'edit') {
            await editShared(index);
        }
        draw();
    });
    root.querySelector('.stqa_shared_add').addEventListener('click', async () => {
        await editShared(sharedItems().length);
        draw();
    });
    draw();
    await new Popup(root, POPUP_TYPE.TEXT, '', { okButton: '닫기' }).show();
}

/** The icon in the prompt manager's top row (ST draws that row anew often). */
function mountShared() {
    const old = document.getElementById(SHARED_BUTTON);
    const header = document.querySelector('#completion_prompt_manager .completion_prompt_manager_header_advanced');
    if (!isOn('sharedPrompts') || !header) {
        old?.remove();
        return;
    }
    if (old && header.contains(old)) {
        return;
    }
    old?.remove();
    const button = document.createElement('div');
    button.id = SHARED_BUTTON;
    button.className = 'menu_button menu_button_icon';
    button.title = '공통 프롬프트';
    button.innerHTML = '<i class="fa-solid fa-layer-group"></i><b hidden></b>';
    button.addEventListener('click', (event) => {
        event.stopPropagation();
        openShared().catch(error => console.error(`[${MODULE}] Shared prompts failed`, error));
    });
    header.append(button);
    showSharedCount();
}

// ---------------------------------------------------------------- 작가 노트 슬롯

const SLOTS_ID = 'stqa_note_slots';
const SLOT_MENU = 'stqa_note_menu';
const COPY_CLASS = 'stqa_note_copy';
const LONG_PRESS = 500;
// ST's own controls: the chat's note and the default note, field by field
const CHAT_NOTE = Object.freeze({ text: '#extension_floating_prompt', depth: '#extension_floating_depth', interval: '#extension_floating_interval', role: '#extension_floating_role', position: 'extension_floating_position' });
const DEFAULT_NOTE = Object.freeze({ text: '#extension_floating_default', depth: '#extension_default_depth', interval: '#extension_default_interval', role: '#extension_default_role', position: 'extension_default_position' });

function noteSlots() {
    const settings = getSettings();
    settings.noteSlotItems = (Array.isArray(settings.noteSlotItems) ? settings.noteSlotItems : []).filter(slot => slot && typeof slot.text === 'string');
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
        if (element && value !== '' && value !== undefined) {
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
    set(fields.role, note.role, 'change');
    const radio = document.querySelector(`input[name="${fields.position}"][value="${note.position}"]`);
    if (radio && !radio.checked) {
        radio.checked = true;
        radio.dispatchEvent(new Event('change', { bubbles: true }));
    }
}

const sameNote = (a, b) => ['text', 'depth', 'interval', 'role', 'position'].every(key => String(a?.[key] ?? '') === String(b?.[key] ?? ''));
const chatOpen = () => !atStartScreen() && Boolean(ctx().getCurrentChatId());

function canChange() {
    if (isGenerating()) {
        toastr.info('답변 생성 중에는 바꿀 수 없습니다.', TITLE);
        return false;
    }
    return true;
}

function drawSlots() {
    const bar = document.getElementById(SLOTS_ID);
    if (!bar) {
        return;
    }
    const now = readNote(CHAT_NOTE);
    bar.replaceChildren(...noteSlots().map((slot, index) => {
        const chip = document.createElement('div');
        chip.className = 'stqa_note_slot';
        chip.textContent = slot.name;
        chip.dataset.index = index;
        chip.classList.toggle('stqa_note_on', sameNote(slot, now));
        return chip;
    }));
    const add = document.createElement('div');
    add.className = 'stqa_note_slot fa-solid fa-plus';
    add.title = '지금 노트를 슬롯으로 저장';
    add.dataset.index = 'add';
    bar.append(add);
}

function closeSlotMenu() {
    document.getElementById(SLOT_MENU)?.remove();
}

function openSlotMenu(chip, index) {
    closeSlotMenu();
    const menu = document.createElement('div');
    menu.id = SLOT_MENU;
    menu.innerHTML = `
        <div class="menu_button menu_button_icon fa-solid fa-floppy-disk" data-act="save" title="지금 노트로 덮어쓰기"></div>
        <div class="menu_button menu_button_icon fa-solid fa-pen" data-act="name" title="이름 바꾸기"></div>
        <div class="menu_button menu_button_icon fa-solid fa-trash" data-act="delete" title="삭제"></div>`;
    menu.addEventListener('click', async (event) => {
        const act = event.target.closest('[data-act]')?.dataset.act;
        const slots = noteSlots();
        const slot = slots[index];
        closeSlotMenu();
        if (!act || !slot) {
            return;
        }
        if (act === 'save') {
            const now = readNote(CHAT_NOTE);
            if (now) {
                Object.assign(slot, now);
                toastr.info('슬롯에 저장했습니다.', TITLE);
            }
        } else if (act === 'name') {
            const name = await ctx().Popup.show.input('슬롯 이름', '', slot.name);
            name?.trim() && (slot.name = name.trim());
        } else {
            slots.splice(index, 1);
            toastr.info('슬롯을 지웠습니다. 이 알림을 누르면 되돌립니다.', TITLE, {
                onclick: () => {
                    noteSlots().splice(index, 0, slot);
                    save();
                    drawSlots();
                },
            });
        }
        save();
        drawSlots();
    });
    document.body.append(menu);
    const box = chip.getBoundingClientRect();
    menu.style.left = `${Math.max(6, Math.min(box.left, window.innerWidth - menu.offsetWidth - 6))}px`;
    menu.style.top = `${Math.min(box.bottom + 4, window.innerHeight - menu.offsetHeight - 6)}px`;
}

async function onSlotTap(chip) {
    const slots = noteSlots();
    if (chip.dataset.index === 'add') {
        const now = readNote(CHAT_NOTE);
        const name = now && await ctx().Popup.show.input('슬롯 이름', '');
        if (name?.trim()) {
            slots.push({ name: name.trim(), ...now });
            save();
            drawSlots();
        }
        return;
    }
    const slot = slots[Number(chip.dataset.index)];
    const before = readNote(CHAT_NOTE);
    if (!slot || !before || !canChange()) {
        return;
    }
    if (!chatOpen()) {
        toastr.info('열린 채팅이 없습니다.', TITLE);
        return;
    }
    const chatId = ctx().getCurrentChatId();
    writeNote(CHAT_NOTE, slot);
    drawSlots();
    toastr.info('슬롯을 불러왔습니다. 이 알림을 누르면 되돌립니다.', TITLE, {
        onclick: () => {
            if (ctx().getCurrentChatId() === chatId) {
                writeNote(CHAT_NOTE, before);
                drawSlots();
            }
        },
    });
}

/** The chat's note copied over the default one, or the default over the chat's (undone from the notice). */
function copyNote(toDefault) {
    const [from, to] = toDefault ? [CHAT_NOTE, DEFAULT_NOTE] : [DEFAULT_NOTE, CHAT_NOTE];
    const note = readNote(from);
    const before = readNote(to);
    if (!note || !before || !canChange()) {
        return;
    }
    if (!toDefault && !chatOpen()) {
        toastr.info('열린 채팅이 없습니다.', TITLE);
        return;
    }
    const chatId = ctx().getCurrentChatId();
    writeNote(to, note);
    drawSlots();
    toastr.info(`${toDefault ? '기본 노트로 옮겼습니다' : '채팅 노트로 가져왔습니다'}. 이 알림을 누르면 되돌립니다.`, TITLE, {
        onclick: () => {
            if (toDefault || ctx().getCurrentChatId() === chatId) {
                writeNote(to, before);
                drawSlots();
            }
        },
    });
}

function mountNotes() {
    const text = document.querySelector(CHAT_NOTE.text);
    const on = isOn('noteSlots') && Boolean(text);
    if (!on) {
        document.getElementById(SLOTS_ID)?.remove();
        document.querySelectorAll(`.${COPY_CLASS}`).forEach(button => button.remove());
        closeSlotMenu();
        return;
    }
    if (!document.getElementById(SLOTS_ID)) {
        const bar = document.createElement('div');
        bar.id = SLOTS_ID;
        let timer = 0;
        let pressed = false;
        const press = (chip) => {
            pressed = true;
            openSlotMenu(chip, Number(chip.dataset.index));
        };
        bar.addEventListener('pointerdown', (event) => {
            const chip = event.target.closest('.stqa_note_slot');
            pressed = false;
            clearTimeout(timer);
            if (chip && chip.dataset.index !== 'add') {
                timer = setTimeout(() => press(chip), LONG_PRESS);
            }
        });
        for (const type of ['pointerup', 'pointerleave', 'pointercancel', 'scroll']) {
            bar.addEventListener(type, () => clearTimeout(timer));
        }
        bar.addEventListener('contextmenu', (event) => {
            const chip = event.target.closest('.stqa_note_slot');
            if (chip && chip.dataset.index !== 'add') {
                event.preventDefault();
                clearTimeout(timer);
                press(chip);
            }
        });
        bar.addEventListener('click', (event) => {
            const chip = event.target.closest('.stqa_note_slot');
            if (pressed) {
                pressed = false;
                return;
            }
            closeSlotMenu();
            chip && onSlotTap(chip).catch(error => console.error(`[${MODULE}] Note slot failed`, error));
        });
        text.before(bar);
        text.addEventListener('input', drawSlots);
    }
    drawSlots();
    const header = document.querySelector(DEFAULT_NOTE.text)?.closest('.inline-drawer')?.querySelector('.inline-drawer-header');
    if (header && !header.querySelector(`.${COPY_CLASS}`)) {
        for (const [toDefault, icon, title] of [[true, 'fa-arrow-down', '채팅 노트를 기본 노트로'], [false, 'fa-arrow-up', '기본 노트를 채팅 노트로']]) {
            const button = document.createElement('div');
            button.className = `menu_button menu_button_icon fa-solid ${icon} ${COPY_CLASS}`;
            button.title = title;
            button.addEventListener('click', (event) => {
                event.stopPropagation();
                copyNote(toDefault);
            });
            header.querySelector('.inline-drawer-icon')?.before(button);
        }
    }
}

// ----------------------------------------------------------------

let cleanup = null;

export function applyWritingSlots() {
    cleanup?.();
    publish();
    mountShared();
    mountNotes();
    if (!isOn('sharedPrompts') && !isOn('noteSlots')) {
        return;
    }
    const { eventSource, eventTypes } = ctx();
    const observer = new MutationObserver(mountShared);
    const manager = document.getElementById('completion_prompt_manager');
    manager && isOn('sharedPrompts') && observer.observe(manager, { childList: true, subtree: true });
    const onChat = () => {
        publish();
        closeSlotMenu();
        // (ST fills the note's controls for the chat first)
        setTimeout(mountNotes);
    };
    const onReady = () => {
        mountShared();
        mountNotes();
    };
    const onOutside = event => event.target.closest(`#${SLOT_MENU}, #${SLOTS_ID}`) || closeSlotMenu();
    eventSource.on(eventTypes.CHAT_CHANGED, onChat);
    eventSource.on(eventTypes.APP_READY, onReady);
    eventSource.on(eventTypes.GENERATION_STARTED, publish);
    document.addEventListener('pointerdown', onOutside, true);
    cleanup = () => {
        observer.disconnect();
        eventSource.removeListener(eventTypes.CHAT_CHANGED, onChat);
        eventSource.removeListener(eventTypes.APP_READY, onReady);
        eventSource.removeListener(eventTypes.GENERATION_STARTED, publish);
        document.removeEventListener('pointerdown', onOutside, true);
        cleanup = null;
    };
}
