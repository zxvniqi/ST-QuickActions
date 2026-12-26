// Prompt items from another prompt (preset):
//  - 가져오기 (the button by ✚ under the prompt list): tick items of another prompt and pick where
//    they go in this one; they come in as copies, each keeping its on / off.
//  - 교체 (the ··· menu of an item): the item takes another prompt's item's name, role, text
//    and placement; its own place in the list and its on / off stay. Undone from the notice.
import { MODULE } from './settings.js';
import { knownTranslations, translationsShown } from './entry-translate.js';
import { presetEntries } from './preset-manage.js';

const TITLE = '편의성 모음';
const GLOBAL_ORDER = 100001;

let openai = null;
try {
    openai = await import('../../../openai.js');
} catch (error) {
    console.warn(`[${MODULE}] Prompt manager not available; prompt import is off`, error);
}

const manager = () => openai?.promptManager ?? null;
const currentName = () => openai?.oai_settings?.preset_settings_openai ?? '';
const searchable = text => String(text ?? '').toLowerCase().replace(/\s+/g, '');
const ROLE_ICONS = { user: 'fa-user', assistant: 'fa-robot' };

function currentOrder() {
    const pm = manager();
    return pm?.activeCharacter ? pm.getPromptOrderForCharacter(pm.activeCharacter) : [];
}

/** Names of the saved prompts (presets), this one first. */
function presetNames() {
    const names = Object.keys(openai?.openai_setting_names ?? {});
    const current = currentName();
    return [current, ...names.filter(name => name !== current)].filter(name => names.includes(name));
}

/**
 * A prompt's items in its list's order: { prompt, enabled }. This prompt's come from the manager
 * (changes not saved yet included); another's from its saved copy. Markers (chat history and the
 * like) have no text of their own, so they are left out.
 */
function itemsOf(name) {
    const pm = manager();
    let prompts;
    let orders;
    if (name === currentName()) {
        prompts = pm.serviceSettings.prompts ?? [];
        orders = pm.serviceSettings.prompt_order ?? [];
    } else {
        const preset = openai.openai_settings?.[openai.openai_setting_names?.[name]];
        prompts = Array.isArray(preset?.prompts) ? preset.prompts : [];
        orders = Array.isArray(preset?.prompt_order) ? preset.prompt_order : [];
    }
    const ordered = orders.find(entry => entry.character_id === pm.activeCharacter?.id)
        ?? orders.find(entry => entry.character_id === GLOBAL_ORDER) ?? orders[0];
    const byId = new Map(prompts.map(prompt => [prompt.identifier, prompt]));
    const list = Array.isArray(ordered?.order)
        ? ordered.order.map(entry => ({ prompt: byId.get(entry.identifier), enabled: entry.enabled !== false }))
        : prompts.map(prompt => ({ prompt, enabled: prompt.enabled !== false }));
    return list.filter(item => item.prompt && !item.prompt.marker);
}

const SHOWN_NAME = '.completion_prompt_manager_prompt_name > [title]:not(.fa-solid)';

/**
 * Item names as the prompt list shows them now, when not as written: translated by this
 * extension, by a script or by another extension. By the name written, and by the item.
 */
function shownNames() {
    const pm = manager();
    const byName = new Map();
    const byId = new Map();
    for (const row of document.querySelectorAll('#completion_prompt_manager_list li[data-pm-identifier]')) {
        const prompt = pm?.getPromptById(row.dataset.pmIdentifier);
        const shown = row.querySelector(SHOWN_NAME)?.textContent.trim();
        if (prompt?.name && shown && shown !== prompt.name.trim()) {
            byName.set(prompt.name, shown);
            byId.set(prompt.identifier, shown);
        }
    }
    return { byName, byId };
}

/** Enter in a search box only searches: the window does not take it as a press of its button. */
const searchOnly = event => event.key === 'Enter' && event.stopPropagation();

const firstLine = text => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 140);

/**
 * The window's picking part: the prompt to take from, a search box, and its items (ticked, or
 * one chosen). Returns the element and a getter of the chosen items.
 */
function buildPicker({ multiple, exclude = null, onChange, onUndo = null }) {
    const box = document.createElement('div');
    box.className = 'stqa_pimport_pick';
    box.innerHTML = `
        <div class="stqa_pimport_from" role="button" tabindex="0"><span>가져올 프롬프트</span><b></b><i class="fa-solid fa-chevron-right"></i></div>
        <div class="stqa_panel_search stqa_pimport_item_search"><i class="fa-solid fa-magnifying-glass"></i><input class="text_pole" type="search" placeholder="항목 찾기"></div>
        <div class="stqa_pimport_list"></div>`;
    // 가져오기 brings each item's on / off along: the dot says which (교체 leaves it as it is: no dots)
    if (multiple) {
        box.querySelector('.stqa_pimport_list').insertAdjacentHTML('beforebegin', '<div class="stqa_pimport_legend"><span class="stqa_pimport_state stqa_on"></span>켜진 항목 (켜진 채로 들어옵니다)</div>');
    } else {
        box.classList.add('stqa_pimport_no_state');
    }
    const search = box.querySelector('.stqa_pimport_item_search input');
    const list = box.querySelector('.stqa_pimport_list');
    const current = currentName();
    // Another prompt first: taking from this very one is a copy within it
    // (The first one in the prompt list's order, as the list to pick from shows them)
    const names = presetNames();
    const known = new Set(names);
    const listed = presetEntries().flatMap(entry => (entry.folder ? entry.members : [entry.name])).filter(name => known.has(name));
    let from = listed.find(name => name !== current) ?? names.find(name => name !== current) ?? current;
    // Items put in already (가져오기 stays open): where each went. By the item itself, which stays
    // the same one however often its prompt is picked again
    const doneAt = new WeakMap();
    const ownNames = new Set(itemsOf(current).map(item => searchable(item.prompt.name)));
    let items = [];
    // Names translated before (文A): found by either; shown translated while the list shows translations
    let translated = new Map();
    // Names the prompt list shows in another wording right now (a script's or an extension's translation)
    const seen = shownNames().byName;
    const wordingOf = name => seen.get(name) ?? (translationsShown() ? translated.get(name) : undefined);
    const chosen = new Set();

    const draw = () => {
        const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean).map(searchable);
        list.replaceChildren();
        const shown = items.filter(item => words.every(word => searchable(`${item.prompt.name} ${translated.get(item.prompt.name) ?? ''} ${seen.get(item.prompt.name) ?? ''} ${item.prompt.content}`).includes(word)));
        const positions = new Map(items.map((item, i) => [item, i + 1]));
        for (const item of shown) {
            const row = document.createElement('label');
            row.className = 'stqa_pimport_row';
            row.innerHTML = `<input type="${multiple ? 'checkbox' : 'radio'}" name="stqa_pimport"><span class="stqa_pimport_state"></span><span class="stqa_pimport_text"><b></b><small></small></span>`;
            const input = row.querySelector('input');
            input.checked = chosen.has(item);
            row.classList.toggle('stqa_pimport_chosen', input.checked);
            row.querySelector('.stqa_pimport_state').classList.toggle('stqa_on', item.enabled);
            row.querySelector('.stqa_pimport_state').title = item.enabled ? '켜짐' : '꺼짐';
            const name = row.querySelector('b');
            const role = ROLE_ICONS[item.prompt.role];
            role && name.insertAdjacentHTML('afterbegin', `<i class="fa-solid ${role}"></i> `);
            const original = item.prompt.name || '(이름 없음)';
            const translation = wordingOf(item.prompt.name);
            name.append(translation ?? original);
            name.title = translation ? `${original} / ${translation}` : original;
            if (ownNames.has(searchable(item.prompt.name)) && from !== current) {
                name.insertAdjacentHTML('beforeend', ' <span class="stqa_pimport_same">같은 이름 있음</span>');
            }
            row.querySelector('small').textContent = `#${positions.get(item)} · ${firstLine(item.prompt.content) || '(내용 없음)'}`;
            if (doneAt.has(item.prompt)) {
                row.classList.add('stqa_pimport_done');
                const where = document.createElement('em');
                where.className = 'stqa_pimport_where';
                where.innerHTML = '<i class="fa-solid fa-check"></i> ';
                where.append(doneAt.get(item.prompt));
                row.querySelector('.stqa_pimport_text').append(where);
                if (onUndo) {
                    const undo = document.createElement('span');
                    undo.className = 'stqa_pimport_undo fa-solid fa-rotate-left';
                    undo.title = '가져오기 되돌리기';
                    // (The row is a label: the tap is not one on its tick box)
                    undo.addEventListener('click', (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        onUndo(item);
                    });
                    row.append(undo);
                }
            }
            input.addEventListener('change', () => {
                if (!multiple) {
                    chosen.clear();
                    list.querySelectorAll('.stqa_pimport_chosen').forEach(other => other.classList.remove('stqa_pimport_chosen'));
                }
                input.checked ? chosen.add(item) : chosen.delete(item);
                row.classList.toggle('stqa_pimport_chosen', input.checked);
                onChange?.([...chosen]);
            });
            list.append(row);
        }
        if (!shown.length) {
            list.innerHTML = `<div class="stqa_pimport_none">${items.length ? '찾은 항목이 없습니다.' : '가져올 항목이 없습니다.'}</div>`;
        }
    };
    const load = async () => {
        const source = from;
        items = itemsOf(from).filter(item => item.prompt.identifier !== exclude || from !== current);
        chosen.clear();
        // (The prompt before's translations are not this one's)
        translated = new Map();
        onChange?.([]);
        draw();
        list.scrollTop = 0;
        let found = new Map();
        try {
            found = await knownTranslations(items.map(item => item.prompt.name).filter(Boolean));
        } catch {
            // Shown as written
        }
        // (Another prompt picked meanwhile: that one draws itself, with its own translations)
        if (from === source && found.size) {
            translated = found;
            draw();
        }
    };
    // The prompt to take from: picked in a window of its own, in the prompt list's order (folders, search)
    const head = box.querySelector('.stqa_pimport_from');
    const labelOf = name => (name === current ? `${name} (지금)` : name);
    const drawHead = () => (head.querySelector('b').textContent = labelOf(from));
    let choosing = false;
    const choosePreset = async () => {
        if (choosing) {
            return;
        }
        choosing = true;
        const { Popup, POPUP_TYPE } = SillyTavern.getContext();
        const content = document.createElement('div');
        content.className = 'stqa_pimport_presets';
        content.innerHTML = '<h3>가져올 프롬프트</h3><div class="stqa_panel_search"><i class="fa-solid fa-magnifying-glass"></i><input class="text_pole" type="search" placeholder="프롬프트 찾기"></div><div class="stqa_pimport_preset_rows"></div>';
        const presetSearch = content.querySelector('input');
        const presetRows = content.querySelector('.stqa_pimport_preset_rows');
        // This prompt itself comes first, above the list (not in its own place in it)
        const other = name => known.has(name) && name !== current;
        const entries = presetEntries()
            .map(entry => (entry.folder ? { ...entry, members: entry.members.filter(other) } : entry))
            .filter(entry => (entry.folder ? entry.members.length : other(entry.name)));
        const own = known.has(current) ? [current] : [];
        // The folder with the prompt chosen starts open
        const unfolded = new Set(entries.filter(entry => entry.folder && entry.members.includes(from)).map(entry => entry.folder.id));
        let popup = null;
        const itemRow = (name, nested) => {
            const row = document.createElement('div');
            row.className = `stqa_preset_item${name === from ? ' stqa_active' : ''}${nested ? ' stqa_nested' : ''}`;
            row.textContent = labelOf(name);
            row.addEventListener('click', () => {
                from = name;
                drawHead();
                load();
                popup?.complete(null);
            });
            return row;
        };
        const drawPresets = () => {
            const words = presetSearch.value.trim().toLowerCase().split(/\s+/).filter(Boolean).map(searchable);
            const rows = [];
            if (words.length) {
                const names = [...own, ...entries.flatMap(entry => (entry.folder ? entry.members : [entry.name]))];
                rows.push(...names.filter(name => words.every(word => searchable(name).includes(word))).map(name => itemRow(name, false)));
            } else {
                rows.push(...own.map(name => itemRow(name, false)));
                for (const entry of entries) {
                    if (!entry.folder) {
                        rows.push(itemRow(entry.name, false));
                        continue;
                    }
                    const open = unfolded.has(entry.folder.id);
                    const folder = document.createElement('div');
                    folder.className = `stqa_preset_folder${open ? ' stqa_open' : ''}${entry.members.includes(from) ? ' stqa_holds_current' : ''}`;
                    folder.innerHTML = '<i class="fa-solid fa-chevron-right"></i><span></span><small></small>';
                    folder.querySelector('span').textContent = entry.folder.name;
                    folder.querySelector('small').textContent = entry.members.length;
                    folder.addEventListener('click', () => {
                        open ? unfolded.delete(entry.folder.id) : unfolded.add(entry.folder.id);
                        drawPresets();
                    });
                    rows.push(folder);
                    open && rows.push(...entry.members.map(name => itemRow(name, true)));
                }
            }
            if (!rows.length) {
                const none = document.createElement('div');
                none.className = 'stqa_preset_none';
                none.textContent = '없음';
                rows.push(none);
            }
            presetRows.replaceChildren(...rows);
        };
        presetSearch.addEventListener('input', drawPresets);
        presetSearch.addEventListener('keydown', searchOnly);
        drawPresets();
        try {
            popup = new Popup(content, POPUP_TYPE.TEXT, '', { okButton: '닫기', leftAlign: true });
            const shown = popup.show();
            setTimeout(() => presetRows.querySelector('.stqa_active')?.scrollIntoView({ block: 'center' }));
            await shown;
        } finally {
            choosing = false;
        }
    };
    head.addEventListener('click', choosePreset);
    head.addEventListener('keydown', event => (event.key === 'Enter' || event.key === ' ') && (event.preventDefault(), choosePreset()));
    search.addEventListener('input', draw);
    search.addEventListener('keydown', searchOnly);
    drawHead();
    load();
    return {
        box,
        picked: () => [...chosen],
        from: () => from,
        /** Items put in: marked with where they went, and no longer ticked. */
        markDone(done, label) {
            done.forEach(item => doneAt.set(item.prompt, label));
            chosen.clear();
            onChange?.([]);
            draw();
        },
        /** An item taken back out: as before it was put in (`label`: where a copy still in went). */
        unmark(item, label) {
            label ? doneAt.set(item.prompt, label) : doneAt.delete(item.prompt);
            draw();
        },
    };
}

// Items just brought in: marked ("가져옴") for a few seconds (the list is drawn anew often, so each drawing
// marks them again, as far into the fading as they are)
const FRESH_MS = 5000;
let fresh = { ids: [], at: 0 };

let freshTimer = null;

/** The marks taken off (not only faded: a faded mark shows again when its panel is opened again). */
function clearFresh() {
    clearTimeout(freshTimer);
    freshTimer = null;
    for (const row of document.querySelectorAll('#completion_prompt_manager_list li.stqa_prompt_fresh')) {
        row.classList.remove('stqa_prompt_fresh');
        row.style.removeProperty('--stqa-fresh-delay');
    }
    document.querySelectorAll('#completion_prompt_manager_list .stqa_fresh_tag').forEach(tag => tag.remove());
}

export function markFresh() {
    const elapsed = Date.now() - fresh.at;
    if (elapsed >= FRESH_MS) {
        fresh.ids.length && clearFresh();
        fresh = { ids: [], at: 0 };
        return;
    }
    clearTimeout(freshTimer);
    freshTimer = setTimeout(markFresh, FRESH_MS - elapsed + 30);
    for (const id of fresh.ids) {
        const row = document.querySelector(`#completion_prompt_manager_list li[data-pm-identifier="${CSS.escape(id)}"]`);
        if (!row || row.classList.contains('stqa_prompt_fresh')) {
            continue;
        }
        row.classList.add('stqa_prompt_fresh');
        row.style.setProperty('--stqa-fresh-delay', `${-elapsed}ms`);
        const name = row.querySelector('.completion_prompt_manager_prompt_name');
        if (name) {
            const tag = document.createElement('span');
            tag.className = 'stqa_fresh_tag';
            tag.textContent = '가져옴';
            name.append(tag);
        }
    }
}

/** The OK button of the window that is open, to say how many it will take. */
const okOf = content => content.closest('.popup')?.querySelector('.popup-button-ok');

async function saveAndDraw(changed = []) {
    const pm = manager();
    // (Token counts of changed items are counted anew, as ST does for its own changes)
    const counts = pm.tokenHandler?.getCounts?.();
    counts && changed.forEach(identifier => (counts[identifier] = null));
    pm.render();
    await pm.saveServiceSettings();
}

/** The prompt changed while the window was open: nothing is done to the other one. */
function samePrompt(name) {
    if (currentName() === name) {
        return true;
    }
    toastr.warning('다른 프롬프트가 열려 작업을 중단했습니다.', TITLE);
    return false;
}

/** 가져오기: ticked items of another prompt, copied into this one where chosen. */
export async function openImport() {
    const pm = manager();
    if (!pm?.activeCharacter) {
        return;
    }
    const { Popup, POPUP_TYPE, POPUP_RESULT } = SillyTavern.getContext();
    const preset = currentName();
    const content = document.createElement('div');
    content.className = 'stqa_pimport';
    content.innerHTML = '<h3>다른 프롬프트에서 가져오기</h3>';
    const picker = buildPicker({
        multiple: true,
        onUndo: item => takeOut(item).catch((error) => {
            console.error(`[${MODULE}] Taking an imported item out failed`, error);
            toastr.error('빼지 못했습니다.', TITLE);
        }),
        onChange: (picked) => {
            const ok = okOf(content);
            if (ok) {
                ok.textContent = picked.length ? `${picked.length}개 넣기` : '넣기';
                ok.classList.toggle('disabled', !picked.length);
            }
        },
    });
    // Where they go: this prompt's list as it looks, the item to put them under tapped (or 맨 위);
    // a line shows the spot
    const place = document.createElement('div');
    place.className = 'stqa_pimport_place';
    place.innerHTML = '<div class="stqa_pimport_place_head" role="button" tabindex="0"><span>넣을 위치</span><b></b></div><div class="stqa_pimport_slots" hidden></div>';
    const head = place.querySelector('.stqa_pimport_place_head');
    const slots = place.querySelector('.stqa_pimport_slots');
    let order = currentOrder().filter(entry => pm.getPromptById(entry.identifier));
    let where = order.at(-1)?.identifier ?? 'top';
    let shownById = shownNames().byId;
    const nameOf = id => shownById.get(id) ?? (pm.getPromptById(id)?.name || '(이름 없음)');
    const drawPlace = () => {
        head.querySelector('b').textContent = where === 'top' ? '맨 위' : where === order.at(-1)?.identifier ? '맨 아래' : `${nameOf(where)} 아래`;
        slots.querySelectorAll('.stqa_pimport_slot').forEach(slot => slot.classList.toggle('stqa_pimport_here', slot.dataset.at === where));
    };
    const slot = (at, label, top = false) => {
        const row = document.createElement('div');
        row.className = `stqa_pimport_slot${top ? ' stqa_pimport_slot_top' : ''}`;
        row.dataset.at = at;
        row.textContent = label;
        row.addEventListener('click', () => {
            where = at;
            drawPlace();
        });
        return row;
    };
    /** The list to pick the place from, as this prompt is now (again after each putting in). */
    const fillSlots = () => {
        order = currentOrder().filter(entry => pm.getPromptById(entry.identifier));
        shownById = shownNames().byId;
        if (where !== 'top' && !order.some(entry => entry.identifier === where)) {
            where = order.at(-1)?.identifier ?? 'top';
        }
        slots.replaceChildren(slot('top', '맨 위', true), ...order.map(entry => slot(entry.identifier, nameOf(entry.identifier))));
        drawPlace();
    };
    fillSlots();
    const toggleSlots = () => {
        slots.hidden = !slots.hidden;
        head.classList.toggle('stqa_open', !slots.hidden);
        !slots.hidden && slots.querySelector('.stqa_pimport_here')?.scrollIntoView({ block: 'nearest' });
    };
    head.addEventListener('click', toggleSlots);
    head.addEventListener('keydown', event => (event.key === 'Enter' || event.key === ' ') && (event.preventDefault(), toggleSlots()));
    drawPlace();
    content.append(picker.box, place);

    // 넣기 puts the ticked items in and leaves the window open: others can go to another place
    // right after. Every item put in while it was open is marked once it closes.
    const allFresh = [];
    let busy = false;
    // The copies each item was put in as, the latest last
    const putAs = new Map();
    /** Drawn now, saved behind: ST saves a moment later, and nothing here waits for that. */
    const saveBehind = (changed) => {
        saveAndDraw(changed).catch((error) => {
            console.error(`[${MODULE}] Saving the prompt failed`, error);
            toastr.error('저장하지 못했습니다.', TITLE);
        });
        fillSlots();
    };
    /** ↩ on an item put in: that copy is taken back out of this prompt. */
    const takeOut = async (item) => {
        const copies = putAs.get(item.prompt);
        const put = copies?.at(-1);
        if (!put || busy || !samePrompt(preset)) {
            return;
        }
        const copy = pm.getPromptById(put.identifier);
        if (copy && JSON.stringify(copy) !== put.text) {
            toastr.warning('가져온 항목이 수정되어 목록에 남겨 두었습니다.', TITLE);
            return;
        }
        busy = true;
        try {
            // The next ones no longer go under it: under the one before it
            if (where === put.identifier) {
                const now = currentOrder();
                const at = now.findIndex(entry => entry.identifier === where);
                where = at > 0 ? now[at - 1].identifier : 'top';
            }
            const prompts = pm.serviceSettings.prompts;
            copy && prompts.includes(copy) && prompts.splice(prompts.indexOf(copy), 1);
            for (const list of pm.serviceSettings.prompt_order ?? []) {
                const at = Array.isArray(list?.order) ? list.order.findIndex(entry => entry.identifier === put.identifier) : -1;
                at !== -1 && list.order.splice(at, 1);
            }
            allFresh.includes(put.identifier) && allFresh.splice(allFresh.indexOf(put.identifier), 1);
            // Put in more than once: the latest copy goes, and the item stays marked for the ones before it
            copies.pop();
            if (!copies.length) {
                putAs.delete(item.prompt);
            }
            // (Its mark then says where the copy before it went, not where this one was)
            picker.unmark(item, copies.at(-1)?.label);
            saveBehind();
        } finally {
            busy = false;
        }
    };
    const putIn = async () => {
        const picked = picker.picked();
        if (!picked.length || !samePrompt(preset)) {
            return;
        }
        const label = head.querySelector('b').textContent;
        const entries = picked.map(({ prompt, enabled }) => {
            const copy = structuredClone(prompt);
            copy.identifier = pm.getUuidv4();
            // A copy of ST's own prompt (Main Prompt...) is an ordinary prompt here
            copy.system_prompt = false;
            copy.marker = false;
            copy.enabled = enabled;
            pm.serviceSettings.prompts.push(copy);
            // (Taken back out only while it is as it was put in)
            putAs.has(prompt) || putAs.set(prompt, []);
            putAs.get(prompt).push({ identifier: copy.identifier, text: JSON.stringify(copy), label });
            return { identifier: copy.identifier, enabled };
        });
        // (The list asked about may have changed meanwhile: placed against it as it is now)
        const now = currentOrder();
        const below = now.findIndex(entry => entry.identifier === where);
        const at = where === 'top' ? 0 : below !== -1 ? below + 1 : now.length;
        now.splice(at, 0, ...entries);
        // Marked and placed for the next ones before the saving (which may take a while, or fail:
        // the items are in the list either way)
        allFresh.push(...entries.map(entry => entry.identifier));
        // The next ones go under these (in the order they are put in), unless another place is picked
        where = entries.at(-1).identifier;
        picker.markDone(picked, label);
        saveBehind(entries.map(entry => entry.identifier));
    };
    const popup = new Popup(content, POPUP_TYPE.CONFIRM, '', {
        okButton: '넣기',
        cancelButton: '닫기',
        leftAlign: true,
        onClosing: (closing) => {
            if (closing.result !== POPUP_RESULT.AFFIRMATIVE) {
                return true;
            }
            if (!busy) {
                busy = true;
                putIn().catch((error) => {
                    console.error(`[${MODULE}] Import failed`, error);
                    toastr.error('가져오지 못했습니다.', TITLE);
                }).finally(() => (busy = false));
            }
            return false;
        },
    });
    const shown = popup.show();
    okOf(content)?.classList.add('disabled');
    await shown;
    if (allFresh.length) {
        fresh = { ids: allFresh, at: Date.now() };
        markFresh();
        document.querySelector('.stqa_prompt_fresh')?.scrollIntoView({ block: 'nearest' });
    }
}

/** 교체: this item takes another item's name, role, text and placement (its place and on / off stay). */
export async function openReplace(identifier) {
    const pm = manager();
    const target = pm?.getPromptById(identifier);
    if (!target || target.marker) {
        return;
    }
    const { Popup, POPUP_TYPE, POPUP_RESULT } = SillyTavern.getContext();
    const preset = currentName();
    const content = document.createElement('div');
    content.className = 'stqa_pimport';
    content.innerHTML = '<h3></h3>';
    content.querySelector('h3').textContent = `'${shownNames().byId.get(identifier) ?? target.name ?? ''}' 교체`;
    content.insertAdjacentHTML('beforeend', '<div class="stqa_hint">현재 위치와 켜짐 상태는 유지합니다. 이름, 역할, 내용과 나머지 설정은 선택한 항목으로 바뀝니다.</div>');
    const picker = buildPicker({
        multiple: false,
        exclude: identifier,
        onChange: (picked) => {
            okOf(content)?.classList.toggle('disabled', !picked.length);
        },
    });
    content.append(picker.box);
    const popup = new Popup(content, POPUP_TYPE.CONFIRM, '', { okButton: '교체', cancelButton: '취소', leftAlign: true });
    const shown = popup.show();
    okOf(content)?.classList.add('disabled');
    if (await shown !== POPUP_RESULT.AFFIRMATIVE) {
        return;
    }
    const [source] = picker.picked();
    if (!source || !samePrompt(preset) || pm.getPromptById(identifier) !== target) {
        return;
    }
    const before = structuredClone(target);
    const keep = { identifier: target.identifier, system_prompt: target.system_prompt, marker: target.marker, enabled: target.enabled };
    // The same object, filled anew: the list and every order keep pointing at it
    for (const key of Object.keys(target)) {
        delete target[key];
    }
    Object.assign(target, structuredClone(source.prompt), keep);
    // Undone once, and only while the item is as the replacement left it (a later edit stays)
    const after = JSON.stringify(target);
    // Drawn now, saved behind: ST saves a moment later (and never says so when that fails), and
    // the notice to undo it does not wait for that
    saveAndDraw([identifier]).catch((error) => {
        console.error(`[${MODULE}] Saving the prompt failed`, error);
        toastr.error('저장하지 못했습니다.', TITLE);
    });
    let undone = false;
    const notice = toastr.success(`'${before.name ?? ''}'을(를) 교체했습니다. 이 알림을 누르면 되돌립니다.`, TITLE, {
        timeOut: 10000,
        onclick: async () => {
            if (undone) {
                return;
            }
            undone = true;
            if (currentName() !== preset || pm.getPromptById(identifier) !== target || JSON.stringify(target) !== after) {
                toastr.warning('그사이 바뀌어 되돌리지 않았습니다.', TITLE);
                return;
            }
            for (const key of Object.keys(target)) {
                delete target[key];
            }
            Object.assign(target, before);
            try {
                await saveAndDraw([identifier]);
                toastr.info('되돌렸습니다.', TITLE);
            } catch (error) {
                console.error(`[${MODULE}] Undoing the replacement failed`, error);
                toastr.error('되돌리지 못했습니다.', TITLE);
            }
        },
    });
    return notice;
}
