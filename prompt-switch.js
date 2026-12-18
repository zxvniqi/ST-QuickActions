// 프롬프트 스위치: a panel over the input, opened and closed by one button (in the shortcut buttons,
// by the input or in the wand menu, as set), to switch prompt pieces on and off while chatting.
// Two parts, each under its own heading with its own buttons:
//   · 늘 함께 보내는 글: pieces of text of its own, sent whichever prompt is in use (written here,
//     or copied from the items of any saved prompt);
//   · 지금 프롬프트의 항목: items of the prompt in use picked to be at hand there (a language
//     toggle, say): their own switches, the same as in the prompt manager.
// Either kind can be put in a folder (picked in its pencil window).
import { MODULE, getSettings, isOn } from './settings.js';
import { isGenerating } from './util.js';

const ctx = () => SillyTavern.getContext();
const TITLE = '편의성 모음';
const NAME = '프롬프트 스위치';
const save = () => ctx().saveSettingsDebounced();

// ST's prompt manager (Chat Completion): the saved prompts and their items
let openai = null;
try {
    openai = await import('../../../openai.js');
} catch (error) {
    console.warn(`[${MODULE}] Prompt manager not available; prompt items can't be picked`, error);
}

export const SWITCH_PLACES = Object.freeze([
    { value: 'shortcut', label: '여는 곳: 바로가기 버튼' },
    { value: 'input', label: '여는 곳: 입력창 버튼' },
    { value: 'wand', label: '여는 곳: 마법봉 메뉴' },
]);

const PROMPT_KEY = 'stqa_shared_';
const PANEL_ID = 'stqa_switch_panel';
const MANAGER_BUTTON = 'stqa_shared_open';
const INPUT_BUTTON = 'stqa_switch_input';
const WAND_BUTTON = 'stqa_switch_wand';
// The folder picker's choice that asks for a new folder's name
const NEW_FOLDER = '\u0000new';
// ST's own numbers: where an extension's prompt goes, and as whom
// The prompt list that is not any one character's (ST's own number for it)
const GLOBAL_ORDER = 100001;
const IN_CHAT = 1;
const BEFORE_PROMPT = 2;
const ROLES = Object.freeze(['시스템', '사용자', 'AI']);
let published = 0;

const escape = text => String(text ?? '').replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
const manager = () => openai?.promptManager ?? null;
const presetName = () => document.getElementById('settings_preset_openai')?.selectedOptions[0]?.textContent.trim() ?? '';
const place = () => (SWITCH_PLACES.some(({ value }) => value === getSettings().sharedPlace) ? getSettings().sharedPlace : 'shortcut');

/** Whether its button belongs in the shortcut buttons now. */
export function switchInShortcuts() {
    return isOn('sharedPrompts') && place() === 'shortcut';
}

function promptOrder() {
    const pm = manager();
    return pm?.activeCharacter ? pm.getPromptOrderForCharacter(pm.activeCharacter) ?? [] : [];
}

/** The items in the list of the prompt in use, in its order: [{ id, name, on, entry }]. */
function currentItems() {
    const pm = manager();
    return promptOrder().map((entry) => {
        const prompt = pm.getPromptById(entry.identifier);
        return prompt ? { id: entry.identifier, name: prompt.name ?? entry.identifier, on: entry.enabled, entry } : null;
    }).filter(Boolean);
}

/** Names of the saved prompts, the one in use first. */
function presetNames() {
    const names = Object.keys(openai?.openai_setting_names ?? {});
    const current = presetName();
    return [...names.filter(name => name === current), ...names.filter(name => name !== current)];
}

/**
 * Every item of a saved prompt that has text of its own: [{ id, name, text }]. Those in its list
 * first, in that order, then the ones it keeps but does not use (ST's own fill-ins, chat history
 * and the like, have no text to copy).
 */
function textsOf(name) {
    const current = name === presetName();
    const preset = current ? manager()?.serviceSettings : openai?.openai_settings?.[openai.openai_setting_names?.[name]];
    const prompts = Array.isArray(preset?.prompts) ? preset.prompts : [];
    const orders = Array.isArray(preset?.prompt_order) ? preset.prompt_order : [];
    // The list ST itself goes by: the one of the character it is on, else the one for everyone
    // (a prompt may also carry an older list, which is not the order its items are sent in)
    const listOf = id => orders.find(entry => entry?.character_id === id && Array.isArray(entry.order) && entry.order.length)?.order;
    const order = current ? promptOrder()
        : listOf(manager()?.activeCharacter?.id) ?? listOf(GLOBAL_ORDER) ?? orders.find(entry => Array.isArray(entry?.order) && entry.order.length)?.order ?? [];
    const rank = new Map(order.map((entry, index) => [entry.identifier, index]));
    return prompts.filter(prompt => prompt && !prompt.marker && String(prompt.content ?? '').trim())
        .map((prompt, index) => ({ id: prompt.identifier, name: prompt.name || prompt.identifier, text: String(prompt.content), at: rank.get(prompt.identifier) ?? 100000 + index }))
        .sort((a, b) => a.at - b.at);
}

/** The texts as kept, in today's shape (the first version kept only name, text and enabled). */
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
            group: String(item.group ?? '').trim(),
            on,
        });
    }
    return list;
}

/** The items picked for a prompt (by its name): [{ id, group }] (kept as bare ids at first). */
function pinsOf(preset) {
    const settings = getSettings();
    if (!settings.sharedPins || typeof settings.sharedPins !== 'object' || Array.isArray(settings.sharedPins)) {
        settings.sharedPins = {};
    }
    const list = Array.isArray(settings.sharedPins[preset]) ? settings.sharedPins[preset] : [];
    list.forEach((pin, index) => {
        list[index] = typeof pin === 'string' ? { id: pin, group: '' } : { id: String(pin?.id ?? ''), group: String(pin?.group ?? '').trim() };
    });
    return list;
}

function setPins(preset, pins) {
    pinsOf(preset);
    const all = getSettings().sharedPins;
    pins.length ? (all[preset] = pins) : delete all[preset];
    save();
}

const foldersInUse = () => [...new Set([...sharedItems().map(item => item.group), ...Object.keys(getSettings().sharedPins ?? {}).flatMap(preset => pinsOf(preset).map(pin => pin.group))].filter(Boolean))];

function folded() {
    const settings = getSettings();
    if (!Array.isArray(settings.sharedFolded)) {
        settings.sharedFolded = [];
    }
    return settings.sharedFolded;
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

function showCount() {
    const badge = document.querySelector(`#${MANAGER_BUTTON} b`);
    if (badge) {
        const count = sharedItems().filter(item => item.on).length;
        badge.textContent = count;
        badge.hidden = !count;
    }
}

function changed() {
    publish();
    save();
    showCount();
    draw();
}

/** An item of the prompt in use switched, as in the prompt manager (one redraw, saved alongside). */
async function switchPresetItem(item) {
    const pm = manager();
    item.entry.enabled = !item.entry.enabled;
    const counts = pm.tokenHandler?.getCounts?.();
    if (counts) {
        counts[item.id] = null;
    }
    pm.render();
    await pm.saveServiceSettings();
}

// ---------------------------------------------------------------- windows

/** The folder picker: none, one of those in use, or a new one (its name asked for beside). */
function folderField(value = '') {
    const names = foldersInUse();
    value && !names.includes(value) && names.push(value);
    return `<label class="stqa_switch_folder"><span><i class="fa-solid fa-folder"></i> 폴더</span>
        <select class="text_pole" data-field="group">
            <option value="">없음</option>
            ${names.map(name => `<option value="${escape(name)}"${name === value ? ' selected' : ''}>${escape(name)}</option>`).join('')}
            <option value="${NEW_FOLDER}">+ 새 폴더</option>
        </select>
        <input class="text_pole" data-field="newGroup" placeholder="새 폴더 이름" maxlength="40" hidden></label>`;
}

function wireFolder(root) {
    const select = root.querySelector('[data-field="group"]');
    const fresh = root.querySelector('[data-field="newGroup"]');
    select?.addEventListener('change', () => {
        fresh.hidden = select.value !== NEW_FOLDER;
        fresh.hidden || fresh.focus();
    });
}

function folderOf(root) {
    const select = root.querySelector('[data-field="group"]');
    return !select ? '' : select.value === NEW_FOLDER ? root.querySelector('[data-field="newGroup"]').value.trim() : select.value;
}

/**
 * Items ticked in a list. `presets`: the saved prompts to pick from (several: a prompt is picked
 * first). `ticked`: ids ticked to start with. Returns { preset, ids, items, group } or null (cancelled).
 */
async function pickItems({ title, hint, ok, presets, ticked = [], listOf, withFolder = false }) {
    const { Popup, POPUP_TYPE, POPUP_RESULT } = ctx();
    const root = document.createElement('div');
    root.className = 'stqa_switch_pick';
    root.innerHTML = `
        <h3></h3>
        <div class="stqa_switch_hint"></div>
        <label class="stqa_switch_folder" data-box="preset"><span><i class="fa-solid fa-file-lines"></i> 프롬프트</span><select class="text_pole" data-field="preset"></select></label>
        <input class="text_pole" type="search" placeholder="찾기">
        <div class="stqa_switch_count"></div>
        <div class="stqa_switch_list"></div>
        ${withFolder ? folderField() : ''}`;
    root.querySelector('h3').textContent = title;
    root.querySelector('.stqa_switch_hint').textContent = hint;
    const select = root.querySelector('[data-field="preset"]');
    const search = root.querySelector('input[type="search"]');
    const list = root.querySelector('.stqa_switch_list');
    select.append(...presets.map(name => new Option(name, name)));
    root.querySelector('[data-box="preset"]').hidden = presets.length < 2;
    wireFolder(root);
    const picked = new Set(ticked);
    let items = [];
    function draw() {
        const query = search.value.trim().toLowerCase();
        const shown = items.filter(item => !query || item.name.toLowerCase().includes(query));
        root.querySelector('.stqa_switch_count').textContent = `${items.length}개 중 ${items.filter(item => picked.has(item.id)).length}개 고름`;
        list.replaceChildren(...shown.map((item) => {
            const row = document.createElement('div');
            row.className = 'stqa_switch_row';
            row.innerHTML = `<i class="fa-solid ${picked.has(item.id) ? 'fa-square-check' : 'fa-square'}"></i><span></span>`;
            row.querySelector('span').textContent = item.name;
            row.addEventListener('click', () => {
                picked.has(item.id) ? picked.delete(item.id) : picked.add(item.id);
                draw();
            });
            return row;
        }));
        shown.length || list.append('없음');
    }
    function load() {
        items = listOf(select.value);
        draw();
    }
    select.addEventListener('change', () => {
        picked.clear();
        load();
    });
    search.addEventListener('input', draw);
    load();
    const result = await new Popup(root, POPUP_TYPE.CONFIRM, '', { okButton: ok, cancelButton: '취소' }).show();
    if (result !== POPUP_RESULT.AFFIRMATIVE) {
        return null;
    }
    return { preset: select.value, ids: items.filter(item => picked.has(item.id)).map(item => item.id), items, group: folderOf(root) };
}

async function editText(index) {
    const { Popup, POPUP_TYPE, POPUP_RESULT } = ctx();
    const items = sharedItems();
    const item = { ...(items[index] ?? { name: '', text: '', pos: 'd', depth: 4, role: 0, group: '', on: true }) };
    const fresh = index >= items.length;
    const form = document.createElement('div');
    form.className = 'stqa_shared_edit';
    form.innerHTML = `
        <h3>${fresh ? '함께 보낼 글 쓰기' : '함께 보낼 글 고치기'}</h3>
        <input class="text_pole" data-field="name" placeholder="이름" maxlength="80">
        <textarea class="text_pole" rows="8" placeholder="내용"></textarea>
        <div class="stqa_shared_where">
            <select class="text_pole" data-field="pos"><option value="d">채팅 안 깊이</option><option value="f">프롬프트 맨 앞</option></select>
            <input class="text_pole" type="number" inputmode="numeric" min="0" max="999" data-field="depth">
            <select class="text_pole" data-field="role">${ROLES.map((name, role) => `<option value="${role}">${name}</option>`).join('')}</select>
        </div>
        ${folderField(item.group)}`;
    const text = form.querySelector('textarea');
    const [name, pos, depth, role] = ['name', 'pos', 'depth', 'role'].map(field => form.querySelector(`[data-field="${field}"]`));
    name.value = item.name;
    text.value = item.text;
    pos.value = item.pos;
    depth.value = item.depth;
    role.value = item.role;
    const showDepth = () => { depth.hidden = pos.value !== 'd'; };
    pos.addEventListener('change', showDepth);
    showDepth();
    wireFolder(form);
    const result = await new Popup(form, POPUP_TYPE.CONFIRM, '', {
        okButton: '저장', cancelButton: '취소',
        customButtons: fresh ? [] : [{ text: '삭제', result: POPUP_RESULT.CUSTOM1, classes: ['stqa_shared_delete'] }],
    }).show();
    if (!isOn('sharedPrompts')) {
        return;
    }
    if (result === POPUP_RESULT.CUSTOM1) {
        const [gone] = items.splice(index, 1);
        changed();
        toastr.success(`'${gone.name}'을(를) 지웠습니다. 이 알림을 누르면 되돌립니다.`, TITLE, {
            onclick: () => {
                sharedItems().splice(index, 0, gone);
                changed();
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
            group: folderOf(form),
            on: item.on,
        };
        changed();
    }
}

/** A picked item's folder, or the item taken off the panel (it stays in its prompt). */
async function editPin(preset, id, name) {
    const { Popup, POPUP_TYPE, POPUP_RESULT } = ctx();
    const pins = pinsOf(preset);
    const pin = pins.find(one => one.id === id);
    if (!pin) {
        return;
    }
    const form = document.createElement('div');
    form.className = 'stqa_shared_edit';
    form.innerHTML = `<h3></h3>${folderField(pin.group)}`;
    form.querySelector('h3').textContent = name;
    wireFolder(form);
    const result = await new Popup(form, POPUP_TYPE.CONFIRM, '', {
        okButton: '저장', cancelButton: '취소',
        customButtons: [{ text: '목록에서 빼기', result: POPUP_RESULT.CUSTOM1, classes: ['stqa_shared_delete'] }],
    }).show();
    if (result === POPUP_RESULT.CUSTOM1) {
        setPins(preset, pins.filter(one => one.id !== id));
    } else if (result === POPUP_RESULT.AFFIRMATIVE) {
        pin.group = folderOf(form);
        save();
    }
    draw();
}

/** Texts copied from the items of any saved prompt (switched off to start with). */
async function copyTexts() {
    const presets = presetNames();
    if (!presets.length) {
        toastr.info('저장된 프롬프트가 없습니다.', TITLE);
        return;
    }
    const picked = await pickItems({
        title: '프롬프트에서 글 복사',
        hint: '고른 항목의 글을 "늘 함께 보내는 글"에 복사합니다. 원래 프롬프트는 바뀌지 않습니다.',
        ok: '복사', presets, listOf: textsOf, withFolder: true,
    });
    if (!picked?.ids.length || !isOn('sharedPrompts')) {
        return;
    }
    const taken = picked.items.filter(item => picked.ids.includes(item.id));
    sharedItems().push(...taken.map(item => ({ name: item.name, text: item.text, pos: 'd', depth: 4, role: 0, group: picked.group, on: false })));
    changed();
    toastr.info(`${taken.length}개를 복사했습니다. 꺼진 채로 들어옵니다.`, TITLE);
}

/** Items of the prompt in use picked to be switched from the panel. */
async function pickPins() {
    const preset = presetName();
    const all = currentItems();
    if (!all.length) {
        toastr.info('지금 프롬프트의 항목을 읽지 못했습니다.', TITLE);
        return;
    }
    const before = pinsOf(preset);
    const picked = await pickItems({
        title: '지금 프롬프트의 항목 고르기',
        hint: '고른 항목의 스위치가 여기에 나옵니다. 프롬프트 매니저의 스위치와 같은 것입니다.',
        ok: '확인', presets: [preset], ticked: before.map(pin => pin.id), listOf: () => all,
    });
    if (!picked || presetName() !== preset) {
        return;
    }
    // (Those picked before keep their folders)
    setPins(preset, picked.ids.map(id => before.find(pin => pin.id === id) ?? { id, group: '' }));
    draw();
}

// ---------------------------------------------------------------- the panel

const panel = () => document.getElementById(PANEL_ID);

/** One part's rows, by folder (those in no folder first). */
function drawRows(box, rows, part) {
    const groups = new Map([['', []]]);
    for (const row of rows) {
        groups.has(row.group) || groups.set(row.group, []);
        groups.get(row.group).push(row);
    }
    const closed = folded();
    for (const [group, list] of groups) {
        if (!list.length) {
            continue;
        }
        const key = `${part}:${group}`;
        const shut = Boolean(group) && closed.includes(key);
        if (group) {
            const head = document.createElement('div');
            head.className = 'stqa_switch_group';
            head.dataset.group = key;
            head.innerHTML = `<i class="fa-solid ${shut ? 'fa-folder' : 'fa-folder-open'}"></i><span></span><small></small><i class="fa-solid ${shut ? 'fa-chevron-right' : 'fa-chevron-down'}"></i>`;
            head.querySelector('span').textContent = group;
            head.querySelector('small').textContent = `${list.filter(row => row.on).length} / ${list.length}`;
            box.append(head);
        }
        if (shut) {
            continue;
        }
        for (const row of list) {
            const line = document.createElement('div');
            line.className = `stqa_switch_row${row.on ? '' : ' stqa_switch_off'}${group ? ' stqa_switch_in' : ''}`;
            line.dataset.kind = part;
            line.dataset.key = row.key;
            line.innerHTML = `<i class="fa-solid ${row.on ? 'fa-toggle-on' : 'fa-toggle-off'}"></i><span></span><div class="menu_button menu_button_icon fa-solid fa-pencil" data-act="edit" title="${part === 'text' ? '고치기' : '폴더 · 빼기'}"></div>`;
            line.querySelector('span').textContent = row.name;
            box.append(line);
        }
    }
    if (!rows.length) {
        const none = document.createElement('div');
        none.className = 'stqa_switch_none';
        none.textContent = part === 'text' ? '없음 · "글 쓰기"나 "프롬프트에서 복사"로 넣습니다.' : '없음 · "항목 고르기"로 넣습니다.';
        box.append(none);
    }
}

function draw() {
    const root = panel();
    if (!root) {
        return;
    }
    const body = root.querySelector('.stqa_switch_body');
    const preset = presetName();
    const current = manager() ? currentItems() : [];
    const top = body.scrollTop;
    const [texts, pins] = ['text', 'pin'].map(part => root.querySelector(`[data-part="${part}"] .stqa_switch_rows`));
    texts.replaceChildren();
    pins.replaceChildren();
    drawRows(texts, sharedItems().map((item, index) => ({ key: index, name: item.name, on: item.on, group: item.group })), 'text');
    drawRows(pins, pinsOf(preset).map((pin) => {
        const item = current.find(one => one.id === pin.id);
        return item ? { key: pin.id, name: item.name, on: item.on, group: pin.group } : null;
    }).filter(Boolean), 'pin');
    root.querySelector('[data-part="pin"] .stqa_switch_title small').textContent = preset;
    root.querySelector('[data-part="pin"]').hidden = !current.length;
    root.querySelector('[data-act="copy"]').hidden = !manager();
    body.scrollTop = top;
}

async function onPanelClick(event) {
    const act = event.target.closest('[data-act]')?.dataset.act;
    const group = event.target.closest('.stqa_switch_group')?.dataset.group;
    const row = event.target.closest('.stqa_switch_row');
    if (act === 'close') {
        closePanel();
    } else if (act === 'new') {
        await editText(sharedItems().length);
    } else if (act === 'copy') {
        await copyTexts();
    } else if (act === 'pin') {
        await pickPins();
    } else if (group) {
        const closed = folded();
        closed.includes(group) ? closed.splice(closed.indexOf(group), 1) : closed.push(group);
        save();
        draw();
    } else if (row && act === 'edit') {
        row.dataset.kind === 'text' ? await editText(Number(row.dataset.key)) : await editPin(presetName(), row.dataset.key, row.querySelector('span').textContent);
    } else if (row && row.dataset.kind === 'text') {
        const item = sharedItems()[Number(row.dataset.key)];
        item.on = !item.on;
        changed();
    } else if (row) {
        if (isGenerating()) {
            toastr.info('답변 생성 중에는 바꿀 수 없습니다.', TITLE);
            return;
        }
        // (Shown switched at once; the prompt is saved meanwhile)
        const item = currentItems().find(one => one.id === row.dataset.key);
        const saved = item && switchPresetItem(item);
        draw();
        await saved;
    }
}

function closePanel() {
    panel()?.remove();
    showOpen();
}

function showOpen() {
    const open = Boolean(panel());
    for (const id of [MANAGER_BUTTON, INPUT_BUTTON, WAND_BUTTON]) {
        document.getElementById(id)?.classList.toggle('stqa_switch_open', open);
    }
    document.querySelector('[data-key="sharedPrompts"]')?.classList.toggle('stqa_switch_open', open);
}

/** The panel opened over the input, or closed if it is open (its button pressed again). */
export function openShared() {
    if (panel()) {
        closePanel();
        return;
    }
    const form = document.getElementById('send_form');
    if (!isOn('sharedPrompts') || !form) {
        return;
    }
    const root = document.createElement('div');
    root.id = PANEL_ID;
    root.innerHTML = `
        <div class="stqa_switch_head"><b>${NAME}</b><div class="menu_button menu_button_icon fa-solid fa-xmark" data-act="close" title="닫기"></div></div>
        <div class="stqa_switch_body">
            <div class="stqa_switch_part" data-part="text">
                <div class="stqa_switch_title">
                    <div><b>늘 함께 보내는 글</b><small>어느 프롬프트를 쓰든</small></div>
                    <div class="menu_button menu_button_icon" data-act="new"><i class="fa-solid fa-pen"></i><span>글 쓰기</span></div>
                    <div class="menu_button menu_button_icon" data-act="copy"><i class="fa-solid fa-copy"></i><span>프롬프트에서 복사</span></div>
                </div>
                <div class="stqa_switch_rows"></div>
            </div>
            <div class="stqa_switch_part" data-part="pin">
                <div class="stqa_switch_title">
                    <div><b>지금 프롬프트의 항목</b><small></small></div>
                    <div class="menu_button menu_button_icon" data-act="pin"><i class="fa-solid fa-list-check"></i><span>항목 고르기</span></div>
                </div>
                <div class="stqa_switch_rows"></div>
            </div>
        </div>`;
    root.addEventListener('click', event => onPanelClick(event).catch(error => console.error(`[${MODULE}] ${NAME} failed`, error)));
    form.before(root);
    draw();
    showOpen();
}

// ---------------------------------------------------------------- its buttons

const press = (event) => {
    event.stopPropagation();
    openShared();
};

/** The icon in the prompt manager's top row (ST draws that row anew often). */
function mountManagerButton() {
    const old = document.getElementById(MANAGER_BUTTON);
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
    button.id = MANAGER_BUTTON;
    button.className = 'menu_button menu_button_icon';
    button.title = NAME;
    button.innerHTML = '<i class="fa-solid fa-layer-group"></i><b hidden></b>';
    button.addEventListener('click', press);
    header.append(button);
    showCount();
}

/** The button by the input or in the wand menu, where it is set to be. */
function mountPlaceButtons() {
    const on = isOn('sharedPrompts');
    const where = place();
    const input = document.getElementById(INPUT_BUTTON);
    const wand = document.getElementById(WAND_BUTTON);
    if (on && where === 'input' && !input) {
        const button = document.createElement('div');
        button.id = INPUT_BUTTON;
        button.className = 'fa-solid fa-layer-group interactable';
        button.title = NAME;
        button.tabIndex = 0;
        button.addEventListener('click', press);
        const wandButton = document.getElementById('extensionsMenuButton');
        wandButton ? wandButton.after(button) : document.getElementById('leftSendForm')?.append(button);
    } else if (input && !(on && where === 'input')) {
        input.remove();
    }
    if (on && where === 'wand' && !wand) {
        const item = document.createElement('div');
        item.id = WAND_BUTTON;
        item.className = 'list-group-item flex-container flexGap5 interactable';
        item.tabIndex = 0;
        item.innerHTML = `<div class="fa-fw fa-solid fa-layer-group extensionsMenuExtensionButton"></div><span>${NAME}</span>`;
        item.addEventListener('click', () => openShared());
        document.getElementById('extensionsMenu')?.append(item);
    } else if (wand && !(on && where === 'wand')) {
        wand.remove();
    }
}

let cleanup = null;

export function applyPromptSwitch() {
    cleanup?.();
    publish();
    mountManagerButton();
    mountPlaceButtons();
    if (!isOn('sharedPrompts')) {
        closePanel();
        return;
    }
    const { eventSource, eventTypes } = ctx();
    const observer = new MutationObserver(mountManagerButton);
    const managerBox = document.getElementById('completion_prompt_manager');
    managerBox && observer.observe(managerBox, { childList: true, subtree: true });
    const onChat = () => {
        publish();
        draw();
    };
    const onReady = () => {
        mountManagerButton();
        mountPlaceButtons();
    };
    const onPreset = () => draw();
    const events = [[eventTypes.CHAT_CHANGED, onChat], [eventTypes.APP_READY, onReady], [eventTypes.GENERATION_STARTED, publish], [eventTypes.OAI_PRESET_CHANGED_AFTER, onPreset]].filter(([event]) => event);
    events.forEach(([event, handler]) => eventSource.on(event, handler));
    cleanup = () => {
        observer.disconnect();
        events.forEach(([event, handler]) => eventSource.removeListener(event, handler));
        cleanup = null;
    };
}
