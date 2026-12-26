// Folders for long lists: regex scripts and prompt presets. Regex scripts run in list order: a
// folder's scripts are kept next to each other, its row sits before the first one, folding hides
// them, and the row's ≡ drags the folder as a block. Presets are a dropdown and stay untouched:
// their folders show in the list it opens (preset-folders.js).
import { MODULE, getSettings, isOn } from './settings.js';
import { onlyOwnChanges } from './mutations.js';
import { atStartScreen } from './util.js';

const FOLDER_CLASS = 'stqa_folder';
const MEMBER_ATTR = 'data-stqa-folder';
const FOLDED_CLASS = 'stqa_folded';

export const FOLDER_AREAS = Object.freeze({

    regex: {
        title: '정규식',
        containers: ['#saved_regex_scripts', '#saved_scoped_scripts', '#saved_preset_scripts'],
        items: container => [...container.querySelectorAll(':scope > .regex-script-label[id]')],
        describe: item => ({ key: item.id, label: item.querySelector('.regex_script_name')?.textContent.trim() || item.id }),
    },
    presets: {
        title: '프롬프트',
        containers: ['#settings_preset_openai'],
        // Nothing is drawn into the dropdown itself
        listOnly: true,
        items: select => [...select.querySelectorAll('option')],
        // Presets are known by name (the option values are list positions)
        describe: option => ({ key: option.textContent.trim(), label: option.textContent.trim() }),
    },
});

// Folders unfolded right now (not saved: everything starts folded)
const unfolded = new Set();

export function getFolders(area) {
    const folders = getSettings().folders;
    folders[area] ??= [];
    return folders[area];
}

// The setting that switches each kind of folder on / off
const AREA_SETTING = Object.freeze({ regex: 'regexFolders', presets: 'presetFolders' });

/** The folders to show: none while that kind of folder is switched off (they stay saved). */
function shownFolders(area) {
    return isOn(AREA_SETTING[area]) ? getFolders(area) : [];
}

export function saveFolders(area, list) {
    getSettings().folders[area] = list;
    SillyTavern.getContext().saveSettingsDebounced();
    applyFolders(area);
}

/** Items of an area as they are now: element, key, label (for the folder editor). */
export function listAreaItems(area) {
    const config = FOLDER_AREAS[area];
    const items = [];
    for (const selector of config.containers) {
        const container = document.querySelector(selector);
        if (!container) {
            continue;
        }
        for (const element of config.items(container)) {
            items.push({ element, ...config.describe(element) });
        }
    }
    return items;
}

function folderRow(area, folder, tag) {
    const row = document.createElement(tag);
    row.className = `${FOLDER_CLASS}_header`;
    row.dataset.folderId = folder.id;
    // ≡ moves the folder as a block, like the scripts' own handle
    row.innerHTML = '<i class="fa-solid fa-bars stqa_folder_drag" title="끌어서 폴더째 순서 바꾸기"></i><span class="stqa_folder_name"></span><small class="stqa_folder_note"></small><i class="fa-solid fa-chevron-down stqa_folder_caret"></i>';
    row.querySelector('.stqa_folder_name').textContent = folder.name;
    row.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (event.target.closest('.stqa_folder_drag')) {
            return;
        }
        unfolded.has(folder.id) ? unfolded.delete(folder.id) : unfolded.add(folder.id);
        applyFolders(area);
    });
    return row;
}

/** Regex scripts: a folder row before the first item; folding hides the items. */
function applyMarkingFolders(area, container) {
    const config = FOLDER_AREAS[area];
    const folders = shownFolders(area);
    const items = config.items(container);
    const folderOf = new Map(folders.flatMap(folder => folder.keys.map(key => [key, folder])));
    // The rows there already are kept where they still fit (taken out and made anew each time, they flickered)
    const rowsThere = new Map();
    for (const row of container.querySelectorAll(`:scope > .${FOLDER_CLASS}_header`)) {
        rowsThere.has(row.dataset.folderId) ? row.remove() : rowsThere.set(row.dataset.folderId, row);
    }
    const firstOf = new Map();
    const countOf = new Map();
    for (const item of items) {
        const { key } = config.describe(item);
        const folder = folderOf.get(key);
        folder && countOf.set(folder.id, (countOf.get(folder.id) ?? 0) + 1);
        if (folder ? item.getAttribute(MEMBER_ATTR) !== folder.id : item.hasAttribute(MEMBER_ATTR)) {
            folder ? item.setAttribute(MEMBER_ATTR, folder.id) : item.removeAttribute(MEMBER_ATTR);
        }
        const folded = Boolean(folder) && !unfolded.has(folder.id);
        item.classList.contains(FOLDED_CLASS) !== folded && item.classList.toggle(FOLDED_CLASS, folded);
        if (folder && !firstOf.has(folder.id)) {
            firstOf.set(folder.id, item);
        }
    }
    for (const folder of folders) {
        const first = firstOf.get(folder.id);
        if (!first) {
            continue;
        }
        const row = rowsThere.get(folder.id) ?? folderRow(area, folder, first.tagName === 'LI' ? 'li' : 'div');
        rowsThere.delete(folder.id);
        const folded = !unfolded.has(folder.id);
        row.classList.contains(FOLDED_CLASS) !== folded && row.classList.toggle(FOLDED_CLASS, folded);
        const name = row.querySelector('.stqa_folder_name');
        name.textContent !== folder.name && (name.textContent = folder.name);
        const note = `${countOf.get(folder.id) ?? 0}개`;
        const count = row.querySelector('.stqa_folder_note');
        count.textContent !== note && (count.textContent = note);
        first.previousElementSibling !== row && first.before(row);
    }
    // (Folders with no script shown any more)
    rowsThere.forEach(row => row.remove());
    enableBlockDrag(area, container);
    enableMemberDrag(area, container);
}

/**
 * ST's own dragging of a script (its ☰), followed: dropped on a folder's row, or among a folder's
 * scripts, it goes into that folder; a folder's script dropped outside it leaves the folder. What
 * a drop would do shows on the script while it is dragged. Heard before ST saves the new order.
 */
function enableMemberDrag(area, container) {
    if (container.dataset.stqaMemberDrag || typeof $ !== 'function') {
        return;
    }
    container.dataset.stqaMemberDrag = '1';
    const config = FOLDER_AREAS[area];
    const isHeader = node => Boolean(node?.classList?.contains(`${FOLDER_CLASS}_header`));
    const folderIdOf = node => node?.getAttribute?.(MEMBER_ATTR) || null;
    const near = (node, step, skip) => {
        let found = node?.[step];
        while (found && skip.includes(found)) {
            found = found[step];
        }
        return found;
    };
    /** The folder a script is in at a spot: right under a folder's row, between two of its scripts, or at the end of its own. */
    const folderAt = (spot, item, skip) => {
        const before = near(spot, 'previousElementSibling', skip);
        if (isHeader(before)) {
            // (Under a folded folder's row its scripts are out of sight: set down there, a script
            // stays out of the folder, where it can be seen)
            return before.classList.contains(FOLDED_CLASS) ? null : before.dataset.folderId;
        }
        const folder = folderIdOf(before);
        return folder && (folder === folderIdOf(near(spot, 'nextElementSibling', skip)) || folder === folderIdOf(item)) ? folder : null;
    };
    /** The folder row the dragged script is held over. */
    const headerUnder = (helper) => {
        const box = helper.getBoundingClientRect();
        const middle = box.top + box.height / 2;
        return [...container.querySelectorAll(`:scope > .${FOLDER_CLASS}_header`)].find((header) => {
            const row = header.getBoundingClientRect();
            // (Around its middle only: a script set down right above or under the row is not dropped on it)
            const edge = row.height * 0.25;
            return row.height > 0 && middle >= row.top + edge && middle <= row.bottom - edge;
        }) ?? null;
    };
    const active = () => isOn(AREA_SETTING[area]) && getFolders(area).length > 0;
    let over = null;
    const setOver = (header) => {
        if (header !== over) {
            over?.classList.remove('stqa_folder_drop');
            over = header;
            over?.classList.add('stqa_folder_drop');
        }
    };
    $(container).on('sortstart', () => (sorting = true));
    $(container).on('sort', (_event, ui) => {
        const item = ui?.item?.[0];
        const helper = ui?.helper?.[0];
        if (!item || !helper || isHeader(item) || !active()) {
            return;
        }
        setOver(headerUnder(helper));
        const target = over ? over.dataset.folderId : folderAt(ui.placeholder[0], item, [item, ui.placeholder[0]]);
        const tip = target === folderIdOf(item) ? '' : target ? '폴더에 넣기' : '폴더에서 빼기';
        if ((helper.dataset.stqaTip ?? '') !== tip) {
            tip ? (helper.dataset.stqaTip = tip) : delete helper.dataset.stqaTip;
        }
    });
    $(container).on('sortstop', (_event, ui) => {
        const item = ui?.item?.[0];
        sorting = false;
        // (A row taken off the page meanwhile is no place to drop on)
        const dropped = over?.isConnected ? over : null;
        setOver(null);
        if (!item) {
            return;
        }
        delete item.dataset.stqaTip;
        if (isHeader(item) || !active()) {
            return;
        }
        let target;
        if (dropped) {
            // On a folder's row: to the folder's end (right under the row when it has none shown)
            target = dropped.dataset.folderId;
            const members = [...container.querySelectorAll(`:scope > [${MEMBER_ATTR}="${CSS.escape(target)}"]`)].filter(member => member !== item);
            (members.at(-1) ?? dropped).after(item);
        } else {
            target = folderAt(item, item, [item]);
            // Right under a folded folder's row: past its scripts (unseen there), not between the
            // row and them
            const above = item.previousElementSibling;
            if (isHeader(above) && above.classList.contains(FOLDED_CLASS)) {
                [...container.querySelectorAll(`:scope > [${MEMBER_ATTR}="${CSS.escape(above.dataset.folderId)}"]`)].filter(member => member !== item).at(-1)?.after(item);
            }
        }
        if (target !== folderIdOf(item)) {
            const { key } = config.describe(item);
            const list = getFolders(area);
            for (const folder of list) {
                folder.keys = folder.keys.filter(other => other !== key);
            }
            const into = target && list.find(folder => folder.id === target);
            into?.keys.push(key);
            into ? item.setAttribute(MEMBER_ATTR, into.id) : item.removeAttribute(MEMBER_ATTR);
            SillyTavern.getContext().saveSettingsDebounced();
            // Said, so a drop that did it by accident is noticed
            const label = config.describe(item).label;
            toastr.info(into ? `'${label}'을(를) ${into.name} 폴더에 넣었습니다.` : `'${label}'을(를) 폴더에서 뺐습니다.`, '편의성 모음', { timeOut: 2500, escapeHtml: true });
        }
        // Every folder's scripts next to each other, now: ST saves the order right after this (once,
        // with the list as it should be; put together later, it would be saved and drawn a second time)
        gatherMembers(area, container);
    });
}

/**
 * Saves the order the scripts are in on the page, the way the regex panel does after its own
 * drag (its sortable's stop handler reads the page order, saves it and redraws the list).
 */
async function saveListOrder(container) {
    let stop = null;
    try {
        stop = $(container).sortable('option', 'stop');
    } catch {
        // Not a sortable list (yet)
    }
    if (typeof stop === 'function') {
        // ST loads the chat again after saving. With no chat open that takes the start screen away:
        // closed again, which draws it anew
        const wasStart = atStartScreen();
        await stop.call(container);
        wasStart && $('#option_close_chat').trigger('click');
    }
}

/** Moves each folder's scripts together, right after its first one. Returns whether anything moved. */
function gatherMembers(area, container) {
    const config = FOLDER_AREAS[area];
    let moved = false;
    for (const folder of getFolders(area)) {
        const items = config.items(container);
        const isMember = item => folder.keys.includes(config.describe(item).key);
        const members = items.filter(isMember);
        const start = items.indexOf(members[0]);
        if (members.every((item, index) => items[start + index] === item)) {
            continue;
        }
        // The longest run of them stays where it is; the ones apart from it (dragged out of the
        // folder, or cut off by a script dropped into it) come back to its ends, in their order
        let best = [];
        let run = [];
        for (const item of items) {
            if (isMember(item)) {
                run.push(item);
                best = run.length > best.length ? run : best;
            } else {
                run = [];
            }
        }
        const from = items.indexOf(best[0]);
        const apart = members.filter(item => !best.includes(item));
        apart.filter(item => items.indexOf(item) < from).forEach(item => best[0].before(item));
        let last = best.at(-1);
        for (const item of apart.filter(item => items.indexOf(item) > from)) {
            last.after(item);
            last = item;
        }
        moved = true;
    }
    return moved;
}

/** Puts the scripts of each regex folder next to each other (their run order changes to match) and saves. */
export async function gatherFolderItems(area) {
    const config = FOLDER_AREAS[area];
    if (config.listOnly) {
        return;
    }
    for (const selector of config.containers) {
        const container = document.querySelector(selector);
        if (container && gatherMembers(area, container)) {
            await saveListOrder(container);
        }
    }
    applyFolders(area);
}

// A folder being dragged: the list is left alone until it is dropped
let draggingBlock = false;
// A script being dragged (ST's own dragging): the folder rows stay as they are until it is dropped
// (drawn anew under the drag, the row it is held over would be another one)
let sorting = false;

/** The nearest box that scrolls, for scrolling while a folder is dragged near its edge. */
function scrollerOf(element) {
    for (let node = element.parentElement; node; node = node.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) {
            return node;
        }
    }
    return document.scrollingElement;
}

/** Dragging a folder row (≡) moves the folder and its scripts together, then saves the new order. */
function enableBlockDrag(area, container) {
    if (container.dataset.stqaBlockDrag) {
        return;
    }
    container.dataset.stqaBlockDrag = '1';
    container.addEventListener('pointerdown', (event) => {
        const handle = event.target.closest('.stqa_folder_drag');
        // (Not while the last drag is being saved: the list is drawn anew at its end, and rows
        // picked up before that would be put back in beside the new ones)
        if (!handle || event.button !== 0 || draggingBlock) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        const header = handle.closest(`.${FOLDER_CLASS}_header`);
        const block = [header, ...container.querySelectorAll(`:scope > [${MEMBER_ATTR}="${CSS.escape(header.dataset.folderId)}"]`)];
        const scroller = scrollerOf(container);
        const startOrder = [...container.children];
        draggingBlock = true;
        header.classList.add('stqa_dragging');

        const onMove = (move) => {
            // (The list was drawn anew under the drag: these rows are no longer its rows)
            if (block.some(element => !element.isConnected)) {
                return;
            }
            const box = scroller.getBoundingClientRect();
            if (move.clientY < box.top + 40) {
                scroller.scrollTop -= 10;
            } else if (move.clientY > box.bottom - 40) {
                scroller.scrollTop += 10;
            }
            // Drop spots: before another folder or a script in no folder, never inside a folder
            const spots = [...container.children].filter(row => !block.includes(row) && !row.hasAttribute(MEMBER_ATTR));
            const next = spots.find(row => move.clientY < row.getBoundingClientRect().top + row.offsetHeight / 2);
            // (There already, as on most moves of the pointer: the rows are not put in again)
            if (block.every((element, index) => element.nextElementSibling === (block[index + 1] ?? next ?? null))) {
                return;
            }
            for (const element of block) {
                next ? container.insertBefore(element, next) : container.append(element);
            }
        };
        const onEnd = async event => {
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', onEnd);
            document.removeEventListener('pointercancel', onEnd);
            header.classList.remove('stqa_dragging');
            const changed = block.every(element => element.isConnected) && [...container.children].some((row, index) => row !== startOrder[index]);
            try {
                if (changed) {
                    const { Popup, POPUP_TYPE, POPUP_RESULT } = SillyTavern.getContext();
                    const { items, describe } = FOLDER_AREAS[area];
                    const after = items(container);
                    const before = startOrder.filter(row => after.includes(row));
                    const changedRows = after.filter((row, i) => before[i] !== row);
                    if (!changedRows.length) return;
                    const review = document.createElement('div');
                    review.className = 'stqa_review';
                    review.innerHTML = '<h3>정규식 실행 순서를 바꿀까요?</h3><small>기존 순서 → 새 순서</small><div></div>';
                    review.lastChild.textContent = changedRows.map(row => `${before.indexOf(row) + 1} → ${after.indexOf(row) + 1}   ${describe(row).label}`).join('\n');
                    const accept = event.type !== 'pointercancel' && await new Popup(review, POPUP_TYPE.CONFIRM, '', { okButton: '순서 변경', cancelButton: '취소' }).show() === POPUP_RESULT.AFFIRMATIVE;
                    if (!container.isConnected || startOrder.some(row => row.parentElement !== container) || startOrder.length !== container.children.length) return;
                    if (accept) await saveListOrder(container);
                    else container.append(...startOrder);
                }
            } catch (error) {
                console.error(`[${MODULE}] Saving the regex order failed`, error);
            } finally {
                draggingBlock = false;
                applyFolders(area);
            }
        };
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onEnd);
        document.addEventListener('pointercancel', onEnd);
    });
}

export function applyFolders(area) {
    const config = FOLDER_AREAS[area];
    try {
        for (const selector of config.containers) {
            const container = document.querySelector(selector);
            if (!container) {
                continue;
            }
            if (!config.listOnly) {
                applyMarkingFolders(area, container);
            }
        }
    } catch (error) {
        console.error(`[${MODULE}] Folders failed (${area})`, error);
    }
}

/**
 * A regex script moved with ST's own ☰ while no chat is open: ST saves the order and loads the chat
 * again, which takes the start screen away (what is left looks like a chat with the assistant).
 * Once ST has done that, the start screen is brought back (closing "the chat" draws it anew).
 */
function keepStartScreen(container) {
    if (container.dataset.stqaKeepStart || typeof $ !== 'function') {
        return;
    }
    container.dataset.stqaKeepStart = '1';
    let wasStart = false;
    $(container).on('sortstart', () => (wasStart = atStartScreen()));
    $(container).on('sortstop', () => {
        if (!wasStart || getSettings().enabled === false) {
            return;
        }
        wasStart = false;
        const { eventSource, eventTypes } = SillyTavern.getContext();
        let done = false;
        const back = () => {
            if (done) {
                return;
            }
            done = true;
            clearTimeout(timer);
            eventSource.removeListener(eventTypes.CHAT_CHANGED, back);
            // (After ST's own handling of that chat change)
            setTimeout(() => {
                const now = SillyTavern.getContext();
                if (now.characterId === undefined && !now.groupId && !document.querySelector('#chat .welcomePanel')) {
                    $('#option_close_chat').trigger('click');
                }
            }, 0);
        };
        const timer = setTimeout(back, 8000);
        eventSource.on(eventTypes.CHAT_CHANGED, back);
    });
}

/** Lists are drawn again often (prompts on every change): folders are put back each time. */
function watch(area) {
    const config = FOLDER_AREAS[area];
    let timer = null;
    const observer = new MutationObserver((records) => {
        // (A drag that never said it ended, its list drawn anew under it: over all the same)
        if (sorting && !document.querySelector('.ui-sortable-helper')) {
            sorting = false;
        }
        if (draggingBlock || sorting || getFolders(area).length === 0 || onlyOwnChanges(records)) {
            return;
        }
        // At once: the page is not painted without the folders in between (rows of a folded folder
        // flashing open, the folder rows gone for a moment). And once more when the drawing has settled
        applyFolders(area);
        clearTimeout(timer);
        // (Drawn only: the order is never saved after the fact, only in the drop itself, see
        // enableMemberDrag. Another extension may keep its own scripts where it wants them: putting
        // a folder's scripts back together and saving each time the list is drawn had the two
        // saving over each other without end)
        timer = setTimeout(() => applyFolders(area), 50);
    });
    const attach = () => {
        for (const selector of config.containers) {
            const root = document.querySelector(selector);
            // (Folders or not: ST's own moving of a script on the start screen)
            root && area === 'regex' && keepStartScreen(root);
            if (root && !root.hasAttribute(`data-stqa-watch-${area}`)) {
                root.setAttribute(`data-stqa-watch-${area}`, '');
                observer.observe(root, { childList: true });
            }
        }
    };
    attach();
    return attach;
}

export function initFolders() {
    // Extensions menu folders of earlier versions
    delete getSettings().folders.wand;
    delete getSettings().wandFolders;
    const attachers = Object.keys(FOLDER_AREAS).filter(area => !FOLDER_AREAS[area].listOnly).map(area => watch(area));
    const refresh = () => {
        attachers.forEach(attach => attach());
        Object.keys(FOLDER_AREAS).forEach(area => getFolders(area).length && applyFolders(area));
    };
    refresh();
    // The prompt list and regex lists may be built (or replaced) later
    const { eventSource, eventTypes } = SillyTavern.getContext();
    eventSource.on(eventTypes.APP_READY, refresh);
    eventSource.on(eventTypes.SETTINGS_UPDATED, refresh);
    eventSource.on(eventTypes.CHAT_CHANGED, refresh);
}
