// 프롬프트 교체: a prompt (preset) updated to a new version. A file is put in the place of a
// prompt, which then takes the file's name (importing it would make a second prompt beside the
// old one, and everything tied to the old one would stay behind: here its folder, its place in
// the list, its quick switches and their links follow it to the new name). Started from the button by ST's own import
// (the prompt in use) or from a prompt's row in 프롬프트 관리 (any prompt, without switching to it).
// Before anything changes a window shows the two side by side: on the right the item list as it
// will be (the file's, in its order), on the left what the prompt has now that the right does
// not. Items are taken across and moved the way ☰ 눌러서 옮기기 works, an item whose text changed
// can stay as it is now, and each setting that differs is picked from one side. Undone from the notice.
import { MODULE, getSettings, isOn } from './settings.js';
import { escapeHtml } from './util.js';

const TITLE = '편의성 모음';
const BUTTON_ID = 'stqa_preset_replace';
const IMPORT_BUTTON = '#import_oai_preset';
const PRESET_SELECT = '#settings_preset_openai';

let openai = null;
try {
    openai = await import('../../../openai.js');
} catch (error) {
    console.warn(`[${MODULE}] Prompt manager not available; prompt replace is off`, error);
}

/**
 * The settings picked from one side when they differ. `field`: a prompt file's name for it;
 * `inUse`: the name ST keeps the value in use under, where that differs; `keep`: the prompt's own
 * value is the one picked at first (the rest start as the file's); `fresh`: picked anew each
 * time, not as remembered from the last one.
 */
const SETTINGS = Object.freeze([
    { field: 'temperature', inUse: 'temp_openai', label: '온도' },
    { field: 'top_p', inUse: 'top_p_openai', label: 'Top P' },
    { field: 'top_k', inUse: 'top_k_openai', label: 'Top K' },
    { field: 'top_a', inUse: 'top_a_openai', label: 'Top A' },
    { field: 'min_p', inUse: 'min_p_openai', label: 'Min P' },
    { field: 'frequency_penalty', inUse: 'freq_pen_openai', label: '빈도 페널티' },
    { field: 'presence_penalty', inUse: 'pres_pen_openai', label: '존재 페널티' },
    { field: 'repetition_penalty', inUse: 'repetition_penalty_openai', label: '반복 페널티' },
    { field: 'openai_max_tokens', label: '최대 응답 길이', keep: true },
    { field: 'openai_max_context', label: '컨텍스트 크기' },
    { field: 'max_context_unlocked', label: '컨텍스트 제한 해제' },
    { field: 'reasoning_effort', label: '추론 강도', keep: true },
    { field: 'show_thoughts', label: '추론 요청', keep: true },
    { field: 'verbosity', label: '답변 상세도', keep: true },
    { field: 'stream_openai', label: '스트리밍' },
    { field: 'seed', label: '시드' },
    // What extensions keep with the prompt (its own regex scripts above all): ST drops what the
    // new one doesn't have, so it is picked like a setting. Not remembered: looked at each time
    { field: 'extensions', label: '딸린 정규식 등', fresh: true },
]);

const LEVELS = Object.freeze({ auto: '자동', min: '최소', low: '낮음', medium: '중간', high: '높음', max: '최대' });

// Where a prompt connects to: never taken from a file put in another's place (the ones in use
// stay). ST's own list of what belongs to the connection (API, models, keys' companions) when it
// has one; these at least
const CONNECTION_FIELDS = Object.freeze(['reverse_proxy', 'proxy_password', 'custom_url', 'custom_include_body', 'custom_exclude_body', 'custom_include_headers', 'vertexai_region', 'vertexai_express_project_id', 'azure_base_url', 'azure_deployment_name', 'workers_ai_account_id']);
const connectionFields = () => [...new Set([
    ...CONNECTION_FIELDS,
    ...Object.entries(openai?.settingsToUpdate ?? {}).filter(([, entry]) => Array.isArray(entry) && entry[3] === true).map(([field]) => field),
])];

// The item list every character shares (ST's own id for it; an older one too)
const SHARED_LISTS = Object.freeze(['100001', '100000']);

const ROLES = Object.freeze({ system: '시스템', user: '사용자', assistant: 'AI' });

const currentName = () => openai?.oai_settings?.preset_settings_openai ?? '';
// (A file saved elsewhere may end its lines another way: not a change)
const plain = text => String(text ?? '').replace(/\r\n?/g, '\n');
// A text as compared: spaces at a line's end and empty lines at the end are not a change (nothing shows them)
const bare = text => plain(text).replace(/[ \t\u00a0]+$/gm, '').replace(/\n+$/, '');
const sameName = text => String(text ?? '').trim().toLowerCase();

/** A setting's value as shown. */
function shown(field, value) {
    if (field === 'extensions') {
        const scripts = Array.isArray(value?.regex_scripts) ? value.regex_scripts.length : 0;
        const filled = part => (Array.isArray(part) ? part.length > 0 : part && typeof part === 'object' ? Object.keys(part).length > 0 : part !== undefined && part !== null && part !== '');
        const rest = Object.entries(value && typeof value === 'object' ? value : {}).filter(([key, part]) => key !== 'regex_scripts' && filled(part)).length;
        return [scripts ? `정규식 ${scripts}개` : '', rest ? `그 밖 ${rest}개` : ''].filter(Boolean).join(' · ') || '없음';
    }
    if (typeof value === 'boolean') {
        return value ? '켬' : '끔';
    }
    if (field === 'reasoning_effort' || field === 'verbosity') {
        return LEVELS[value] ?? String(value);
    }
    return String(value);
}

/** The item list of a prompt that every character shares (else its first one). */
function sharedList(preset) {
    const lists = Array.isArray(preset?.prompt_order) ? preset.prompt_order : [];
    const usable = lists.filter(list => Array.isArray(list?.order));
    // (A prompt can carry both: the one ST uses now comes first)
    return SHARED_LISTS.map(id => usable.find(list => String(list.character_id) === id)).find(Boolean) ?? usable[0] ?? null;
}

/** What makes two items the same item with the same text. */
function signature(item) {
    return JSON.stringify([
        item?.name ?? '', bare(item?.content), item?.role ?? 'system', item?.injection_position ?? 0, item?.injection_depth ?? 4,
        item?.injection_order ?? 100, Boolean(item?.forbid_overrides), item?.injection_trigger ?? [], Boolean(item?.marker),
    ]);
}

/** A name as compared loosely: its letters, numbers and flags (another mark or emoji before it is no other name). */
const nameKey = (item) => {
    const name = sameName(item?.name);
    return name.replace(/[^\p{L}\p{N}\p{Regional_Indicator}]+/gu, '') || name;
};

/** Whether two items' texts are one text edited (half of their words shared). */
function alike(first, second) {
    const words = item => bare(item?.content).split(/\s+/).filter(Boolean);
    const a = words(first);
    const b = words(second);
    if (!a.length || !b.length) {
        return !a.length && !b.length;
    }
    const left = new Map();
    a.forEach(word => left.set(word, (left.get(word) ?? 0) + 1));
    let shared = 0;
    for (const word of b) {
        if (left.get(word)) {
            left.set(word, left.get(word) - 1);
            shared++;
        }
    }
    return shared * 2 >= (a.length + b.length) / 2;
}

/**
 * The two prompts' items, paired: the same id and name, else the same name, else the same id where
 * the text is one text edited. (The same id alone says little: a prompt's maker uses ST's own ids,
 * main and the like, for another item in the next version.) Each: { key, old: { id, item, on },
 * neu: { id, item, on } }, a side missing where only the other has it. The key is the file's id, or
 * for an item only the prompt has its own (marked where the file uses that id for another item).
 * `oldKeys` / `newKeys`: the two lists in their order.
 */
function pairItems(now, file) {
    const side = (preset) => {
        const items = new Map((Array.isArray(preset.prompts) ? preset.prompts : []).filter(item => item?.identifier).map(item => [item.identifier, item]));
        const seen = new Set();
        const order = (sharedList(preset)?.order ?? []).filter(entry => entry?.identifier && !seen.has(entry.identifier) && seen.add(entry.identifier));
        return { items, order };
    };
    const old = side(now);
    const neu = side(file);
    const newIds = new Set(neu.order.map(entry => entry.identifier));
    // { old id: the file's id }
    const match = new Map();
    const taken = new Set();
    const pairUp = (from, to) => {
        match.set(from, to);
        taken.add(to);
    };
    const inBoth = old.order.map(entry => entry.identifier).filter(id => newIds.has(id));
    for (const id of inBoth) {
        const [a, b] = [old.items.get(id), neu.items.get(id)];
        // (ST's own places, the chat history and such, are what their id says)
        (a?.marker || b?.marker || nameKey(a) === nameKey(b)) && pairUp(id, id);
    }
    // By name, to the letter and then loosely, where one item on each side has it (which of two
    // would be a guess)
    const byName = (list, items, used, keyOf) => {
        const names = new Map();
        for (const { identifier } of list) {
            const name = keyOf(items.get(identifier));
            if (name && !used(identifier) && !items.get(identifier)?.marker) {
                names.set(name, names.has(name) ? null : identifier);
            }
        }
        return names;
    };
    for (const keyOf of [item => sameName(item?.name), nameKey]) {
        const newNames = byName(neu.order, neu.items, id => taken.has(id), keyOf);
        for (const [name, id] of byName(old.order, old.items, key => match.has(key), keyOf)) {
            id && newNames.get(name) && pairUp(id, newNames.get(name));
        }
    }
    for (const id of inBoth) {
        !match.has(id) && !taken.has(id) && alike(old.items.get(id), neu.items.get(id)) && pairUp(id, id);
    }
    const pairs = new Map();
    for (const { identifier, enabled } of neu.order) {
        pairs.set(identifier, { key: identifier, old: null, neu: { id: identifier, item: neu.items.get(identifier), on: enabled !== false } });
    }
    const fileIds = new Set([...neu.items.keys(), ...newIds]);
    const oldKeys = [];
    for (const { identifier, enabled } of old.order) {
        const key = match.get(identifier) ?? (fileIds.has(identifier) ? `old:${identifier}` : identifier);
        const pair = pairs.get(key) ?? { key, old: null, neu: null };
        pair.old = { id: identifier, item: old.items.get(identifier), on: enabled !== false };
        pairs.set(key, pair);
        oldKeys.push(key);
    }
    return { pairs, oldKeys, newKeys: neu.order.map(entry => entry.identifier) };
}

/** The settings both have with different values. */
function differingSettings(now, file) {
    // (What extensions keep is compared whole: the same count is not the same scripts)
    // (nor are two that keep nothing a difference)
    const differs = field => (field === 'extensions'
        ? JSON.stringify(now[field]) !== JSON.stringify(file[field]) && [now[field], file[field]].some(value => shown(field, value) !== '없음')
        : shown(field, now[field]) !== shown(field, file[field]));
    return SETTINGS.filter(({ field }) => now[field] !== undefined && file[field] !== undefined && differs(field));
}

/**
 * The file's prompt as chosen in the window. `rows`: the item list as it will be,
 * [{ key, src: 'old' | 'new' (whose text), on }]; `pick`: { field: 'old' | 'new' } for the
 * settings that differ. Without `rows` (a file with no items) the prompt's own items stay.
 * Returns { preset, ids }: `ids` is where the prompt's own items went, { old id: new id } (null: all stayed).
 */
function mergePreset(now, file, paired, rows, pick) {
    const merged = structuredClone(file);
    for (const field of connectionFields()) {
        delete merged[field];
        if (field in now) {
            merged[field] = structuredClone(now[field]);
        }
    }
    for (const { field } of SETTINGS) {
        // (A setting the file doesn't have stays as it is)
        if (now[field] !== undefined && (merged[field] === undefined || pick[field] === 'old')) {
            merged[field] = structuredClone(now[field]);
        }
    }
    if (!rows) {
        merged.prompts = structuredClone(now.prompts ?? []);
        merged.prompt_order = structuredClone(now.prompt_order ?? []);
        return { preset: merged, ids: null };
    }
    const items = Array.isArray(merged.prompts) ? merged.prompts : (merged.prompts = []);
    const indexOf = id => items.findIndex(item => item?.identifier === id);
    const ids = {};
    // An item only the prompt has keeps its id, but for one the file uses for another item
    const ownId = (id) => {
        ids[id] = indexOf(id) === -1 ? id : crypto.randomUUID();
        return ids[id];
    };
    for (const { old, neu } of paired.pairs.values()) {
        if (old && neu) {
            ids[old.id] = neu.id;
        }
    }
    const order = [];
    for (const row of rows) {
        const pair = paired.pairs.get(row.key);
        const id = pair.neu?.id ?? ownId(pair.old.id);
        if (row.src === 'old' && pair.old?.item) {
            // (Under the file's id, so the rest of the new version still finds it)
            const item = { ...structuredClone(pair.old.item), identifier: id };
            // (ST's own item under another id is an item like any other)
            id !== pair.old.id && !pair.neu && (item.system_prompt = false);
            const at = indexOf(id);
            at === -1 ? items.push(item) : (items[at] = item);
        }
        order.push({ identifier: id, enabled: row.on });
    }
    // The prompt's own items that are in neither list stay, out of the list (as they were, or
    // as ST's own "빼기" leaves one): nothing written is lost
    for (const item of Array.isArray(now.prompts) ? now.prompts : []) {
        if (item?.identifier && !(item.identifier in ids)) {
            const listed = paired.pairs.has(`old:${item.identifier}`);
            // (In neither list, and the file has one of that id: the file's stands for it, as before)
            if (indexOf(item.identifier) === -1 || listed) {
                const id = ownId(item.identifier);
                items.push({ ...structuredClone(item), identifier: id, ...(id === item.identifier ? {} : { system_prompt: false }) });
            }
        }
    }
    const list = sharedList(merged);
    if (list) {
        list.order = order;
    } else {
        merged.prompt_order = [...(Array.isArray(merged.prompt_order) ? merged.prompt_order : []), { character_id: Number(SHARED_LISTS[0]), order }];
    }
    // The prompt's other lists (a character's own order) the file doesn't have stay as well
    const has = new Set(merged.prompt_order.map(other => String(other?.character_id)));
    const shared = String(sharedList(now)?.character_id);
    for (const other of Array.isArray(now.prompt_order) ? now.prompt_order : []) {
        const id = String(other?.character_id);
        if (other && id !== shared && !has.has(id)) {
            merged.prompt_order.push(structuredClone(other));
        }
    }
    return { preset: merged, ids };
}

/**
 * The prompt in use as it is right now, in a file's shape: its saved copy with the items, their
 * order and on / off, and the settings as ST has them now (changes made since it was last saved
 * are what the user sees, and what is compared and comes back on undoing).
 */
function inUseNow(saved, live) {
    const now = structuredClone(saved);
    // Everything ST itself would save for it (the other texts, what extensions keep with it):
    // what is not saved yet is compared too, and comes back on undoing
    let whole = null;
    try {
        whole = openai.getChatCompletionPreset?.(live) ?? null;
    } catch (error) {
        console.warn(`[${MODULE}] The prompt in use could not be read whole`, error);
    }
    for (const [field, value] of Object.entries(whole ?? {})) {
        if (value !== undefined) {
            now[field] = value;
        }
    }
    if (Array.isArray(live.prompts)) {
        now.prompts = structuredClone(live.prompts);
    }
    if (Array.isArray(live.prompt_order)) {
        now.prompt_order = structuredClone(live.prompt_order);
    }
    for (const { field, inUse } of SETTINGS) {
        const value = live[inUse ?? field];
        if (value !== undefined) {
            now[field] = structuredClone(value);
        }
    }
    for (const field of connectionFields()) {
        if (field in live) {
            now[field] = structuredClone(live[field]);
        }
    }
    return now;
}

/**
 * A prompt as it is right now, as a text to compare with another moment's (the one in use: see
 * inUseNow). Where it connects to is left out: another model picked is no change to the prompt.
 */
function stateOf(name, inUse) {
    const saved = openai.openai_settings[openai.openai_setting_names[name]];
    const state = inUse ? inUseNow(saved, openai.oai_settings) : structuredClone(saved);
    for (const field of connectionFields()) {
        delete state[field];
    }
    // (Keys in one order: the same values put together another way are the same)
    return JSON.stringify(state, (_key, value) => (value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
        : value));
}

/**
 * A prompt saved in the place of one that exists, in ST's own list too; the one in use is picked
 * again (which loads it). `imported`: told to extensions as an import (not when undoing: they
 * would ask about its scripts again). `newName`: the name it then has (the old file goes).
 * Returns the name it has now.
 */
async function putInPlace(name, preset, imported = true, newName = name) {
    const context = SillyTavern.getContext();
    const { eventSource, eventTypes } = context;
    let renamed = newName !== name;
    if (imported && eventTypes.OAI_PRESET_IMPORT_READY) {
        await eventSource.emit(eventTypes.OAI_PRESET_IMPORT_READY, { data: preset, presetName: newName });
    }
    // (Gone, or its new name taken, while an extension asked about the import: nothing is saved)
    const names = openai.openai_setting_names;
    if (!(name in names) || (renamed && Object.keys(names).some(other => other !== name && sameName(other) === sameName(newName)))) {
        throw new Error('The prompt changed meanwhile');
    }
    const told = renamed && Boolean(eventTypes.PRESET_RENAMED_BEFORE);
    if (told) {
        await eventSource.emit(eventTypes.PRESET_RENAMED_BEFORE, { apiId: 'openai', oldName: name, newName });
    }
    // Saved under the new name first: the old file goes only once the new one is there
    const response = await fetch('/api/presets/save', {
        method: 'POST',
        headers: context.getRequestHeaders(),
        body: JSON.stringify({ apiId: 'openai', name: newName, preset }),
    }).catch(() => null);
    if (!response?.ok) {
        // (What followed the name already is told to come back)
        told && await eventSource.emit(eventTypes.PRESET_RENAMED_BEFORE, { apiId: 'openai', oldName: newName, newName: name });
        throw new Error(`Saving the prompt failed (${response?.status ?? 'no answer'})`);
    }
    // The name the server gave the file. It is the one asked for (made a file name beforehand,
    // see nameFromFile); were it another after all, the old file stays rather than risk
    // deleting the one just written
    const written = renamed ? ((await response.json().catch(() => null))?.name || newName) : name;
    const keepOld = renamed && written !== newName;
    newName = written;
    renamed = newName !== name;
    const inUse = currentName() === name;
    const index = names[name];
    // The whole of it (settings the new one doesn't have are not left over from the old)
    openai.openai_settings[index] = structuredClone(preset);
    const option = $(`${PRESET_SELECT} option`).filter((_, entry) => entry.value === String(index));
    if (renamed) {
        // The same place in ST's list, under its new name
        delete openai.openai_setting_names[name];
        openai.openai_setting_names[newName] = index;
        option.text(newName);
        const gone = keepOld ? null : await fetch('/api/presets/delete', {
            method: 'POST',
            headers: context.getRequestHeaders(),
            body: JSON.stringify({ apiId: 'openai', name }),
        }).catch(() => null);
        if (!gone?.ok) {
            console.warn(`[${MODULE}] The prompt's file under its old name (${name}) was not deleted`);
            toastr.warning(`'${name}' 파일을 지우지 못했습니다. 새로고침하면 목록에 다시 보일 수 있습니다.`, TITLE);
        }
    }
    if (inUse) {
        option.prop('selected', true);
        $(PRESET_SELECT).trigger('change');
    }
    if (renamed) {
        // (ST's own and other extensions' ties to the name follow, as after ST's rename; this
        // extension's own follow from the same notice)
        await eventSource.emit(eventTypes.PRESET_RENAMED, { apiId: 'openai', oldName: name, newName });
    }
    return newName;
}

/**
 * The name a prompt takes from the file put in its place: the file's, without its ending, as
 * the server will write it (it drops what a file name can't have: asked, so the name compared
 * here is the one the file gets). The prompt's own when the file's is the same (but for case:
 * one file on some systems), is no name, or is another prompt's already.
 */
async function nameFromFile(name, fileName) {
    let wanted = String(fileName ?? '').replace(/\.(json|settings)$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f\u0080-\u009f]/g, '_').replace(/[. ]+$/, '').trim();
    try {
        const response = await fetch('/api/files/sanitize-filename', {
            method: 'POST',
            headers: SillyTavern.getContext().getRequestHeaders(),
            body: JSON.stringify({ fileName: wanted }),
        });
        wanted = response.ok ? String((await response.json())?.fileName ?? '').trim() : '';
    } catch {
        // (Not known how it would be written: its own name stays)
        wanted = '';
    }
    const taken = Object.keys(openai?.openai_setting_names ?? {}).some(other => other !== name && sameName(other) === sameName(wanted));
    return !wanted || taken || sameName(wanted) === sameName(name) ? name : wanted;
}

/** This extension's own ties to a prompt's name (its place and folder in the prompt list, its quick switches and their links) follow a rename. */
function followRename({ apiId, oldName, newName } = {}) {
    if (apiId !== 'openai' || !oldName || !newName || oldName === newName) {
        return;
    }
    const settings = getSettings();
    const swap = names => (Array.isArray(names) ? names.map(other => (other === oldName ? newName : other)) : names);
    settings.presetOrder = swap(settings.presetOrder);
    for (const folder of Array.isArray(settings.folders?.presets) ? settings.folders.presets : []) {
        folder.keys = swap(folder.keys);
    }
    if (settings.toggleSets?.[oldName]) {
        // (Switches left under the new name by a prompt deleted earlier stay, but for those of the same name)
        const moved = settings.toggleSets[oldName];
        settings.toggleSets[newName] = [...(settings.toggleSets[newName] ?? []).filter(set => !moved.some(other => other.name === set.name)), ...moved];
        delete settings.toggleSets[oldName];
    }
    // (The items picked in 프롬프트 스위치 too)
    if (settings.sharedPins?.[oldName]) {
        settings.sharedPins[newName] = settings.sharedPins[oldName];
        delete settings.sharedPins[oldName];
    }
    for (const link of Object.values(settings.toggleLinks ?? {})) {
        if (link?.preset === oldName) {
            link.preset = newName;
        }
    }
    SillyTavern.getContext().saveSettingsDebounced();
}

/** What this extension keeps of a prompt's items by their ids: its quick switches, and those picked in 프롬프트 스위치. */
const tiesOf = name => structuredClone({ sets: getSettings().toggleSets?.[name] ?? null, pins: getSettings().sharedPins?.[name] ?? null });

function putTies(name, { sets, pins }) {
    const settings = getSettings();
    for (const [key, value] of [['toggleSets', sets], ['sharedPins', pins]]) {
        settings[key] ??= {};
        value ? (settings[key][name] = structuredClone(value)) : delete settings[key][name];
    }
    SillyTavern.getContext().saveSettingsDebounced();
}

/** They follow the items to the ids those have now. `has`: whether the prompt has an item of that id. */
function moveTies({ sets, pins }, ids, has) {
    // (An id that went nowhere stays, unless another item goes by it now)
    const moved = id => ids[id] ?? (has(id) ? null : id);
    return {
        sets: sets?.map(set => ({ ...set, states: Object.fromEntries(Object.entries(set.states ?? {}).map(([id, on]) => [moved(id), on]).filter(([id]) => id !== null && id !== 'null')) })) ?? null,
        pins: Array.isArray(pins) ? pins.map(pin => ({ ...pin, id: moved(pin.id) })).filter(pin => pin.id !== null) : pins,
    };
}

/** Lines of two texts: [kind, line], kind '-' only in the first, '+' only in the second, ' ' in both. A change's old lines come before its new ones. */
function compareLines(first, second) {
    const a = bare(first).split('\n');
    const b = bare(second).split('\n');
    // (Very long texts: line by line would take too long, so the whole of each)
    if (a.length * b.length > 250000) {
        return [...a.map(line => ['-', line]), ...b.map(line => ['+', line])];
    }
    const runs = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--) {
        for (let j = b.length - 1; j >= 0; j--) {
            runs[i][j] = a[i] === b[j] ? runs[i + 1][j + 1] + 1 : Math.max(runs[i + 1][j], runs[i][j + 1]);
        }
    }
    const out = [];
    let gone = [];
    let come = [];
    const flush = () => {
        out.push(...gone, ...come);
        gone = [];
        come = [];
    };
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
        if (i < a.length && j < b.length && a[i] === b[j]) {
            flush();
            out.push([' ', a[i]]);
            i++;
            j++;
        } else if (j >= b.length || (i < a.length && runs[i + 1][j] >= runs[i][j + 1])) {
            gone.push(['-', a[i++]]);
        } else {
            come.push(['+', b[j++]]);
        }
    }
    flush();
    return out;
}

/**
 * A line as it was and as it is now, the words only one of them has marked (as HTML). Lines with
 * little in common, or very long ones, are left unmarked.
 */
function markWords(first, second) {
    const split = text => text.split(/(\s+)/).filter(Boolean);
    const a = split(first);
    const b = split(second);
    const whole = [escapeHtml(first), escapeHtml(second)];
    if (!a.length || !b.length || a.length * b.length > 60000) {
        return whole;
    }
    const runs = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--) {
        for (let j = b.length - 1; j >= 0; j--) {
            runs[i][j] = a[i] === b[j] ? runs[i + 1][j + 1] + 1 : Math.max(runs[i + 1][j], runs[i][j + 1]);
        }
    }
    const was = [];
    const is = [];
    let shared = 0;
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
        if (i < a.length && j < b.length && a[i] === b[j]) {
            was.push(escapeHtml(a[i]));
            is.push(escapeHtml(b[j]));
            shared += a[i].trim() ? 1 : 0;
            i++;
            j++;
        } else if (j >= b.length || (i < a.length && runs[i + 1][j] >= runs[i][j + 1])) {
            was.push(a[i].trim() ? `<b>${escapeHtml(a[i])}</b>` : escapeHtml(a[i]));
            i++;
        } else {
            is.push(b[j].trim() ? `<b>${escapeHtml(b[j])}</b>` : escapeHtml(b[j]));
            j++;
        }
    }
    const words = Math.min(a.filter(word => word.trim()).length, b.filter(word => word.trim()).length);
    // (Mostly other words: the two whole lines say it better than a line of marks)
    return shared * 3 < words ? whole : [was.join(''), is.join('')];
}

/**
 * Two texts compared, as HTML: lines only the first has struck through, lines only the second has
 * tinted, changed words marked. Unless `full`, a long run of the same lines is folded to a row
 * (tapped: the whole text), so what changed is in sight when the item is opened.
 */
function comparedHtml(first, second, full = false) {
    const lines = compareLines(first, second);
    const CONTEXT = 2;
    const near = lines.map(() => false);
    lines.forEach(([sign], index) => {
        if (sign !== ' ') {
            for (let k = Math.max(0, index - CONTEXT); k <= Math.min(lines.length - 1, index + CONTEXT); k++) {
                near[k] = true;
            }
        }
    });
    // (A run of one or two same lines is shown rather than folded)
    for (let start = 0; start < lines.length; start++) {
        if (!near[start]) {
            let end = start;
            while (end + 1 < lines.length && !near[end + 1]) {
                end++;
            }
            if (end - start < 2) {
                near.fill(true, start, end + 1);
            }
            start = end;
        }
    }
    const out = [];
    let hidden = 0;
    const fold = () => {
        hidden && out.push(`<span class="stqa_prep_same" data-do="lines">··· 같은 줄 ${hidden}개</span>`);
        hidden = 0;
    };
    let gone = [];
    let come = [];
    const flush = () => {
        // (Many lines against many: not line pairs to mark word by word, and too slow)
        const pairsUp = gone.length + come.length <= 60;
        const marked = gone.map((line, index) => (pairsUp && index < come.length ? markWords(line, come[index]) : [escapeHtml(line)]));
        gone.forEach((_, index) => out.push(`<span class="stqa_prep_gone">${marked[index][0] || '&nbsp;'}</span>`));
        come.forEach((line, index) => out.push(`<span class="stqa_prep_come">${(marked[index]?.[1] ?? escapeHtml(line)) || '&nbsp;'}</span>`));
        gone = [];
        come = [];
    };
    for (const [index, [sign, line]] of lines.entries()) {
        if (sign === ' ' && !full && !near[index]) {
            flush();
            hidden++;
        } else if (sign === ' ') {
            flush();
            fold();
            out.push(`<span>${escapeHtml(line)}\n</span>`);
        } else {
            fold();
            (sign === '-' ? gone : come).push(line);
        }
    }
    flush();
    fold();
    return out.join('').replace(/\n<\/span>$/, '</span>');
}

/** What an item's two versions differ in besides the text, as lines of text. */
function otherChanges(old, neu) {
    const out = [];
    const add = (label, was, is) => was !== is && out.push(`${label}: ${was} → ${is}`);
    add('이름', old?.name ?? '', neu?.name ?? '');
    add('역할', ROLES[old?.role ?? 'system'] ?? old.role, ROLES[neu?.role ?? 'system'] ?? neu.role);
    add('넣는 곳', (old?.injection_position ?? 0) === 1 ? '채팅 안' : '기본', (neu?.injection_position ?? 0) === 1 ? '채팅 안' : '기본');
    add('깊이', old?.injection_depth ?? 4, neu?.injection_depth ?? 4);
    add('순서', old?.injection_order ?? 100, neu?.injection_order ?? 100);
    add('덮어쓰기 막기', old?.forbid_overrides ? '켬' : '끔', neu?.forbid_overrides ? '켬' : '끔');
    const triggers = item => (Array.isArray(item?.injection_trigger) && item.injection_trigger.length ? item.injection_trigger.join(', ') : '항상');
    add('작동 조건', triggers(old), triggers(neu));
    if (!out.length && bare(old?.content) === bare(neu?.content)) {
        out.push('글은 같고 그 밖의 설정이 다릅니다');
    }
    return out;
}

/**
 * The window. Returns the prompt to put in place and where its items went (see mergePreset; null: cancelled).
 * @param {string} name the prompt
 * @param {string} fileName the file put in its place
 * @param {object} now the prompt as it is, in a file's shape
 * @param {object} file the file's prompt
 */
async function compare(name, fileName, now, file, newName = name) {
    const { Popup, POPUP_TYPE, POPUP_RESULT } = SillyTavern.getContext();
    const paired = pairItems(now, file);
    const { pairs, oldKeys, newKeys } = paired;
    const hasItems = Array.isArray(file.prompts) && newKeys.length > 0;
    const oldAt = new Map(oldKeys.map((key, index) => [key, index]));
    const differ = differingSettings(now, file);
    const saved = getSettings().presetReplaceKeep ?? {};
    const pick = Object.fromEntries(differ.map(({ field, keep, fresh }) => [field, fresh
        // (A file with none of its own: the prompt's stay)
        ? (shown(field, file[field]) === '없음' ? 'old' : 'new')
        : saved[field] === 'old' || saved[field] === 'new' ? saved[field] : keep ? 'old' : 'new']));
    // An opened item's compared text, made once (the lists are drawn anew on every tap)
    const compared = new Map();
    const comparedOnce = (key, full) => {
        const id = `${full ? 1 : 0}${key}`;
        if (!compared.has(id)) {
            const pair = pairs.get(key);
            compared.set(id, comparedHtml(pair.old.item?.content ?? '', pair.neu.item?.content ?? '', full));
        }
        return compared.get(id);
    };

    // The list after replacing: the file's items in its order; an item both have stays on / off as it is now
    let rows = newKeys.map(key => ({ key, src: 'new', on: (pairs.get(key).old ?? pairs.get(key).neu).on }));
    // How an item taken out was (its text, on / off), for when it is put back
    let memo = {};
    // What was tapped and waits for a place: { key, side: 'left' | 'right', swap (asks before its text is put back) }
    let picked = null;
    let open = null;
    let whole = false;
    // The kind the left column shows alone (null: every kind)
    let only = null;
    // The item whose text is shown whole (same lines not folded)
    let fullText = null;
    let flash = null;
    let undo = null;
    let tab = hasItems ? 'items' : 'set';

    const nameOf = key => (pairs.get(key).neu?.item ?? pairs.get(key).old?.item)?.name || key;
    const textOf = (key, src) => (src === 'old' ? pairs.get(key).old : pairs.get(key).neu ?? pairs.get(key).old)?.item?.content ?? '';
    const kindOf = (key) => {
        const pair = pairs.get(key);
        if (!pair.old) {
            return 'added';
        }
        if (!pair.neu) {
            return 'mine';
        }
        return signature(pair.old.item) === signature(pair.neu.item) ? 'same' : 'changed';
    };
    /** Items no longer in the order they have now (the longest run still in order has not moved). */
    const movedKeys = () => {
        const run = rows.filter(row => oldAt.has(row.key)).map(row => ({ key: row.key, at: oldAt.get(row.key) }));
        const length = run.map(() => 1);
        const before = run.map(() => -1);
        let best = -1;
        run.forEach((entry, i) => {
            for (let j = 0; j < i; j++) {
                if (run[j].at < entry.at && length[j] + 1 > length[i]) {
                    length[i] = length[j] + 1;
                    before[i] = j;
                }
            }
            if (best === -1 || length[i] > length[best]) {
                best = i;
            }
        });
        const still = new Set();
        for (let i = best; i !== -1; i = before[i]) {
            still.add(run[i].key);
        }
        return new Set(run.filter(entry => !still.has(entry.key)).map(entry => entry.key));
    };

    const content = document.createElement('div');
    content.className = 'stqa_prep';
    content.innerHTML = `
        <h3>프롬프트 교체</h3>
        <div class="stqa_prep_names"><b></b><i class="fa-solid fa-arrow-right"></i><span></span></div>
        <div class="stqa_prep_tabs">
            <div class="menu_button" data-tab="items">항목</div>
            <div class="menu_button" data-tab="set">설정 ${differ.length}</div>
        </div>
        <div class="stqa_prep_box">
            <div class="stqa_prep_items"><div class="stqa_prep_col stqa_prep_left"></div><div class="stqa_prep_col stqa_prep_right"></div></div>
            <div class="stqa_prep_set"></div>
            <div class="stqa_prep_note"><span></span><a>되돌리기</a></div>
        </div>`;
    content.querySelector('.stqa_prep_names b').textContent = name;
    // (The name it will have: the file's, or its own still when that one is taken)
    content.querySelector('.stqa_prep_names span').textContent = newName !== name ? newName : fileName;
    const leftBox = content.querySelector('.stqa_prep_left');
    const rightBox = content.querySelector('.stqa_prep_right');
    const setBox = content.querySelector('.stqa_prep_set');
    const note = content.querySelector('.stqa_prep_note');
    let noteTimer = 0;

    /** Before a change: what to come back to, and the line saying what was done. */
    const keep = (text) => {
        const before = structuredClone({ rows, memo });
        undo = () => ({ rows, memo } = before);
        note.querySelector('span').textContent = text;
        note.classList.add('stqa_shown');
        clearTimeout(noteTimer);
        noteTimer = setTimeout(() => note.classList.remove('stqa_shown'), 5000);
    };

    /** A change of another kind made since: the line's undo would take that back too, so it goes. */
    const forget = () => {
        undo = null;
        clearTimeout(noteTimer);
        note.classList.remove('stqa_shown');
    };

    const draw = () => {
        for (const button of content.querySelectorAll('[data-tab]')) {
            button.classList.toggle('stqa_on', button.dataset.tab === tab);
        }
        content.querySelector('.stqa_prep_items').style.display = tab === 'items' ? '' : 'none';
        setBox.style.display = tab === 'set' ? '' : 'none';
        const scroll = [leftBox.scrollTop, rightBox.scrollTop];
        const inList = new Map(rows.map(row => [row.key, row]));
        const moved = movedKeys();

        // Left: the prompt as it is. What the right does not have (or has with other text) can be tapped
        const tag = (kind, label) => `<i class="stqa_prep_tag stqa_prep_tag_${kind}">${label}</i>`;
        const take = (key, kind, label) => `<div class="stqa_prep_row stqa_prep_take${picked?.key === key && picked.side === 'left' ? ' stqa_move_picked' : ''}" data-key="${escapeHtml(key)}"><div class="stqa_prep_line"><div class="stqa_prep_name"><span>${escapeHtml(nameOf(key))}</span><small>${tag(kind, label)}</small></div><i class="stqa_prep_go fa-solid fa-arrow-right"></i></div></div>`;
        const LABELS = { changed: '이전 내용', mine: '이전에만 있음', out: '뺀 항목' };
        const entries = [];
        for (const key of oldKeys) {
            const row = inList.get(key);
            if (!row) {
                entries.push({ key, kind: pairs.get(key).neu ? 'out' : 'mine' });
            } else if (kindOf(key) === 'changed' && row.src === 'new') {
                entries.push({ key, kind: 'changed' });
            } else if (whole) {
                entries.push({ key, kind: null });
            }
        }
        for (const key of newKeys) {
            if (!pairs.get(key).old && !inList.has(key)) {
                entries.push({ key, kind: 'out' });
            }
        }
        const counts = {};
        entries.forEach(({ kind }) => kind && (counts[kind] = (counts[kind] ?? 0) + 1));
        const kinds = Object.keys(LABELS).filter(kind => counts[kind]);
        if (only && !counts[only]) {
            only = null;
        }
        const takes = entries.filter(entry => entry.kind).length;
        const left = entries.filter(({ kind }) => !only || kind === only).map(({ key, kind }) => kind
            ? take(key, kind, LABELS[kind])
            : `<div class="stqa_prep_row stqa_prep_ref"><div class="stqa_prep_line"><div class="stqa_prep_name"><span>${escapeHtml(nameOf(key))}</span></div></div></div>`).join('');
        // Chips to show one kind alone (tapped again: every kind), there when there is more than one kind
        const filters = kinds.length > 1
            ? `<div class="stqa_prep_filters">${kinds.map(kind => `<i class="stqa_prep_tag stqa_prep_tag_${kind}${only === kind ? ' stqa_on' : only ? ' stqa_dim' : ''}" data-only="${kind}">${LABELS[kind]} ${counts[kind]}</i>`).join('')}</div>`
            : '';
        leftBox.innerHTML = `<div class="stqa_prep_head"><b>이전</b><div class="menu_button${whole ? ' stqa_on' : ''}" data-do="whole">전체</div>${filters}</div>${left}${takes ? '' : '<div class="stqa_prep_none">옮길 항목 없음</div>'}`;

        // Right: the list as it will be
        const head = picked && !picked.swap
            ? '<b class="stqa_prep_cue">넣을 자리 누르기</b><div class="menu_button fa-solid fa-angles-up" data-do="top" title="맨 위에 넣기"></div><div class="menu_button fa-solid fa-angles-down" data-do="bottom" title="맨 아래에 넣기"></div><div class="menu_button" data-do="cancel">취소</div>'
            : `<b>교체 후</b><small>${rows.length}개</small>`;
        rightBox.innerHTML = `<div class="stqa_prep_head">${head}</div>` + (hasItems ? '' : '<div class="stqa_prep_none">파일에 항목이 없어 이전 항목을 그대로 둡니다</div>') + rows.map((row) => {
            const kind = kindOf(row.key);
            const tags = [];
            kind === 'changed' && tags.push(row.src === 'old' ? tag('kept', '이전 내용 유지') : tag('changed', '내용 바뀜'));
            kind === 'added' && tags.push(tag('added', '추가'));
            kind === 'mine' && tags.push(tag('mine', '이전에서 가져옴'));
            moved.has(row.key) && tags.push(tag('moved', '자리 바뀜'));
            let more = '';
            if (picked?.swap && picked.key === row.key) {
                more = '<div class="stqa_prep_detail"><div class="stqa_prep_acts"><div class="menu_button stqa_on" data-ask="yes">이전 내용으로 바꾸기</div><div class="menu_button" data-ask="no">취소</div></div></div>';
            } else if (open === row.key) {
                const pair = pairs.get(row.key);
                const changed = kind === 'changed';
                const sameText = changed && bare(pair.old.item?.content) === bare(pair.neu.item?.content);
                const text = changed && !sameText
                    ? comparedOnce(row.key, fullText === row.key)
                    : escapeHtml(plain(textOf(row.key, row.src)));
                // (Which color is which side, and what differs besides the text)
                const above = changed
                    ? `${sameText ? '' : '<div class="stqa_prep_key"><i class="stqa_prep_gone">이전</i><i class="stqa_prep_come">업데이트</i></div>'}${otherChanges(pair.old.item, pair.neu.item).map(line => `<div class="stqa_prep_also">${escapeHtml(line)}</div>`).join('')}`
                    : '';
                const acts = changed
                    ? `<div class="menu_button${row.src === 'old' ? ' stqa_on' : ''}" data-src="old">이전 내용</div><div class="menu_button${row.src === 'new' ? ' stqa_on' : ''}" data-src="new">업데이트 내용</div>`
                    : '';
                more = `<div class="stqa_prep_detail">${above}${text ? `<div class="stqa_prep_text">${text}</div>` : ''}<div class="stqa_prep_acts">${acts}<div class="menu_button" data-do="out">빼기</div></div></div>`;
            }
            const marked = picked?.key === row.key && (picked.side === 'right' || picked.swap);
            return `<div class="stqa_prep_row stqa_prep_item${open === row.key ? ' stqa_open' : ''}${row.on ? '' : ' stqa_off'}${marked ? ' stqa_move_picked' : ''}${flash === row.key ? ' stqa_prep_flash' : ''}" data-key="${escapeHtml(row.key)}">
                <div class="stqa_prep_line">
                    <i class="stqa_prep_handle fa-solid fa-grip-lines" title="눌러서 옮기기"></i>
                    <div class="stqa_prep_name"><span>${escapeHtml(nameOf(row.key))}</span>${tags.length ? `<small>${tags.join('')}</small>` : ''}</div>
                    <i class="stqa_prep_fold fa-solid fa-chevron-down"></i>
                    <i class="stqa_prep_toggle fa-solid ${row.on ? 'fa-toggle-on' : 'fa-toggle-off'}" title="켜기 / 끄기"></i>
                </div>${more}</div>`;
        }).join('');
        leftBox.scrollTop = scroll[0];
        rightBox.scrollTop = scroll[1];

        const all = side => (differ.length && differ.every(({ field }) => pick[field] === side) ? ' stqa_on' : '');
        setBox.innerHTML = differ.length
            ? `<div class="stqa_prep_srow stqa_prep_shead"><span>값이 다른 설정</span><div class="menu_button${all('old')}" data-all="old">이전</div><div class="menu_button${all('new')}" data-all="new">업데이트</div></div>`
                + differ.map(({ field, label }) => `<div class="stqa_prep_srow"><span>${label}</span>
                    <div class="menu_button${pick[field] === 'old' ? ' stqa_on' : ''}" data-field="${field}" data-side="old">${escapeHtml(shown(field, now[field]))}</div>
                    <div class="menu_button${pick[field] === 'new' ? ' stqa_on' : ''}" data-field="${field}" data-side="new">${escapeHtml(shown(field, file[field]))}</div></div>`).join('')
            : '<div class="stqa_prep_none">값이 다른 설정이 없습니다</div>';

        const show = flash ? rightBox.querySelector('.stqa_prep_flash') : picked?.swap ? rightBox.querySelector('.stqa_move_picked') : null;
        show?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        flash = null;
    };

    /** What was picked goes to a place in the list (moved there, or put in from the left). */
    const place = (index) => {
        keep(`${nameOf(picked.key)}: ${picked.side === 'right' ? '옮겼습니다' : '넣었습니다'}`);
        if (picked.side === 'right') {
            const [moving] = rows.splice(rows.findIndex(other => other.key === picked.key), 1);
            rows.splice(Math.min(index, rows.length), 0, moving);
        } else {
            const was = memo[picked.key] ?? {};
            const pair = pairs.get(picked.key);
            rows.splice(Math.min(index, rows.length), 0, { key: picked.key, src: pair.neu ? was.src ?? 'new' : 'old', on: was.on ?? (pair.old ?? pair.neu).on });
        }
        flash = picked.key;
        picked = null;
    };

    content.addEventListener('click', (event) => {
        const at = selector => event.target.closest(selector);
        const item = at('.stqa_prep_item');
        const index = item ? rows.findIndex(row => row.key === item.dataset.key) : -1;
        const row = rows[index];
        if (at('.stqa_prep_note a')) {
            undo?.();
            undo = null;
            picked = open = null;
            note.classList.remove('stqa_shown');
        } else if (at('.stqa_prep_note')) {
            // Tapped beside its 되돌리기: put away (what it said stays done)
            forget();
            return;
        } else if (at('[data-tab]')) {
            tab = at('[data-tab]').dataset.tab;
            picked = null;
        } else if (at('[data-do="cancel"]')) {
            picked = null;
        } else if (picked && !picked.swap && (at('[data-do="top"]') || at('[data-do="bottom"]'))) {
            // Straight to the top or the bottom (the bottom has no row whose place to take)
            place(at('[data-do="top"]') ? 0 : Infinity);
        } else if (at('[data-do="whole"]')) {
            whole = !whole;
        } else if (at('[data-only]')) {
            only = only === at('[data-only]').dataset.only ? null : at('[data-only]').dataset.only;
            picked = null;
        } else if (at('[data-all]')) {
            differ.forEach(({ field }) => (pick[field] = at('[data-all]').dataset.all));
        } else if (at('[data-field]')) {
            pick[at('[data-field]').dataset.field] = at('[data-field]').dataset.side;
        } else if (at('[data-ask]')) {
            if (at('[data-ask]').dataset.ask === 'yes') {
                keep(`${nameOf(row.key)}: 이전 내용으로 바꿨습니다`);
                row.src = 'old';
                flash = row.key;
            }
            picked = null;
        } else if (at('[data-src]')) {
            row.src = at('[data-src]').dataset.src;
            forget();
        } else if (at('[data-do="out"]')) {
            keep(`${nameOf(row.key)}: 뺐습니다`);
            rows.splice(index, 1);
            memo[row.key] = { src: row.src, on: row.on };
            open = picked = null;
        } else if (at('[data-do="lines"]')) {
            fullText = open;
        } else if (at('.stqa_prep_detail')) {
            return;
        } else if (at('.stqa_prep_toggle')) {
            row.on = !row.on;
            forget();
        } else if (picked?.swap && !at('.stqa_prep_take')) {
            // Asked about one item: a tap anywhere else lets go
            picked = null;
        } else if (row && picked && picked.key !== row.key) {
            // As ☰ 눌러서 옮기기 does: what was picked goes to the tapped row's place
            place(index);
        } else if (at('.stqa_prep_handle')) {
            picked = picked?.key === row.key ? null : { key: row.key, side: 'right' };
        } else if (row) {
            picked = null;
            open = open === row.key ? null : row.key;
        } else if (at('.stqa_prep_take')) {
            const key = at('.stqa_prep_take').dataset.key;
            const same = picked?.key === key && picked.side === 'left';
            // Its text as it is now has one place to go, the item itself, which asks first
            picked = same ? null : { key, side: 'left', swap: rows.some(other => other.key === key) };
            // With nothing in the list yet there is no row to tap: it goes in
            if (picked && !picked.swap && !rows.length) {
                keep(`${nameOf(key)}: 넣었습니다`);
                const was = memo[key] ?? {};
                rows.push({ key, src: pairs.get(key).neu ? was.src ?? 'new' : 'old', on: was.on ?? (pairs.get(key).old ?? pairs.get(key).neu).on });
                picked = null;
            }
        } else if (picked) {
            // A tap outside the lists lets go
            picked = null;
        } else {
            return;
        }
        draw();
    });

    draw();
    const result = await new Popup(content, POPUP_TYPE.CONFIRM, '', { okButton: '교체', cancelButton: '취소', wide: true, leftAlign: true }).show();
    clearTimeout(noteTimer);
    if (result !== POPUP_RESULT.AFFIRMATIVE) {
        return null;
    }
    if (differ.some(({ fresh }) => !fresh)) {
        const kept = Object.fromEntries(differ.filter(({ fresh }) => !fresh).map(({ field }) => [field, pick[field]]));
        getSettings().presetReplaceKeep = { ...(typeof saved === 'object' ? saved : {}), ...kept };
        SillyTavern.getContext().saveSettingsDebounced();
    }
    return mergePreset(now, file, paired, hasItems ? rows : null, pick);
}

let busy = false;

/** A file put in the place of a prompt (the one in use when none is named). */
async function replaceFrom(fileEntry, name = currentName()) {
    const exists = () => openai && name && name in (openai.openai_setting_names ?? {});
    if (!exists()) {
        toastr.info('교체할 프롬프트가 없습니다.', TITLE);
        return;
    }
    let file;
    try {
        file = JSON.parse(await fileEntry.text());
    } catch {
        file = null;
    }
    if (!file || typeof file !== 'object' || Array.isArray(file) || !(Array.isArray(file.prompts) || 'temperature' in file || 'openai_max_tokens' in file)) {
        toastr.error('프롬프트 파일이 아닙니다.', TITLE);
        return;
    }
    const inUse = currentName() === name;
    const saved = openai.openai_settings[openai.openai_setting_names[name]];
    const now = inUse ? inUseNow(saved, openai.oai_settings) : structuredClone(saved);
    const seen = stateOf(name, inUse);
    const merged = await compare(name, fileEntry.name, now, file, await nameFromFile(name, fileEntry.name));
    if (!merged) {
        return;
    }
    // (Another prompt picked, this one gone, or no longer as the window showed it: nothing is put over it)
    if (!exists() || (currentName() === name) !== inUse || stateOf(name, inUse) !== seen) {
        toastr.warning('그사이 프롬프트가 바뀌어 하지 않았습니다.', TITLE);
        return;
    }
    const oldName = name;
    // From here on it goes by its new name (looked at again: a prompt of that name may have come meanwhile)
    const ties = tiesOf(name);
    name = await putInPlace(name, merged.preset, true, await nameFromFile(name, fileEntry.name));
    if (merged.ids) {
        const has = new Set(merged.preset.prompts.map(item => item?.identifier));
        putTies(name, moveTies(tiesOf(name), merged.ids, id => has.has(id)));
    }
    // The prompt as the replacing left it (the one in use: once ST has it loaded). Undone only
    // while it is still that: the copy from before would be put over whatever was edited since
    let left = null;
    Promise.resolve(inUse ? openai.getPresetApplicationPromise?.() : null).catch(() => null)
        .then(() => (left = exists() ? stateOf(name, inUse) : null))
        .catch(error => console.warn(`[${MODULE}] The replaced prompt could not be read`, error));
    let undone = false;
    toastr.success('프롬프트를 교체했습니다. 이 알림을 누르면 되돌립니다.', TITLE, {
        timeOut: 15000,
        extendedTimeOut: 5000,
        onclick: () => {
            if (undone) {
                return;
            }
            undone = true;
            // (Another replacing started meanwhile: the two would save over each other)
            if (busy || !exists() || (currentName() === name) !== inUse) {
                toastr.warning('그사이 프롬프트가 바뀌어 되돌리지 않았습니다.', TITLE);
                return;
            }
            if (left !== null && stateOf(name, inUse) !== left) {
                toastr.warning('교체 뒤에 고친 내용이 있어 되돌리지 않았습니다.', TITLE);
                return;
            }
            busy = true;
            // (Back under its old name too, unless a prompt took that name meanwhile; told apart as
            // putInPlace tells them, without case)
            const taken = oldName !== name && Object.keys(openai.openai_setting_names).some(other => other !== name && sameName(other) === sameName(oldName));
            putInPlace(name, now, false, taken ? name : oldName)
                .then((back) => {
                    merged.ids && putTies(back, ties);
                    toastr.info('되돌렸습니다.', TITLE);
                })
                .catch((error) => {
                    console.error(`[${MODULE}] Undoing the prompt replacement failed`, error);
                    toastr.error('되돌리지 못했습니다.', TITLE);
                })
                .finally(() => (busy = false));
        },
    });
}

/** Whether a prompt can be replaced from its row in 프롬프트 관리. */
export const canReplacePreset = () => Boolean(openai) && isOn('presetReplace');

/** Asks for a file and puts it in the place of a prompt (the one in use when none is named). */
export function pickFileToReplace(name) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.settings';
    input.addEventListener('change', () => {
        const [fileEntry] = input.files ?? [];
        if (!fileEntry || busy) {
            return;
        }
        busy = true;
        replaceFrom(fileEntry, name)
            .catch((error) => {
                console.error(`[${MODULE}] Replacing the prompt failed`, error);
                toastr.error('교체하지 못했습니다.', TITLE);
            })
            .finally(() => (busy = false));
    });
    input.click();
}

function addButton() {
    const importButton = document.querySelector(IMPORT_BUTTON);
    if (!openai || !importButton || document.getElementById(BUTTON_ID)) {
        return;
    }
    const button = document.createElement('div');
    button.id = BUTTON_ID;
    button.className = 'margin0 menu_button menu_button_icon interactable';
    button.title = '교체: 지금 프롬프트를 파일의 새 버전으로 덮어쓰기';
    button.tabIndex = 0;
    button.innerHTML = '<i class="fa-fw fa-solid fa-file-arrow-up"></i>';
    button.addEventListener('click', () => pickFileToReplace());
    button.addEventListener('keydown', event => (event.key === 'Enter' || event.key === ' ') && (event.preventDefault(), pickFileToReplace()));
    importButton.after(button);
}

export function applyPresetReplace() {
    addButton();
    const button = document.getElementById(BUTTON_ID);
    if (button) {
        // (menu_button's own display would beat `hidden`)
        button.style.display = isOn('presetReplace') ? '' : 'none';
    }
}

export function initPresetReplace() {
    applyPresetReplace();
    const { eventSource, eventTypes } = SillyTavern.getContext();
    // (Also a prompt renamed with ST's own button)
    eventTypes.PRESET_RENAMED && eventSource.on(eventTypes.PRESET_RENAMED, followRename);
    eventSource.on(eventTypes.APP_READY, applyPresetReplace);
}
