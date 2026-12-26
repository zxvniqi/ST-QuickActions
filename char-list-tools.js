// Character list: a ★ (favorite) and a tag button on each character, so neither needs the
// character opened. Tags are ST's own (same list, same filters).
import { MODULE, isOn } from './settings.js';
// Whole modules, not names: one ST renames leaves the rest of this extension loading
import * as tagsApi from '../../../tags.js';
import * as filters from '../../../filters.js';
import * as utils from '../../../utils.js';
import * as mods from '../../../RossAscends-mods.js';
import { escapeHtml } from './util.js';
import { onlyOwnChanges } from './mutations.js';

const TITLE = '편의성 모음';
const LIST = '#rm_print_characters_block';
const FLOAT_CLASS = 'stqa_char_tools_float';

const characterOf = row => SillyTavern.getContext().characters[Number(row.getAttribute('data-chid'))];

export function isFav(character) {
    return character.fav === true || character.fav === 'true';
}

// Characters whose ★ is being saved (a second tap meanwhile waits for nothing: it is ignored)
const favSaving = new Set();

export async function toggleFav(character) {
    if (favSaving.has(character.avatar)) {
        return;
    }
    favSaving.add(character.avatar);
    try {
        await saveFav(character);
    } catch (error) {
        console.error(`[${MODULE}] Favorite failed`, error);
        toastr.error('즐겨찾기를 바꾸지 못했습니다.', TITLE);
    } finally {
        favSaving.delete(character.avatar);
    }
}

async function saveFav(shown) {
    const context = SillyTavern.getContext();
    // (ST may have read the character anew since what was pressed was drawn: its copy is the one saved)
    const character = context.characters.find(one => one.avatar === shown.avatar) ?? shown;
    const fav = !isFav(character);
    // (The form of a new character, opened over it: its ★ is the new one's, and ST's save would
    // be of the new one)
    const open = !context.groupId && context.characters[context.characterId] === character
        && document.getElementById('form_create')?.getAttribute('actiontype') !== 'createcharacter';
    if (open && document.getElementById('favorite_button')) {
        // The open character: ST keeps its ★ itself and saves it with the character, so its own
        // button does it (a ★ saved around it would be put back by ST's next save of the character)
        $('#favorite_button').trigger('click');
    } else {
        const response = await fetch('/api/characters/merge-attributes', {
            method: 'POST',
            headers: context.getRequestHeaders(),
            body: JSON.stringify({ avatar: character.avatar, fav, data: { extensions: { fav } } }),
        });
        if (!response.ok) {
            toastr.error('즐겨찾기를 바꾸지 못했습니다.', TITLE);
            return;
        }
    }
    character.fav = fav;
    character.data ??= {};
    character.data.extensions ??= {};
    character.data.extensions.fav = fav;
    if (shown !== character) {
        shown.fav = fav;
        ((shown.data ??= {}).extensions ??= {}).fav = fav;
    }
    // Only what shows the favorite changes (redrawing the whole list is slow with many characters)
    document.querySelectorAll(`${LIST} .character_select[data-chid]`).forEach((row) => {
        if (characterOf(row) === character) {
            row.classList.toggle('is_fav', fav);
            decorate(row, row.querySelector('.stqa_char_tools')?.style.justifyContent ?? '');
        }
    });
    mods.favsToHotswap?.();
}

/** A colour as #rrggbb (what a colour picker takes), from whatever way ST kept it; '' when there is none. */
function hexOf(color) {
    if (!color) {
        return '';
    }
    const probe = document.createElement('canvas').getContext('2d');
    probe.fillStyle = '#000000';
    probe.fillStyle = String(color);
    const value = probe.fillStyle;
    if (/^#[0-9a-f]{6}$/i.test(value)) {
        return value;
    }
    const parts = value.match(/[\d.]+/g)?.slice(0, 3).map(Number);
    return parts?.length === 3 ? `#${parts.map(part => Math.round(part).toString(16).padStart(2, '0')).join('')}` : '';
}

/** Tags changed by hand (name, colours, gone): saved, and ST's own lists drawn anew. */
function tagsChanged() {
    const context = SillyTavern.getContext();
    context.saveSettingsDebounced();
    context.printCharactersDebounced?.();
}

export function paintTagChip(chip, tag) {
    chip.style.setProperty('--stqa_tag_color', tag.color || 'var(--SmartThemeBorderColor)');
    chip.style.setProperty('--stqa_tag_fill', tag.color || 'var(--SmartThemeBodyColor)');
    // (No text colour of its own: dark on a light fill, light on a dark one)
    const fill = hexOf(tag.color);
    const light = fill && (parseInt(fill.slice(1, 3), 16) * 299 + parseInt(fill.slice(3, 5), 16) * 587 + parseInt(fill.slice(5, 7), 16) * 114) / 1000 > 150;
    chip.style.setProperty('--stqa_tag_text', tag.color2 || (fill ? (light ? '#222' : '#fff') : 'var(--SmartThemeBlurTintColor)'));
}

/** One tag's name and colours changed, or the tag deleted (taken off every character). True: something changed. */
async function editTag(tag) {
    const { Popup, POPUP_TYPE, POPUP_RESULT } = SillyTavern.getContext();
    const form = document.createElement('div');
    form.className = 'stqa_tag_edit_form';
    form.innerHTML = `
        <div class="stqa_tag_preview"><div class="stqa_tag_chip stqa_active"><span></span></div></div>
        <input class="text_pole" type="text" maxlength="25" placeholder="태그 이름">
        <div class="stqa_tag_colors">
            <label><span>배경색</span><input type="color" data-color="color"><div class="menu_button fa-solid fa-xmark" data-clear="color" title="배경색 없애기"></div></label>
            <label><span>글자색</span><input type="color" data-color="color2"><div class="menu_button fa-solid fa-xmark" data-clear="color2" title="글자색 없애기"></div></label>
        </div>`;
    const draft = { name: tag.name, color: tag.color || '', color2: tag.color2 || '' };
    const name = form.querySelector('input[type="text"]');
    const chip = form.querySelector('.stqa_tag_chip');
    name.value = draft.name;
    const show = () => {
        chip.querySelector('span').textContent = name.value.trim() || tag.name;
        paintTagChip(chip, draft);
        for (const input of form.querySelectorAll('[data-color]')) {
            const value = hexOf(draft[input.dataset.color]);
            input.value = value || (input.dataset.color === 'color' ? '#888888' : '#ffffff');
            input.classList.toggle('stqa_tag_unset', !value);
        }
    };
    name.addEventListener('input', show);
    form.addEventListener('input', (event) => {
        const key = event.target.dataset?.color;
        if (key) {
            draft[key] = event.target.value;
            show();
        }
    });
    form.addEventListener('click', (event) => {
        const key = event.target.closest('[data-clear]')?.dataset.clear;
        if (key) {
            draft[key] = '';
            show();
        }
    });
    show();
    const result = await new Popup(form, POPUP_TYPE.CONFIRM, '', {
        okButton: '저장', cancelButton: '취소',
        customButtons: [{ text: '태그 삭제', result: POPUP_RESULT.CUSTOM1, classes: ['stqa_shared_delete'] }],
    }).show();
    if (result === POPUP_RESULT.CUSTOM1) {
        if (!await Popup.show.confirm('태그 삭제', `‘${escapeHtml(tag.name)}’ 태그를 삭제할까요? 모든 캐릭터에서 사라지며 복원할 수 없습니다.`)) {
            return false;
        }
        const index = tagsApi.tags.indexOf(tag);
        index >= 0 && tagsApi.tags.splice(index, 1);
        for (const list of Object.values(tagsApi.tag_map ?? {})) {
            const at = Array.isArray(list) ? list.indexOf(tag.id) : -1;
            at >= 0 && list.splice(at, 1);
        }
        tagsChanged();
        return true;
    }
    if (result !== POPUP_RESULT.AFFIRMATIVE) {
        return false;
    }
    const wanted = name.value.trim();
    if (wanted && wanted !== tag.name && tagsApi.tags.some(other => other !== tag && other.name.toLowerCase() === wanted.toLowerCase())) {
        toastr.info('같은 이름의 태그가 이미 있습니다.', '편의성 모음');
    } else if (wanted) {
        tag.name = wanted;
    }
    tag.color = draft.color;
    tag.color2 = draft.color2;
    tagsChanged();
    return true;
}

/**
 * Tags for the characters (avatar files): tap a tag to give it to all of them, tap again to take
 * it away; 고치기 turns the taps into edits (name, colours, delete). Without characters: the tags
 * themselves, to edit.
 */
export async function openTagPopup(avatars = []) {
    const { Popup, POPUP_TYPE } = SillyTavern.getContext();
    const content = document.createElement('div');
    content.className = 'stqa_tag_popup';
    const manage = !avatars.length;
    let editing = manage;
    content.innerHTML = `
        <div class="stqa_tag_head"><h3></h3><div class="menu_button menu_button_icon stqa_tag_mode"><i class="fa-solid fa-palette"></i><span>이름·색상 편집</span></div></div>
        <div class="stqa_tag_new"><input class="text_pole" type="search" maxlength="25" placeholder="태그 검색 또는 새 이름 입력"><div class="menu_button menu_button_icon" title="이 이름으로 새 태그"><i class="fa-solid fa-plus"></i><span>새 태그</span></div></div>
        <div class="stqa_tag_chips"></div>`;
    content.querySelector('h3').textContent = manage ? '태그 관리' : avatars.length > 1 ? `태그 · ${avatars.length}명` : `태그 · ${SillyTavern.getContext().characters.find(c => c.avatar === avatars[0])?.name ?? ''}`;
    const mode = content.querySelector('.stqa_tag_mode');
    const input = content.querySelector('.stqa_tag_new input');
    const chips = content.querySelector('.stqa_tag_chips');
    mode.hidden = manage;
    const has = (tag, avatar) => (tagsApi.tag_map?.[avatar] ?? []).includes(tag.id);
    const render = () => {
        mode.classList.toggle('stqa_tag_mode_on', editing && !manage);
        content.classList.toggle('stqa_tag_editing', editing);
        const query = input.value.trim().toLowerCase();
        const count = tag => avatars.filter(avatar => has(tag, avatar)).length;
        // Those the characters have first, then by name
        const sorted = [...tagsApi.tags].filter(tag => !query || tag.name.toLowerCase().includes(query))
            .sort((a, b) => (count(b) > 0) - (count(a) > 0) || a.name.localeCompare(b.name));
        chips.replaceChildren(...sorted.map((tag) => {
            const given = count(tag);
            const chip = document.createElement('div');
            chip.className = `stqa_tag_chip${avatars.length && given === avatars.length ? ' stqa_active' : given ? ' stqa_partial' : ''}`;
            chip.innerHTML = `<i class="fa-solid ${editing ? 'fa-pen' : 'fa-check'}"></i><span></span>`;
            chip.querySelector('span').textContent = tag.name;
            paintTagChip(chip, tag);
            chip.addEventListener('click', async () => {
                if (editing) {
                    await editTag(tag);
                } else {
                    given === avatars.length ? tagsApi.removeTagFromEntity(tag, avatars) : tagsApi.addTagsToEntity(tag, avatars);
                }
                render();
            });
            return chip;
        }));
        sorted.length || chips.append('없음');
    };
    const create = () => {
        const name = input.value.trim();
        if (!name) {
            input.focus();
            return;
        }
        let tag = tagsApi.tags.find(item => item.name.toLowerCase() === name.toLowerCase());
        if (!tag) {
            // The same fields ST gives a new tag
            tag = {
                id: utils.uuidv4(),
                name,
                folder_type: tagsApi.TAG_FOLDER_DEFAULT_TYPE,
                filter_state: filters.DEFAULT_FILTER_STATE,
                sort_order: Math.max(0, ...tagsApi.tags.map(item => item.sort_order ?? 0)) + 1,
                is_hidden_on_character_card: false,
                color: '',
                color2: '',
                create_date: Date.now(),
            };
            tagsApi.tags.push(tag);
            tagsChanged();
        }
        avatars.length && tagsApi.addTagsToEntity(tag, avatars);
        input.value = '';
        render();
    };
    mode.addEventListener('click', () => {
        editing = !editing;
        render();
    });
    input.addEventListener('input', render);
    content.querySelector('.stqa_tag_new .menu_button').addEventListener('click', create);
    // (Not the Enter that ends a Korean syllable being typed)
    input.addEventListener('keydown', event => event.key === 'Enter' && !event.isComposing && event.keyCode !== 229 && create());
    render();
    await new Popup(content, POPUP_TYPE.TEXT, '', { okButton: '닫기', allowVerticalScrolling: true }).show();
}

/** Adds the buttons to a card (or brings its ☆ up to date); returns whether they were new. */
function decorate(row, justify) {
    const character = characterOf(row);
    if (!character) {
        return false;
    }
    let tools = row.querySelector('.stqa_char_tools');
    const added = !tools;
    if (added) {
        tools = document.createElement('div');
        tools.className = 'stqa_char_tools';
        tools.innerHTML = '<div class="stqa_char_tool" data-tool="fav" title="즐겨찾기"></div><div class="stqa_char_tool fa-solid fa-tag" data-tool="tag" title="태그"></div>';
        // Where the card's tags were, lined up the way the theme lines up the tags; the tags go
        // under it, smaller (CSS)
        const tags = row.querySelector('.tags');
        tags ? tags.before(tools) : row.append(tools);
    }
    // (Each time: list and grid view line the tags up differently, and switching between them
    // keeps the cards)
    tools.style.justifyContent !== justify && (tools.style.justifyContent = justify);
    const star = tools.firstElementChild;
    const look = `stqa_char_tool ${isFav(character) ? 'fa-solid stqa_on' : 'fa-regular'} fa-star`;
    star.className !== look && (star.className = look);
    return added;
}

/**
 * Where the tags were works when the card has room there (a tall picture beside it). In
 * compact themes it would add a line to every card: the buttons go to the card's top right
 * corner instead, out of the layout. Measured on a card each time the list is drawn.
 */
function placeTools() {
    const row = document.querySelector(`${LIST} .character_select[data-chid]`);
    const tools = row?.querySelector('.stqa_char_tools');
    if (!tools || !row.offsetHeight) {
        return;
    }
    document.body.classList.remove(FLOAT_CLASS);
    tools.style.display = 'none';
    const without = row.offsetHeight;
    tools.style.display = '';
    document.body.classList.toggle(FLOAT_CLASS, row.offsetHeight > without + 2);
}

function decorateAll() {
    if (!isOn('charListTools')) {
        return;
    }
    const rows = document.querySelectorAll(`${LIST} .character_select[data-chid]`);
    const tags = rows[0]?.querySelector('.tags');
    // One theme for every card: its tag alignment is read once
    const justify = tags ? getComputedStyle(tags).justifyContent : '';
    let added = false;
    rows.forEach(row => (added = decorate(row, justify) || added));
    // Measuring forces a layout: only when cards got new buttons (resizes come by the observer)
    added && placeTools();
}


/** Taps on the ★ / tag buttons (not openings of the character). */
function onListClick(event) {
    if (!isOn('charListTools')) {
        return;
    }
    const row = event.target.closest('.character_select[data-chid]');
    const character = row && characterOf(row);
    if (!character) {
        return;
    }
    const tool = event.target.closest('.stqa_char_tool')?.dataset.tool;
    if (!tool) {
        return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (tool === 'fav') {
        toggleFav(character);
    } else {
        openTagPopup([character.avatar]).then(() => {
            const current = [...document.querySelectorAll(`${LIST} .character_select[data-chid]`)].find(el => characterOf(el)?.avatar === character.avatar);
            if (!current?.getClientRects().length) toastr.info(`태그 편집 후 현재 목록에 ‘${escapeHtml(character.name)}’ 캐릭터가 표시되지 않습니다.`, '편의성 모음');
        });
    }
}

export function applyCharListTools() {
    const on = isOn('charListTools');
    document.body.classList.toggle('stqa_char_tools_on', on);
    decorateAll();
}

export function initCharListTools() {
    // Capture: runs before ST's own handler that opens the character
    document.getElementById('rm_print_characters_block')?.addEventListener('click', onListClick, true);
    // ST redraws the list (pages, filters, search): new rows get the buttons
    const list = document.querySelector(LIST);
    if (list) {
        // Right away, in the same moment ST draws the cards (no flash of cards without buttons);
        // cards that have them already are only checked
        new MutationObserver(records => !onlyOwnChanges(records) && decorateAll()).observe(list, { childList: true, subtree: true });
        // Shown, resized or restyled by another theme: the room on a card may differ
        new ResizeObserver(placeTools).observe(list);
        // List view <-> grid view (a class on the page, the cards stay): the buttons sit differently in each
        let grid = document.body.classList.contains('charListGrid');
        new MutationObserver(() => {
            const now = document.body.classList.contains('charListGrid');
            if (now !== grid) {
                grid = now;
                requestAnimationFrame(() => {
                    decorateAll();
                    placeTools();
                });
            }
        }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
    applyCharListTools();
}
