// 프롬프트 스위치: a panel over the input, opened and closed by one button (in the shortcut buttons,
// by the input or in the wand menu, as set), to switch prompt pieces on and off while chatting.
// Two parts, each under its own heading with its own buttons:
//   · 공통: pieces of text of its own, sent whichever prompt is in use (written here, or copied
//     from the items of any saved prompt);
//   · 지금 프롬프트의 항목: items of the prompt in use picked to be at hand there (a language
//     toggle, say): their own switches, the same as in the prompt manager.
// A tap on a row switches it (the switch is at the right). A long press edits a text, or takes a
// picked item off. 묶기: rows ticked and given one name are shown under it as a bundle that folds.
import { MODULE, getSettings, isOn } from './settings.js';
import { dressIcon } from './shortcut-icons.js';
import { isGenerating } from './util.js';
import { quickSwitches } from './prompt-toggle-sets.js';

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
const INPUT_BUTTON = 'stqa_switch_input';
const WAND_BUTTON = 'stqa_switch_wand';
const LONG_PRESS = 500;
// The prompt list that is not any one character's (ST's own number for it)
const GLOBAL_ORDER = 100001;
// ST's own numbers: where an extension's prompt goes, and as whom
const IN_CHAT = 1;
const BEFORE_PROMPT = 2;
const ROLES = Object.freeze(['시스템', '사용자', 'AI']);
let published = 0;
// Rows being ticked to bundle: { part: 'text' | 'pin', keys: Set } (null: not bundling)
let bundling = null;
// The button the card was opened from (it stands over that button)
let opener = null;

const manager = () => openai?.promptManager ?? null;
const presetName = () => document.getElementById('settings_preset_openai')?.selectedOptions[0]?.textContent.trim() ?? '';
/** Where its button is: as set, but in the wand menu while the shortcuts (or its button there) are off: a button there is somewhere. */
function place() {
    const settings = getSettings();
    const set = SWITCH_PLACES.some(({ value }) => value === settings.sharedPlace) ? settings.sharedPlace : 'shortcut';
    return set === 'shortcut' && (!isOn('floatingPanel') || settings.floatingButtons?.sharedPrompts === false) ? 'wand' : set;
}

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
        return prompt ? { id: entry.identifier, name: prompt.name ?? entry.identifier, text: prompt.marker ? '' : String(prompt.content ?? ''), on: entry.enabled, entry } : null;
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

function folded() {
    const settings = getSettings();
    if (!Array.isArray(settings.sharedFolded)) {
        settings.sharedFolded = [];
    }
    return settings.sharedFolded;
}

/** The texts the prompt in use sends itself (its items that are on), to tell a shared text that would be sent twice. */
function sentByPrompt() {
    return new Set(manager() ? currentItems().filter(item => item.on && item.text.trim()).map(item => item.text.trim()) : []);
}

/** What is switched on handed to ST (and what no longer is, taken back). A text the prompt in use already sends is not sent again. */
function publish() {
    const context = ctx();
    const items = isOn('sharedPrompts') ? sharedItems() : [];
    const sent = items.some(item => item.on) ? sentByPrompt() : new Set();
    items.forEach((item, index) => {
        const text = item.on && !sent.has(item.text.trim()) ? item.text : '';
        context.setExtensionPrompt(`${PROMPT_KEY}${index}`, text, item.pos === 'f' ? BEFORE_PROMPT : IN_CHAT, item.depth, false, item.role);
    });
    for (let index = items.length; index < published; index++) {
        delete context.extensionPrompts[`${PROMPT_KEY}${index}`];
    }
    published = items.length;
}

function changed() {
    publish();
    save();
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

const LOAD_WAIT = 15000;
// What an item is made of, with what ST takes for a part left out
const ITEM_PARTS = Object.freeze({ name: '', content: '', role: 'system', injection_position: 0, injection_depth: 4, injection_order: 100, injection_trigger: [], forbid_overrides: false });
const plain = value => (value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value));

/**
 * How the prompt in use differs from what is saved under its name: ['켜짐·꺼짐 2개', ...], empty
 * when it doesn't. What ST itself fills in on loading (its own items missing from a file) is no
 * difference, nor is the connection (model and so on), which is not the prompt's.
 */
function unsavedChanges() {
    const live = openai?.oai_settings;
    const name = live?.preset_settings_openai;
    const saved = openai?.openai_settings?.[openai.openai_setting_names?.[name]];
    if (!saved || !manager() || name !== presetName()) {
        return [];
    }
    const own = prompt => Boolean(prompt?.marker || prompt?.system_prompt);
    const itemsOf = preset => new Map((Array.isArray(preset.prompts) ? preset.prompts : []).filter(prompt => prompt?.identifier).map(prompt => [prompt.identifier, prompt]));
    const [liveItems, savedItems] = [itemsOf(live), itemsOf(saved)];
    const id = manager().activeCharacter?.id;
    const orderOf = preset => (Array.isArray(preset.prompt_order) ? preset.prompt_order : []).find(list => list?.character_id === id)?.order;
    // (No list saved for it: ST made one, nothing to compare it with)
    const savedOrder = orderOf(saved) ?? orderOf(live) ?? [];
    const liveOrder = orderOf(live) ?? savedOrder;
    const [liveOn, savedOn] = [liveOrder, savedOrder].map(order => new Map(order.map(entry => [entry.identifier, Boolean(entry.enabled)])));

    const toggled = [...liveOn].filter(([key, on]) => savedOn.has(key) && savedOn.get(key) !== on).length;
    const edited = [...liveItems].filter(([key, prompt]) => savedItems.has(key)
        && Object.entries(ITEM_PARTS).some(([part, usual]) => plain(prompt[part] ?? usual) !== plain(savedItems.get(key)[part] ?? usual))).length;
    // In one and not in the other: kept at all, or in the list
    const only = (items, others, on, otherOn) => [...items].filter(([key, prompt]) => !own(prompt) && (!others.has(key) || (on.has(key) && !otherOn.has(key)))).length;
    const added = only(liveItems, savedItems, liveOn, savedOn);
    const removed = only(savedItems, liveItems, savedOn, liveOn);
    const common = (order, other) => order.map(entry => entry.identifier).filter(key => other.has(key)).join();
    const moved = common(liveOrder, savedOn) !== common(savedOrder, liveOn);
    // (Lowered by ST itself to what the model in use allows: no change of the user's)
    const lowered = (key, setting, selector) => ['temperature', 'openai_max_context'].includes(key)
        && Number(saved[key]) > Number(live[setting]) && Number(live[setting]) === Number(document.querySelector(selector)?.max);
    const settings = Object.entries(openai.settingsToUpdate ?? {}).filter(([key, [selector, setting, , isConnection]]) => !isConnection
        && !['prompts', 'prompt_order', 'extensions'].includes(key)
        && saved[key] !== undefined && plain(live[setting]) !== plain(saved[key]) && !lowered(key, setting, selector)).length;
    return [
        toggled && `켜짐·꺼짐 ${toggled}개`,
        edited && `내용 ${edited}개`,
        added && `추가 ${added}개`,
        removed && `빠짐 ${removed}개`,
        moved && '순서',
        settings && `설정 ${settings}개`,
    ].filter(Boolean);
}

/** The prompt in use saved under its own name, as ST's save button does. */
async function saveInUse() {
    const live = openai.oai_settings;
    const name = live.preset_settings_openai;
    const body = openai.getChatCompletionPreset(live);
    await ctx().getPresetManager('openai').savePreset(name, body, { skipUpdate: true });
    Object.assign(openai.openai_settings[openai.openai_setting_names[name]], structuredClone(body));
    toastr.success(`'${name}'을(를) 저장했습니다.`, TITLE);
}

/** Before another prompt is picked: changes not saved are saved, left, or (false) the prompt stays. */
async function mayLeave() {
    // One still being loaded has its name already but the last one's items: not compared (or saved) until it is done
    const loaded = await Promise.race([
        Promise.resolve(openai?.getPresetApplicationPromise?.()).then(() => true, () => true),
        new Promise(resolve => setTimeout(resolve, LOAD_WAIT, false)),
    ]);
    if (!loaded) {
        return false;
    }
    const changes = unsavedChanges();
    if (!changes.length) {
        return true;
    }
    const { Popup, POPUP_TYPE, POPUP_RESULT } = ctx();
    const name = presetName();
    const content = document.createElement('div');
    content.innerHTML = '<h3>바뀐 내용을 저장할까요?</h3><b></b><div></div>';
    content.querySelector('b').textContent = name;
    content.querySelector('div').textContent = changes.join(' · ');
    const popup = new Popup(content, POPUP_TYPE.CONFIRM, '', {
        okButton: '저장',
        cancelButton: '취소',
        customButtons: [{ text: '저장 안 함', result: POPUP_RESULT.CUSTOM1, appendAtEnd: true }],
    });
    // (저장 · 저장 안 함 · 취소)
    popup.okButton?.after(popup.dlg.querySelector(`[data-result="${POPUP_RESULT.CUSTOM1}"]`) ?? '');
    const answer = await popup.show();
    // (Another one picked meanwhile, by a chat's link say: nothing is saved as this one's)
    if (![POPUP_RESULT.AFFIRMATIVE, POPUP_RESULT.CUSTOM1].includes(answer) || presetName() !== name) {
        return false;
    }
    answer === POPUP_RESULT.AFFIRMATIVE && await saveInUse();
    return true;
}

// ---------------------------------------------------------------- windows

/**
 * Items ticked in a list. `presets`: the saved prompts to pick from (several: a prompt is picked
 * first). `ticked`: ids ticked to start with. Returns { preset, ids, items } or null (cancelled).
 */
async function pickItems({ title, hint, ok, presets, ticked = [], listOf }) {
    const { Popup, POPUP_TYPE, POPUP_RESULT } = ctx();
    const root = document.createElement('div');
    root.className = 'stqa_switch_pick';
    root.innerHTML = `
        <h3></h3>
        <div class="stqa_switch_hint"></div>
        <label class="stqa_switch_from"><span><i class="fa-solid fa-file-lines"></i> 프롬프트</span><select class="text_pole" data-field="preset"></select></label>
        <input class="text_pole" type="search" placeholder="찾기">
        <div class="stqa_switch_count"></div>
        <div class="stqa_switch_list"></div>`;
    root.querySelector('h3').textContent = title;
    root.querySelector('.stqa_switch_hint').textContent = hint;
    const select = root.querySelector('[data-field="preset"]');
    const search = root.querySelector('input[type="search"]');
    const list = root.querySelector('.stqa_switch_list');
    select.append(...presets.map(name => new Option(name, name)));
    root.querySelector('.stqa_switch_from').hidden = presets.length < 2;
    const picked = new Set(ticked);
    let items = [];
    function drawList() {
        const query = search.value.trim().toLowerCase();
        const shown = items.filter(item => !query || item.name.toLowerCase().includes(query));
        root.querySelector('.stqa_switch_count').textContent = `${items.length}개 중 ${items.filter(item => picked.has(item.id)).length}개 고름`;
        list.replaceChildren(...shown.map((item) => {
            const row = document.createElement('div');
            row.className = 'stqa_switch_row';
            row.innerHTML = `<span></span><i class="fa-solid ${picked.has(item.id) ? 'fa-square-check' : 'fa-square'}"></i>`;
            row.querySelector('span').textContent = item.name;
            row.addEventListener('click', () => {
                picked.has(item.id) ? picked.delete(item.id) : picked.add(item.id);
                drawList();
            });
            return row;
        }));
        shown.length || list.append('없음');
    }
    function load() {
        items = listOf(select.value);
        drawList();
    }
    select.addEventListener('change', () => {
        picked.clear();
        load();
    });
    search.addEventListener('input', drawList);
    load();
    const result = await new Popup(root, POPUP_TYPE.CONFIRM, '', { okButton: ok, cancelButton: '취소' }).show();
    if (result !== POPUP_RESULT.AFFIRMATIVE) {
        return null;
    }
    return { preset: select.value, ids: items.filter(item => picked.has(item.id)).map(item => item.id), items };
}

async function editText(index) {
    const { Popup, POPUP_TYPE, POPUP_RESULT } = ctx();
    const items = sharedItems();
    const item = { ...(items[index] ?? { name: '', text: '', pos: 'd', depth: 4, role: 0, group: '', on: true }) };
    const fresh = index >= items.length;
    const form = document.createElement('div');
    form.className = 'stqa_shared_edit';
    form.innerHTML = `
        <h3>${fresh ? '공통에 새로 쓰기' : '공통 고치기'}</h3>
        <input class="text_pole" data-field="name" placeholder="이름" maxlength="80">
        <textarea class="text_pole" rows="8" placeholder="내용"></textarea>
        <div class="stqa_shared_where">
            <select class="text_pole" data-field="pos"><option value="d">채팅 안 깊이</option><option value="f">프롬프트 맨 앞</option></select>
            <input class="text_pole" type="number" inputmode="numeric" min="0" max="999" data-field="depth">
            <select class="text_pole" data-field="role">${ROLES.map((name, role) => `<option value="${role}">${name}</option>`).join('')}</select>
        </div>`;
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
            group: item.group,
            on: item.on,
        };
        changed();
    }
}

/** A picked item taken off the panel (it stays in its prompt), undone from the notice. */
function removePin(preset, id, name) {
    const before = pinsOf(preset).map(pin => ({ ...pin }));
    setPins(preset, before.filter(pin => pin.id !== id));
    draw();
    toastr.success(`'${name}'을(를) 목록에서 뺐습니다. 이 알림을 누르면 되돌립니다.`, TITLE, {
        onclick: () => {
            setPins(preset, before);
            draw();
        },
    });
}

/** Texts copied from the items of any saved prompt (switched off to start with). */
async function copyTexts() {
    const presets = presetNames();
    if (!presets.length) {
        toastr.info('저장된 프롬프트가 없습니다.', TITLE);
        return;
    }
    const picked = await pickItems({
        title: '프롬프트에서 가져오기',
        hint: '고른 항목의 글을 공통으로 가져옵니다. 원래 프롬프트는 바뀌지 않습니다.',
        ok: '가져오기', presets, listOf: textsOf,
    });
    if (!picked?.ids.length || !isOn('sharedPrompts')) {
        return;
    }
    const taken = picked.items.filter(item => picked.ids.includes(item.id));
    sharedItems().push(...taken.map(item => ({ name: item.name, text: item.text, pos: 'd', depth: 4, role: 0, group: '', on: false })));
    changed();
    toastr.info(`${taken.length}개를 가져왔습니다. 사용할 항목을 켜 주세요.`, TITLE);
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
        title: '현재 프롬프트에서 선택',
        hint: '선택한 항목을 여기서 켜거나 끄면 프롬프트 목록에도 반영됩니다.',
        ok: '확인', presets: [preset], ticked: before.map(pin => pin.id), listOf: () => all,
    });
    if (!picked || presetName() !== preset) {
        return;
    }
    // (Those picked before keep their bundles)
    setPins(preset, picked.ids.map(id => before.find(pin => pin.id === id) ?? { id, group: '' }));
    draw();
}

// ---------------------------------------------------------------- bundles

/** The rows of a part as they are kept: [{ key, get group, set group }]. */
function keptRows(part) {
    return part === 'text'
        ? sharedItems().map((item, index) => ({ key: String(index), item }))
        : pinsOf(presetName()).map(pin => ({ key: pin.id, item: pin }));
}

/** The ticked rows given one bundle name ('': taken out of their bundles). */
function bundle(name) {
    const { part, keys } = bundling;
    for (const row of keptRows(part)) {
        keys.has(row.key) && (row.item.group = name);
    }
    bundling = null;
    save();
    draw();
}

async function askBundle() {
    const { part, keys } = bundling;
    if (!keys.size) {
        toastr.info('함께 묶을 항목을 선택하세요.', TITLE);
        return;
    }
    const used = [...new Set(keptRows(part).filter(row => keys.has(row.key)).map(row => row.item.group).filter(Boolean))];
    const name = await ctx().Popup.show.input('묶음 이름', '', used.length === 1 ? used[0] : '');
    if (name?.trim() && bundling) {
        bundle(name.trim().slice(0, 40));
    }
}

/** A bundle renamed (no name: its rows taken out of it). */
async function renameBundle(part, group) {
    const name = await ctx().Popup.show.input('묶음 이름', '이름을 지우고 확인하면 묶음이 해제됩니다.', group);
    if (name === null || name === undefined || name === false) {
        return;
    }
    const wanted = String(name).trim().slice(0, 40);
    for (const row of keptRows(part)) {
        row.item.group === group && (row.item.group = wanted);
    }
    save();
    draw();
}

// ---------------------------------------------------------------- the panel

const panel = () => document.getElementById(PANEL_ID);

/** One part's rows in their order, a bundle standing where its first row is. */
function drawRows(box, rows, part) {
    const groups = [];
    const byName = new Map();
    for (const row of rows) {
        if (!row.group) {
            groups.push(['', [row]]);
        } else if (byName.has(row.group)) {
            byName.get(row.group).push(row);
        } else {
            byName.set(row.group, [row]);
            groups.push([row.group, byName.get(row.group)]);
        }
    }
    const closed = folded();
    const ticking = bundling?.part === part;
    for (const [group, list] of groups) {
        if (!list.length) {
            continue;
        }
        const key = `${part}:${group}`;
        // (While ticking, every bundle is open: its rows are there to be ticked)
        const shut = Boolean(group) && closed.includes(key) && !ticking;
        if (group) {
            const head = document.createElement('div');
            head.className = 'stqa_switch_group';
            head.dataset.group = key;
            head.innerHTML = `<i class="fa-solid ${shut ? 'fa-chevron-right' : 'fa-chevron-down'}"></i><span></span><small></small>`;
            head.querySelector('span').textContent = group;
            head.querySelector('small').textContent = `${list.filter(row => row.on).length} / ${list.length}`;
            box.append(head);
        }
        if (shut) {
            continue;
        }
        for (const row of list) {
            const line = document.createElement('div');
            const ticked = ticking && bundling.keys.has(String(row.key));
            line.className = `stqa_switch_row${row.on ? '' : ' stqa_switch_off'}${group ? ' stqa_switch_in' : ''}${ticked ? ' stqa_switch_ticked' : ''}`;
            line.dataset.kind = part;
            line.dataset.key = row.key;
            line.innerHTML = `${ticking ? `<i class="fa-solid ${ticked ? 'fa-square-check' : 'fa-square'} stqa_switch_tick"></i>` : ''}<span></span>${row.doubled ? '<small title="지금 프롬프트에 같은 글이 켜져 있어 한 번만 보냅니다.">중복</small>' : ''}<i class="fa-solid ${row.on ? 'fa-toggle-on' : 'fa-toggle-off'}"></i>`;
            line.querySelector('span').textContent = row.name;
            line.title = group ? `${row.group} · ${row.name}` : row.name;
            box.append(line);
        }
    }
    if (!rows.length) {
        const none = document.createElement('div');
        none.className = 'stqa_switch_none';
        none.textContent = '없음';
        box.append(none);
    }
}

/**
 * The card's room shared by its two lists when they don't both fit: each is sure of half; one
 * that needs less leaves the rest to the other. (Left to the page, the longer list took nearly
 * all of it and the other was squeezed to a row.)
 */
function balance() {
    const root = panel();
    const body = root?.querySelector('.stqa_switch_body');
    const lists = [...(root?.querySelectorAll('.stqa_switch_rows') ?? [])];
    if (!body || lists.length !== 2) {
        return;
    }
    lists.forEach(list => (list.style.maxHeight = ''));
    const wanted = lists.map(list => list.scrollHeight);
    // What is not a list: the parts' headings, chips and the space between the parts
    const fixed = lists.reduce((sum, list) => {
        const part = list.closest('.stqa_switch_part');
        return sum + part.offsetHeight - list.offsetHeight + (parseFloat(getComputedStyle(part).marginTop) || 0);
    }, 0);
    const room = body.clientHeight - fixed;
    if (room <= 0 || wanted[0] + wanted[1] <= room) {
        return;
    }
    const half = room / 2;
    const heights = wanted[0] <= half ? [wanted[0], room - wanted[0]] : wanted[1] <= half ? [room - wanted[1], wanted[1]] : [half, half];
    lists.forEach((list, index) => (list.style.maxHeight = `${Math.floor(heights[index])}px`));
}

function draw() {
    const root = panel();
    if (!root) {
        return;
    }
    const body = root.querySelector('.stqa_switch_body');
    const preset = presetName();
    const current = manager() ? currentItems() : [];
    // (Each list scrolls by itself: it stays as far down as it was)
    const tops = [...body.querySelectorAll('.stqa_switch_rows')].map(list => list.scrollTop);
    const sent = sentByPrompt();
    const rows = {
        text: sharedItems().map((item, index) => ({ key: index, name: item.name, on: item.on, group: item.group, doubled: item.on && sent.has(item.text.trim()) })),
        pin: pinsOf(preset).map((pin) => {
            const item = current.find(one => one.id === pin.id);
            return item ? { key: pin.id, name: item.name, on: item.on, group: pin.group } : null;
        }).filter(Boolean),
    };
    for (const part of ['text', 'pin']) {
        const box = root.querySelector(`[data-part="${part}"]`);
        const list = box.querySelector('.stqa_switch_rows');
        const ticking = bundling?.part === part;
        list.replaceChildren();
        drawRows(list, rows[part], part);
        // The part's own buttons, or (ticking rows to bundle) those of bundling
        box.querySelector('.stqa_switch_tools').hidden = ticking;
        box.querySelector('.stqa_switch_bundling').hidden = !ticking;
        box.querySelector('[data-act="bundle"]').hidden = rows[part].length < 2;
        if (ticking) {
            box.querySelector('[data-act="bundle-ok"] span').textContent = `묶기 ${bundling.keys.size}`;
        }
    }
    // The prompt in use, to be changed here; its quick switches (빠른 전환 on), a tap applying one
    const picker = root.querySelector('.stqa_switch_preset select');
    const names = presetNames();
    picker.replaceChildren(...names.map(name => new Option(name, name)));
    picker.value = preset;
    root.querySelector('.stqa_switch_preset span').textContent = preset;
    const quick = root.querySelector('.stqa_switch_quick');
    const switches = quickSwitches();
    quick.hidden = !switches.length;
    quick.replaceChildren(...switches.map((one, index) => {
        const chip = document.createElement('div');
        chip.className = `stqa_switch_chip${one.current ? ' stqa_switch_chip_on' : ''}`;
        chip.dataset.quick = index;
        chip.textContent = one.name;
        return chip;
    }));
    root.querySelector('[data-part="pin"]').hidden = !manager();
    root.querySelector('[data-act="copy"]').hidden = !manager();
    // (As tall as its rows now: set over the input again)
    placePanel();
    body.querySelectorAll('.stqa_switch_rows').forEach((list, index) => (list.scrollTop = tops[index]));
}

/** A row or a bundle's heading pressed long: a text edited, a picked item taken off, a bundle renamed. */
async function onLongPress(target) {
    const group = target.closest('.stqa_switch_group');
    const row = target.closest('.stqa_switch_row');
    if (bundling) {
        return;
    }
    if (group) {
        const [part, ...rest] = group.dataset.group.split(':');
        await renameBundle(part, rest.join(':'));
    } else if (row?.dataset.kind === 'text') {
        await editText(Number(row.dataset.key));
    } else if (row) {
        removePin(presetName(), row.dataset.key, row.querySelector('span').textContent);
    }
}

async function onPanelClick(event) {
    const act = event.target.closest('[data-act]')?.dataset.act;
    const part = event.target.closest('[data-part]')?.dataset.part;
    const group = event.target.closest('.stqa_switch_group')?.dataset.group;
    const row = event.target.closest('.stqa_switch_row');
    const quick = event.target.closest('[data-quick]');
    if (quick) {
        if (isGenerating()) {
            toastr.info('답변 생성 중에는 바꿀 수 없습니다.', TITLE);
            return;
        }
        await quickSwitches()[Number(quick.dataset.quick)]?.apply();
        draw();
    } else if (act === 'new') {
        await editText(sharedItems().length);
    } else if (act === 'copy') {
        await copyTexts();
    } else if (act === 'pin') {
        await pickPins();
    } else if (act === 'bundle') {
        bundling = { part, keys: new Set() };
        draw();
    } else if (act === 'bundle-ok') {
        await askBundle();
    } else if (act === 'bundle-off') {
        bundle('');
    } else if (act === 'bundle-cancel') {
        bundling = null;
        draw();
    } else if (row && bundling) {
        if (bundling.part === row.dataset.kind) {
            const key = row.dataset.key;
            bundling.keys.has(key) ? bundling.keys.delete(key) : bundling.keys.add(key);
            draw();
        }
    } else if (group) {
        const closed = folded();
        closed.includes(group) ? closed.splice(closed.indexOf(group), 1) : closed.push(group);
        save();
        draw();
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

/** The card set just over the input bar (measured: a theme may make the page a box of its own). */
function placePanel() {
    const root = panel();
    const form = document.getElementById('send_form');
    if (!root || !form) {
        return;
    }
    // (Its lists as long as they are: a height left from before it was folded would be measured)
    const lists = [...root.querySelectorAll('.stqa_switch_rows')];
    const tops = lists.map(list => list.scrollTop);
    lists.forEach(list => (list.style.maxHeight = ''));
    // (Where "bottom: 0" puts it tells where the box it is placed against ends)
    root.style.bottom = '0px';
    root.style.left = '0px';
    const origin = root.getBoundingClientRect();
    const bar = form.getBoundingClientRect();
    // Over the button that opened it (one still on the screen; else over the input, at the left):
    // its left edge on the button's, or (a button in the right half) its right edge on the button's
    const button = opener?.isConnected && opener.getClientRects().length ? opener.getBoundingClientRect() : null;
    const over = button && button.top > window.innerHeight / 2 ? Math.min(bar.top, button.top) : bar.top;
    const wanted = !button ? 8 : button.left + button.width / 2 > window.innerWidth / 2 ? button.right - root.offsetWidth : button.left;
    const left = Math.max(8, Math.min(wanted, window.innerWidth - 8 - root.offsetWidth));
    // Held by its lower edge: it grows and shrinks upward, as far as there is room
    root.style.bottom = `${origin.bottom - (over - 6)}px`;
    root.style.maxHeight = `min(56vh, 440px, ${Math.max(120, Math.floor(over - 14))}px)`;
    root.style.left = `${left - origin.left}px`;
    balance();
    lists.forEach((list, index) => (list.scrollTop = tops[index]));
    standing = whereabouts();
}

// What the card's place hangs on, as it was when placed
let standing = '';
const FOLLOW_MS = 100;

function whereabouts() {
    const spot = element => (element?.isConnected ? Object.values(element.getBoundingClientRect().toJSON()).map(Math.round).join() : '');
    return [window.innerWidth, window.innerHeight, spot(document.getElementById('send_form')), spot(opener)].join('|');
}

/** While the card is open it goes where the bar goes (a phone's keyboard coming or going, the input growing). */
function follow() {
    if (panel()) {
        whereabouts() === standing || placePanel();
        // (Looked at a few times a second, not every frame: measuring while a reply is written costs)
        setTimeout(follow, FOLLOW_MS);
    }
}

// What tells of the page being touched or scrolled by hand (the chat scrolling by itself, as a reply
// is written, is not that)
const OUTSIDE_EVENTS = Object.freeze(['pointerdown', 'wheel', 'touchmove']);

/** A touch or a scroll by hand outside the card (and outside a window opened from it) closes it. */
function onOutside(event) {
    const target = event.target instanceof Element ? event.target : null;
    const root = panel();
    // (Its own button shuts it by being pressed. The wand it may stand over is not that: pressed, it
    // opens its menu, and the card goes)
    const ownButton = opener?.id !== 'extensionsMenuButton' && opener?.contains(target);
    if (!root || root.contains(target) || ownButton || target?.closest('dialog, #toast-container')) {
        return;
    }
    // (Its own button closes it by being pressed; a window of its own is open: left as it is)
    document.querySelector('dialog.popup[open]') || closePanel();
}

function closePanel() {
    bundling = null;
    panel()?.remove();
    OUTSIDE_EVENTS.forEach(type => document.removeEventListener(type, onOutside, true));
    showOpen();
}

function showOpen() {
    const open = Boolean(panel());
    for (const id of [INPUT_BUTTON, WAND_BUTTON]) {
        document.getElementById(id)?.classList.toggle('stqa_switch_open', open);
    }
    document.querySelector('[data-key="sharedPrompts"]')?.classList.toggle('stqa_switch_open', open);
}

const BUNDLING = `
    <div class="stqa_switch_bundling" hidden>
        <div class="menu_button" data-act="bundle-ok"><span>묶기</span></div>
        <div class="menu_button" data-act="bundle-off">풀기</div>
        <div class="menu_button" data-act="bundle-cancel">취소</div>
    </div>`;

/** The card opened over the button pressed (`from`), or closed if it is open (its button pressed again). */
export function openShared(from = null) {
    if (panel()) {
        closePanel();
        return;
    }
    // (The wand menu closes as its item is pressed: the wand itself is what the card stands over)
    opener = from instanceof Element && !from.closest('#extensionsMenu') ? from
        : place() === 'wand' ? document.getElementById('extensionsMenuButton')
            : document.querySelector('[data-key="sharedPrompts"]') ?? document.getElementById(INPUT_BUTTON);
    const form = document.getElementById('send_form');
    if (!isOn('sharedPrompts') || !form) {
        return;
    }
    // One thing open at a time: ST's menus by the input are shut (its own way of shutting them, a
    // press anywhere else, never hears of a press on these buttons). Each is shut by its own button,
    // as by hand: ST remembers which are open, and one hidden behind its back takes two presses to
    // open again. (The wand's own item pressed: ST is shutting that menu itself)
    for (const [id, button] of [['extensionsMenu', 'extensionsMenuButton'], ['options', 'options_button']]) {
        const menu = document.getElementById(id);
        const shown = menu && getComputedStyle(menu).display !== 'none';
        shown && !(from instanceof Element && from.closest(`#${id}`)) && document.getElementById(button)?.click();
    }
    const root = document.createElement('div');
    root.id = PANEL_ID;
    root.innerHTML = `
        <div class="stqa_switch_body">
            <div class="stqa_switch_part" data-part="text">
                <div class="stqa_switch_title">
                    <div><b>공통</b></div>
                    <div class="stqa_switch_tools">
                        <div class="menu_button" data-act="new" title="새로 쓰기"><i class="fa-solid fa-plus"></i></div>
                        <div class="menu_button" data-act="copy">가져오기</div>
                        <div class="menu_button" data-act="bundle">묶기</div>
                    </div>
                    ${BUNDLING}
                </div>
                <div class="stqa_switch_rows"></div>
            </div>
            <div class="stqa_switch_part" data-part="pin">
                <div class="stqa_switch_title">
                    <label class="stqa_switch_preset" title="프롬프트 바꾸기"><span></span><i class="fa-solid fa-chevron-down"></i><select></select></label>
                    <div class="stqa_switch_tools">
                        <div class="menu_button" data-act="pin">고르기</div>
                        <div class="menu_button" data-act="bundle">묶기</div>
                    </div>
                    ${BUNDLING}
                </div>
                <div class="stqa_switch_quick" hidden></div>
                <div class="stqa_switch_rows"></div>
            </div>
        </div>`;
    // Another prompt picked: ST's own picker is told, as if it were picked there
    root.querySelector('.stqa_switch_preset select').addEventListener('change', async (event) => {
        const own = document.getElementById('settings_preset_openai');
        const option = [...own?.options ?? []].find(one => one.textContent.trim() === event.target.value);
        // (Not saved: ST has said why, and the prompt stays)
        const leaving = option && !isGenerating() && await mayLeave().catch((error) => {
            console.error(`[${MODULE}] Saving the prompt failed`, error);
            return false;
        });
        if (!leaving || isGenerating()) {
            draw();
            return;
        }
        own.value = option.value;
        own.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const failed = error => console.error(`[${MODULE}] ${NAME} failed`, error);
    // A long press (a right click on a computer) on a row or a bundle's heading; the tap that ends it is not a tap
    let timer = 0;
    let pressed = false;
    let start = null;
    const longPress = (target) => {
        pressed = true;
        onLongPress(target).catch(failed);
    };
    root.addEventListener('pointerdown', (event) => {
        const target = event.target.closest('.stqa_switch_row, .stqa_switch_group');
        pressed = false;
        clearTimeout(timer);
        if (target) {
            start = [event.clientX, event.clientY];
            timer = setTimeout(longPress, LONG_PRESS, target);
        }
    });
    root.addEventListener('pointermove', (event) => {
        if (start && Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 10) {
            clearTimeout(timer);
        }
    });
    for (const type of ['pointerup', 'pointerleave', 'pointercancel']) {
        root.addEventListener(type, () => clearTimeout(timer));
    }
    root.addEventListener('contextmenu', (event) => {
        const target = event.target.closest('.stqa_switch_row, .stqa_switch_group');
        if (target) {
            event.preventDefault();
            clearTimeout(timer);
            pressed || longPress(target);
        }
    });
    root.addEventListener('click', (event) => {
        if (pressed) {
            pressed = false;
            return;
        }
        onPanelClick(event).catch(failed);
    });
    document.body.append(root);
    draw();
    placePanel();
    setTimeout(follow, FOLLOW_MS);
    OUTSIDE_EVENTS.forEach(type => document.addEventListener(type, onOutside, { capture: true, passive: true }));
    showOpen();
}

// ---------------------------------------------------------------- its buttons

const press = (event) => {
    event.stopPropagation();
    openShared(event.currentTarget);
};

/** The button by the input or in the wand menu, where it is set to be. */
function mountPlaceButtons() {
    const on = isOn('sharedPrompts');
    const where = place();
    const input = document.getElementById(INPUT_BUTTON);
    const wand = document.getElementById(WAND_BUTTON);
    if (on && where === 'input' && !input) {
        const button = document.createElement('div');
        button.id = INPUT_BUTTON;
        button.className = 'fa-solid stqa_icon_cards interactable';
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
        item.innerHTML = `<div class="fa-fw fa-solid stqa_icon_cards extensionsMenuExtensionButton"></div><span>${NAME}</span>`;
        item.addEventListener('click', () => openShared(document.getElementById('extensionsMenuButton')));
        document.getElementById('extensionsMenu')?.append(item);
    } else if (wand && !(on && where === 'wand')) {
        wand.remove();
    }
    dressIcon(document.getElementById(INPUT_BUTTON), 'sharedPrompts');
    dressIcon(document.querySelector(`#${WAND_BUTTON} > .extensionsMenuExtensionButton`), 'sharedPrompts');
}

let cleanup = null;

export function applyPromptSwitch() {
    cleanup?.();
    publish();
    mountPlaceButtons();
    if (!isOn('sharedPrompts')) {
        closePanel();
        return;
    }
    const { eventSource, eventTypes } = ctx();
    const onChat = () => {
        publish();
        draw();
    };
    const onReady = () => {
        mountPlaceButtons();
    };
    const onPreset = () => {
        bundling = null;
        draw();
    };
    const events = [[eventTypes.CHAT_CHANGED, onChat], [eventTypes.APP_READY, onReady], [eventTypes.GENERATION_STARTED, publish], [eventTypes.OAI_PRESET_CHANGED_AFTER, onPreset]].filter(([event]) => event);
    events.forEach(([event, handler]) => eventSource.on(event, handler));
    cleanup = () => {
        events.forEach(([event, handler]) => eventSource.removeListener(event, handler));
        cleanup = null;
    };
}
