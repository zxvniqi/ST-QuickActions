// Two things for prompts that are not part of any one prompt preset.
// 공통 프롬프트: one window, opened from the shortcut buttons (and from an icon at the top of the
//   prompt manager), to switch things on and off while chatting:
//   · pieces of text of its own, sent whichever prompt is in use (written here, or copied from an
//     item of the prompt in use);
//   · items of the prompt in use picked to be at hand there (a language toggle, say): their own
//     switches, the same as in the prompt manager.
// 작가 노트 슬롯: author's notes kept by name, in a row over the chat's note: pick one to put it in
//   the chat's note; 저장 writes the note back to it, 새 슬롯 keeps the note as a new one. Under
//   ST's default note, two buttons copy the chat's note to the default and the default to the chat.
import { MODULE, getSettings, isOn } from './settings.js';
import { atStartScreen, isGenerating } from './util.js';

const ctx = () => SillyTavern.getContext();
const TITLE = '편의성 모음';
const save = () => ctx().saveSettingsDebounced();

// ST's prompt manager (Chat Completion): the items of the prompt in use
let openai = null;
try {
    openai = await import('../../../openai.js');
} catch (error) {
    console.warn(`[${MODULE}] Prompt manager not available; prompt items can't be picked`, error);
}

// ---------------------------------------------------------------- 공통 프롬프트

const PROMPT_KEY = 'stqa_shared_';
const SHARED_BUTTON = 'stqa_shared_open';
// ST's own numbers: where an extension's prompt goes, and as whom
const IN_CHAT = 1;
const BEFORE_PROMPT = 2;
const ROLES = Object.freeze(['시스템', '사용자', 'AI']);
let published = 0;

const manager = () => openai?.promptManager ?? null;
const presetName = () => document.getElementById('settings_preset_openai')?.selectedOptions[0]?.textContent.trim() ?? '';

function promptOrder() {
    const pm = manager();
    return pm?.activeCharacter ? pm.getPromptOrderForCharacter(pm.activeCharacter) ?? [] : [];
}

/** The items of the prompt in use: [{ id, name, text, on, entry }] (those ST fills in itself have no text). */
function presetItems() {
    const pm = manager();
    return promptOrder().map((entry) => {
        const prompt = pm.getPromptById(entry.identifier);
        return prompt ? { id: entry.identifier, name: prompt.name ?? entry.identifier, text: prompt.marker ? '' : String(prompt.content ?? ''), on: entry.enabled, entry } : null;
    }).filter(Boolean);
}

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

/** The items picked for a prompt (by its name): their ids. */
function pinsOf(preset) {
    const settings = getSettings();
    if (!settings.sharedPins || typeof settings.sharedPins !== 'object' || Array.isArray(settings.sharedPins)) {
        settings.sharedPins = {};
    }
    return Array.isArray(settings.sharedPins[preset]) ? settings.sharedPins[preset] : [];
}

function setPins(preset, ids) {
    pinsOf(preset);
    const all = getSettings().sharedPins;
    ids.length ? (all[preset] = ids) : delete all[preset];
    save();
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

/** An item of the prompt in use switched, as in the prompt manager (one redraw, saved alongside). */
async function switchPresetItem(item) {
    const pm = manager();
    if (isGenerating()) {
        toastr.info('답변 생성 중에는 바꿀 수 없습니다.', TITLE);
        return;
    }
    item.entry.enabled = !item.entry.enabled;
    const counts = pm.tokenHandler?.getCounts?.();
    if (counts) {
        counts[item.id] = null;
    }
    pm.render();
    await pm.saveServiceSettings();
}

/**
 * The items of the prompt in use, to pick from. `picked`: ids ticked already (several are picked,
 * each tap ticking or unticking); without it one tap picks an item and closes. Returns the item
 * picked (one) or nothing.
 */
async function pickPresetItem(title, picked = null) {
    const { Popup, POPUP_TYPE } = ctx();
    const items = presetItems().filter(item => picked || item.text.trim());
    const root = document.createElement('div');
    root.className = 'stqa_shared stqa_shared_pick';
    root.innerHTML = '<h3></h3><input class="text_pole" type="search" placeholder="찾기"><div class="stqa_shared_list"></div>';
    root.querySelector('h3').textContent = title;
    const list = root.querySelector('.stqa_shared_list');
    const search = root.querySelector('input');
    let chosen = null;
    let popup = null;
    function draw() {
        const query = search.value.trim().toLowerCase();
        list.replaceChildren(...items.filter(item => !query || item.name.toLowerCase().includes(query)).map((item) => {
            const row = document.createElement('div');
            row.className = 'stqa_shared_row';
            row.innerHTML = `<i class="fa-solid ${picked?.has(item.id) ? 'fa-square-check' : picked ? 'fa-square' : 'fa-plus'}"></i><span></span>`;
            row.querySelector('span').textContent = item.name;
            row.addEventListener('click', () => {
                if (picked) {
                    picked.has(item.id) ? picked.delete(item.id) : picked.add(item.id);
                    draw();
                } else {
                    chosen = item;
                    popup.completeAffirmative();
                }
            });
            return row;
        }));
        items.length || list.append('없음');
    }
    search.addEventListener('input', draw);
    draw();
    popup = new Popup(root, POPUP_TYPE.TEXT, '', { okButton: picked ? '확인' : '취소' });
    await popup.show();
    return chosen;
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

export async function openShared() {
    if (!isOn('sharedPrompts')) {
        return;
    }
    const { Popup, POPUP_TYPE } = ctx();
    const root = document.createElement('div');
    root.className = 'stqa_shared';
    root.innerHTML = `
        <h3>공통 프롬프트</h3>
        <div class="stqa_shared_list" data-list="shared"></div>
        <div class="stqa_shared_tools">
            <div class="menu_button menu_button_icon" data-act="new"><i class="fa-solid fa-plus"></i><span>새로 쓰기</span></div>
            <div class="menu_button menu_button_icon" data-act="copy"><i class="fa-solid fa-file-import"></i><span>프롬프트에서 가져오기</span></div>
        </div>
        <div class="stqa_shared_preset">
            <h4><i class="fa-solid fa-thumbtack"></i> <span></span></h4>
            <div class="stqa_shared_list" data-list="pins"></div>
            <div class="stqa_shared_tools">
                <div class="menu_button menu_button_icon" data-act="pin"><i class="fa-solid fa-list-check"></i><span>항목 고르기</span></div>
            </div>
        </div>`;
    const [shared, pins] = ['shared', 'pins'].map(name => root.querySelector(`[data-list="${name}"]`));
    const switchIcon = on => `<i class="fa-solid ${on ? 'fa-toggle-on' : 'fa-toggle-off'}" data-act="toggle"></i>`;
    function draw() {
        shared.replaceChildren(...sharedItems().map((item, index) => {
            const row = document.createElement('div');
            row.className = `stqa_shared_row${item.on ? '' : ' stqa_shared_off'}`;
            row.dataset.index = index;
            row.innerHTML = `${switchIcon(item.on)}<span></span><div class="menu_button menu_button_icon fa-solid fa-pencil" data-act="edit" title="고치기"></div>`;
            row.querySelector('span').textContent = item.name;
            return row;
        }));
        const preset = presetName();
        const all = manager() ? presetItems() : [];
        root.querySelector('.stqa_shared_preset').hidden = !all.length;
        root.querySelector('[data-act="copy"]').hidden = !all.length;
        root.querySelector('h4 span').textContent = preset;
        const pinned = pinsOf(preset);
        pins.replaceChildren(...all.filter(item => pinned.includes(item.id)).map((item) => {
            const row = document.createElement('div');
            row.className = `stqa_shared_row${item.on ? '' : ' stqa_shared_off'}`;
            row.dataset.id = item.id;
            row.innerHTML = `${switchIcon(item.on)}<span></span>`;
            row.querySelector('span').textContent = item.name;
            return row;
        }));
    }
    root.addEventListener('click', async (event) => {
        const act = event.target.closest('[data-act]')?.dataset.act;
        const row = event.target.closest('.stqa_shared_row');
        if (!act) {
            return;
        }
        if (act === 'toggle' && row?.dataset.index !== undefined) {
            const item = sharedItems()[Number(row.dataset.index)];
            item.on = !item.on;
            sharedChanged();
        } else if (act === 'toggle' && row) {
            // (Shown switched at once; the prompt is saved meanwhile)
            const item = presetItems().find(one => one.id === row.dataset.id);
            const saved = item && switchPresetItem(item);
            draw();
            await saved;
        } else if (act === 'edit') {
            await editShared(Number(row.dataset.index));
        } else if (act === 'new') {
            await editShared(sharedItems().length);
        } else if (act === 'copy') {
            const item = await pickPresetItem('가져올 항목');
            if (item) {
                sharedItems().push({ name: item.name, text: item.text, pos: 'd', depth: 4, role: 0, on: true });
                sharedChanged();
            }
        } else if (act === 'pin') {
            const preset = presetName();
            const picked = new Set(pinsOf(preset));
            await pickPresetItem('여기서 켜고 끌 항목', picked);
            presetName() === preset && setPins(preset, [...picked]);
        }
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
const COPY_ID = 'stqa_note_copy';
// ST's own controls: the chat's note and the default note, field by field
const CHAT_NOTE = Object.freeze({ text: '#extension_floating_prompt', depth: '#extension_floating_depth', interval: '#extension_floating_interval', role: '#extension_floating_role', position: 'extension_floating_position' });
const DEFAULT_NOTE = Object.freeze({ text: '#extension_floating_default', depth: '#extension_default_depth', interval: '#extension_default_interval', role: '#extension_default_role', position: 'extension_default_position' });
// The slot picked last (what 저장 and 삭제 are for), while the note is not any slot as it is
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
    const match = slots.findIndex(slot => sameNote(slot, now));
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
    const changed = current >= 0 && !sameNote(slots[current], readNote(CHAT_NOTE));
    select.replaceChildren(new Option(slots.length ? '슬롯 고르기' : '슬롯 없음', ''), ...slots.map((slot, index) => new Option(index === current && changed ? `${slot.name} (고침)` : slot.name, index)));
    select.value = current >= 0 ? String(current) : '';
    bar.querySelector('[data-act="save"]').classList.toggle('disabled', !changed);
    bar.querySelector('[data-act="delete"]').classList.toggle('disabled', current < 0);
}

function loadSlot(index) {
    const slot = noteSlots()[index];
    const before = readNote(CHAT_NOTE);
    if (!slot || !before || !canChange(true)) {
        drawSlots();
        return;
    }
    const chatId = ctx().getCurrentChatId();
    const was = pickedSlot;
    pickedSlot = index;
    writeNote(CHAT_NOTE, slot);
    drawSlots();
    toastr.info(`'${slot.name}'을(를) 넣었습니다. 이 알림을 누르면 되돌립니다.`, TITLE, {
        onclick: () => {
            if (ctx().getCurrentChatId() === chatId) {
                pickedSlot = was;
                writeNote(CHAT_NOTE, before);
                drawSlots();
            }
        },
    });
}

async function slotAction(act) {
    const slots = noteSlots();
    const now = readNote(CHAT_NOTE);
    const current = currentSlot();
    if (!now) {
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
        toastr.info(`'${gone.name}'을(를) 지웠습니다. 이 알림을 누르면 되돌립니다.`, TITLE, {
            onclick: () => {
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
    const [from, to] = toDefault ? [CHAT_NOTE, DEFAULT_NOTE] : [DEFAULT_NOTE, CHAT_NOTE];
    const note = readNote(from);
    const before = readNote(to);
    if (!note || !before || !canChange(!toDefault)) {
        return;
    }
    const chatId = ctx().getCurrentChatId();
    writeNote(to, note);
    drawSlots();
    toastr.info(`${toDefault ? '기본 노트로 저장했습니다' : '채팅 노트에 넣었습니다'}. 이 알림을 누르면 되돌립니다.`, TITLE, {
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
        document.getElementById(COPY_ID)?.remove();
        return;
    }
    if (!document.getElementById(SLOTS_ID)) {
        const bar = document.createElement('div');
        bar.id = SLOTS_ID;
        bar.innerHTML = `
            <select class="text_pole"></select>
            <div class="menu_button" data-act="save" title="고친 노트를 이 슬롯에 저장">저장</div>
            <div class="menu_button" data-act="new" title="지금 노트를 새 슬롯으로">새 슬롯</div>
            <div class="menu_button fa-solid fa-trash" data-act="delete" title="이 슬롯 지우기"></div>`;
        bar.querySelector('select').addEventListener('change', (event) => {
            event.target.value === '' ? (pickedSlot = -1, drawSlots()) : loadSlot(Number(event.target.value));
        });
        bar.addEventListener('click', (event) => {
            const act = event.target.closest('[data-act]')?.dataset.act;
            act && slotAction(act).catch(error => console.error(`[${MODULE}] Note slot failed`, error));
        });
        text.before(bar);
        text.addEventListener('input', drawSlots);
    }
    drawSlots();
    const defaultText = document.querySelector(DEFAULT_NOTE.text);
    if (defaultText && !document.getElementById(COPY_ID)) {
        const row = document.createElement('div');
        row.id = COPY_ID;
        row.innerHTML = `
            <div class="menu_button" data-to="default">지금 채팅 노트를 기본으로</div>
            <div class="menu_button" data-to="chat">기본 노트를 이 채팅에</div>`;
        row.addEventListener('click', (event) => {
            const to = event.target.closest('[data-to]')?.dataset.to;
            to && copyNote(to === 'default');
        });
        defaultText.before(row);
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
    const managerBox = document.getElementById('completion_prompt_manager');
    managerBox && isOn('sharedPrompts') && observer.observe(managerBox, { childList: true, subtree: true });
    const onChat = () => {
        publish();
        pickedSlot = -1;
        // (ST fills the note's controls for the chat first)
        setTimeout(mountNotes);
    };
    const onReady = () => {
        mountShared();
        mountNotes();
    };
    eventSource.on(eventTypes.CHAT_CHANGED, onChat);
    eventSource.on(eventTypes.APP_READY, onReady);
    eventSource.on(eventTypes.GENERATION_STARTED, publish);
    cleanup = () => {
        observer.disconnect();
        eventSource.removeListener(eventTypes.CHAT_CHANGED, onChat);
        eventSource.removeListener(eventTypes.APP_READY, onReady);
        eventSource.removeListener(eventTypes.GENERATION_STARTED, publish);
        cleanup = null;
    };
}
