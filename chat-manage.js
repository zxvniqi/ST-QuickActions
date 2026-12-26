// Chats moved to another character, and several chats deleted or exported together: in ST's chat list
// window (Chat History) and in this extension's own chat list.
import { MODULE, isOn } from './settings.js';
import { isGenerating } from './util.js';
import { deleteChat, exportChat, isOpenChat, moveChat } from './chat-api.js';
import { exportAllChats } from './chat-export.js';
// Whole module, not names: one ST renames leaves the rest of this extension loading
import * as script from '../../../../script.js';

const TITLE = '편의성 모음';
const LIST_ID = 'select_chat_div';
const SEARCH_ID = 'select_chat_search';
const ROW = '.select_chat_block_wrapper';

/** Something said while it is worked at, until `task` is done. */
async function whileSaying(words, task) {
    const toast = toastr.info(words, TITLE, { timeOut: 0, extendedTimeOut: 0 });
    try {
        return await task();
    } finally {
        toastr.clear(toast);
    }
}

/** The open chat can't go while a reply is being written into it. */
function busyWith(character, names) {
    const busy = isGenerating() && names.some(name => isOpenChat(character, name));
    busy && toastr.warning('답변을 만드는 중에는 열려 있는 채팅을 옮기거나 지울 수 없습니다.', TITLE);
    return busy;
}

/* ---------- moving a chat ---------- */

function face(character) {
    const image = document.createElement('img');
    image.loading = 'lazy';
    image.alt = '';
    image.src = SillyTavern.getContext().getThumbnailUrl('avatar', character.avatar);
    return image;
}

function askSure(names, target) {
    const { Popup, POPUP_TYPE } = SillyTavern.getContext();
    const content = document.createElement('div');
    content.className = 'stqa_move_sure';
    content.innerHTML = '<h3>채팅 이동</h3><div class="stqa_move_chat"></div><i class="fa-solid fa-arrow-down"></i><div class="stqa_move_to"><b></b></div>';
    // (Several: how many, and their names under it)
    content.querySelector('.stqa_move_chat').textContent = names.length > 1 ? `채팅 ${names.length}개` : names[0];
    names.length > 1 && content.querySelector('.stqa_move_chat').after(nameList(names));
    content.querySelector('.stqa_move_to').prepend(face(target));
    content.querySelector('b').textContent = target.name;
    return new Popup(content, POPUP_TYPE.CONFIRM, '', { okButton: '이동', cancelButton: '취소' }).show();
}

/** The names of the chats something is about to be done to. */
function nameList(names) {
    const box = document.createElement('div');
    box.className = 'stqa_bulk_names';
    box.append(...names.map((name) => {
        const line = document.createElement('div');
        line.textContent = name;
        return line;
    }));
    return box;
}

/** The character chats go to: picked from all of them, then confirmed (no: back to the list). */
async function askTarget(character, names) {
    const { Popup, POPUP_TYPE, POPUP_RESULT, characters } = SillyTavern.getContext();
    const others = characters.filter(other => other?.avatar && other.avatar !== character.avatar)
        .sort((a, b) => Number(b.date_last_chat || 0) - Number(a.date_last_chat || 0));
    if (!others.length) {
        toastr.info('채팅을 옮길 수 있는 다른 캐릭터가 없습니다.', TITLE);
        return null;
    }
    const content = document.createElement('div');
    content.className = 'stqa_move';
    // (The popup's first focus: not the search, which would bring the phone's keyboard up)
    content.tabIndex = -1;
    content.setAttribute('autofocus', '');
    content.innerHTML = '<h3>어느 캐릭터로 옮길까요?</h3><input class="text_pole" type="search" placeholder="캐릭터 검색..."><div class="stqa_move_list"></div>';
    const counts = new Map();
    others.forEach(other => counts.set(other.name, (counts.get(other.name) ?? 0) + 1));
    const rows = others.map((other) => {
        const row = document.createElement('div');
        row.className = 'stqa_move_row interactable';
        row.tabIndex = 0;
        row.setAttribute('role', 'button');
        const label = document.createElement('span');
        label.textContent = other.name;
        if (counts.get(other.name) > 1) {
            // (Several of the name: told apart by their file too)
            const file = document.createElement('small');
            file.textContent = other.avatar.replace(/\.png$/, '');
            label.append(file);
        }
        row.append(face(other), label);
        return row;
    });
    const list = content.querySelector('.stqa_move_list');
    list.append(...rows);
    content.querySelector('input').addEventListener('input', (event) => {
        const query = event.target.value.trim().toLowerCase();
        rows.forEach((row, index) => row.classList.toggle('stqa_move_off', !others[index].name.toLowerCase().includes(query)));
    });
    const popup = new Popup(content, POPUP_TYPE.TEXT, '', { okButton: false, cancelButton: '취소', allowVerticalScrolling: true });
    let target = null;
    let asking = false;
    list.addEventListener('click', async (event) => {
        const picked = others[rows.indexOf(event.target.closest('.stqa_move_row'))];
        if (!picked || asking) {
            return;
        }
        asking = true;
        try {
            if (await askSure(names, picked) === POPUP_RESULT.AFFIRMATIVE) {
                target = picked;
                popup.complete(POPUP_RESULT.AFFIRMATIVE);
            }
        } finally {
            asking = false;
        }
    });
    await popup.show();
    return target;
}

/** The open chat, or the one the character opens with, last: another takes its place, which may be one of the others. */
const openLast = (character, names) => {
    const last = name => Number(isOpenChat(character, name) || character.chat === name);
    return [...names].sort((a, b) => last(a) - last(b));
};

/** A reply begun while the others were being done: its chat stays (not done). */
function stopIfWriting(character, name) {
    if (isGenerating() && isOpenChat(character, name)) {
        throw new Error('A reply is being written');
    }
}

/** Chats moved to a character picked by the user. The names of those gone from here. */
export async function askMoveChats(character, names) {
    if (busyWith(character, names)) {
        return [];
    }
    const target = await askTarget(character, names);
    if (!target || busyWith(character, names)) {
        return [];
    }
    const gone = [];
    const copied = [];
    let newName = '';
    await whileSaying(names.length > 1 ? `채팅 ${names.length}개를 옮기는 중…` : '채팅을 옮기는 중…', async () => {
        for (const name of openLast(character, names)) {
            try {
                stopIfWriting(character, name);
                const moved = await moveChat(character, name, target);
                newName = moved.name;
                (moved.gone ? gone : copied).push(name);
            } catch (error) {
                console.error(`[${MODULE}] Moving ${name} failed`, error);
            }
        }
    });
    const failed = names.length - gone.length - copied.length;
    if (gone.length === names.length) {
        toastr.success(`${target.name}: ${names.length > 1 ? `${gone.length}개` : newName}`, '채팅을 옮겼습니다');
    } else if (names.length === 1) {
        copied.length
            ? toastr.warning(`‘${target.name}’에 복사했지만 원본을 삭제하지 못했습니다. 두 캐릭터 모두에 채팅이 남아 있습니다.`, TITLE)
            : toastr.error('채팅을 옮기지 못했습니다. 원래 채팅은 그대로 있습니다.', TITLE);
    } else {
        toastr.warning([`${gone.length}개를 옮겼습니다.`, copied.length && `${copied.length}개는 복사했지만 원래 채팅을 지우지 못했습니다.`, failed && `${failed}개는 옮기지 못해 그대로 있습니다.`].filter(Boolean).join(' '), TITLE);
    }
    return gone;
}

/* ---------- several chats at once ---------- */

async function askDeleteMany(character, names) {
    const { Popup, POPUP_TYPE, POPUP_RESULT } = SillyTavern.getContext();
    const content = document.createElement('div');
    content.innerHTML = '<h3></h3><div>되돌릴 수 없습니다.</div>';
    content.querySelector('h3').textContent = `채팅 ${names.length}개 삭제`;
    content.querySelector('h3').after(nameList(names));
    return await new Popup(content, POPUP_TYPE.CONFIRM, '', { okButton: '삭제', cancelButton: '취소' }).show() === POPUP_RESULT.AFFIRMATIVE;
}

/** The chats deleted (those that could be). */
async function deleteMany(character, names) {
    const gone = [];
    await whileSaying(`채팅 ${names.length}개를 지우는 중…`, async () => {
        for (const name of openLast(character, names)) {
            try {
                stopIfWriting(character, name);
                await deleteChat(character, name);
                gone.push(name);
            } catch (error) {
                console.error(`[${MODULE}] Deleting ${name} failed`, error);
            }
        }
    });
    gone.length === names.length
        ? toastr.success(`채팅 ${gone.length}개를 지웠습니다.`, TITLE)
        : toastr.warning(`${gone.length}개를 지웠고, ${names.length - gone.length}개는 지우지 못했습니다.`, TITLE);
    return gone;
}

/**
 * Picking several rows of a chat list. `rows()`: the rows there now; `nameOf(row)`: its chat;
 * `owner()`: whose chats they are; `onGone(names, openGone)`: chats were deleted or moved.
 * Gives the button that starts it, the bar shown meanwhile, and `sync` for after the list is redrawn.
 */
export function createBulk({ list, rows, nameOf, owner, onGone }) {
    const picked = new Set();
    let character = null;
    let working = false;

    const button = document.createElement('div');
    button.className = 'stqa_bulk_button menu_button menu_button_icon';
    button.title = '일괄 편집';
    // (Built like the zip button beside it)
    button.innerHTML = '<i class="fa-solid fa-list-check"></i>&#8203;';

    const bar = document.createElement('div');
    bar.className = 'stqa_vis_many stqa_bulk_bar';
    bar.hidden = true;
    bar.innerHTML = `
        <div class="stqa_vis_whole" data-many="all" title="목록 전체 선택"><div class="stqa_vis_dot"></div>전체</div>
        <b></b>
        <div class="stqa_vis_deed" data-many="move" title="다른 캐릭터로 이동"><i class="fa-solid fa-share"></i></div>
        <div class="stqa_vis_deed" data-many="export" title="내보내기"><i class="fa-solid fa-file-export"></i></div>
        <div class="stqa_vis_deed" data-many="delete" title="삭제"><i class="fa-solid fa-trash-can"></i></div>
        <div class="stqa_bulk_close" data-many="close" title="닫기"><i class="fa-solid fa-xmark"></i></div>`;

    const outside = document.createElement('button');
    outside.className = 'stqa_outside menu_button';
    outside.type = 'button';
    outside.hidden = true;
    outside.onclick = () => {
        if (working) return;
        const visible = new Set(rows().map(nameOf));
        for (const name of picked) if (!visible.has(name)) picked.delete(name);
        sync();
    };
    bar.append(outside);
    const sync = () => {
        // (Another character's list by now: what was picked was not of it)
        if (character && owner()?.avatar !== character.avatar) {
            character = null;
            picked.clear();
        }
        const on = Boolean(character);
        bar.hidden = !on;
        list.classList.toggle('stqa_bulk_on', on);
        button.classList.toggle('stqa_active', on);
        const all = rows();
        for (const row of all) {
            if (on && !row.querySelector(':scope > .stqa_bulk_tick')) {
                row.insertAdjacentHTML('beforeend', '<div class="stqa_bulk_tick"><div class="stqa_vis_dot"></div></div>');
            }
            row.classList.toggle('stqa_vis_ticked', on && picked.has(nameOf(row)));
        }
        bar.querySelector('b').textContent = `${picked.size}개`;
        const visible = new Set(on ? all.map(nameOf) : []);
        const other = [...picked].filter(name => !visible.has(name)).length;
        outside.hidden = !other;
        outside.textContent = `현재 목록 밖의 ${other}개 선택 해제`;
        bar.querySelector('[data-many="all"]').title = list.parentElement?.querySelector('input[type="search"]')?.value ? '검색 결과 모두 선택' : '목록 전체 선택';
        bar.classList.toggle('stqa_vis_none', !picked.size);
        bar.querySelector('.stqa_vis_whole').classList.toggle('stqa_vis_ticked', all.length > 0 && all.every(row => picked.has(nameOf(row))));
    };
    const stop = () => {
        character = null;
        picked.clear();
        sync();
    };

    button.addEventListener('click', () => {
        if (character) {
            stop();
            return;
        }
        character = owner();
        sync();
    });

    // Before anything else hears of the tap (which would open the chat)
    list.addEventListener('click', (event) => {
        const row = character && rows().find(other => other.contains(event.target));
        if (!row) {
            return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        const name = nameOf(row);
        picked.has(name) ? picked.delete(name) : picked.add(name);
        sync();
    }, true);

    const act = async (deed) => {
        const names = [...picked];
        const whose = character;
        if (deed === 'export') {
            await (names.length === 1 ? exportChat(whose, names[0], 'jsonl') : exportAllChats(whose, names));
            return;
        }
        const openGone = names.find(name => isOpenChat(whose, name));
        let gone = [];
        if (deed === 'move') {
            gone = await askMoveChats(whose, names);
        } else if (!busyWith(whose, names) && await askDeleteMany(whose, names) && !busyWith(whose, names)) {
            gone = await deleteMany(whose, names);
        }
        // (Called off, or none could be: still picked)
        if (!gone.length) {
            return;
        }
        stop();
        await onGone(gone, gone.includes(openGone));
    };
    bar.addEventListener('click', async (event) => {
        const deed = event.target.closest('[data-many]')?.dataset.many;
        if (!deed || !character || working) {
            return;
        }
        if (deed === 'close') {
            stop();
            return;
        }
        if (deed === 'all') {
            const names = rows().map(nameOf);
            const every = names.every(name => picked.has(name));
            names.forEach(name => (every ? picked.delete(name) : picked.add(name)));
            sync();
            return;
        }
        if (!picked.size) {
            return;
        }
        working = true;
        try {
            await act(deed);
        } catch (error) {
            console.error(`[${MODULE}] Bulk chat action failed`, error);
            toastr.error('처리하지 못했습니다.', TITLE);
        } finally {
            working = false;
        }
    });
    return { button, bar, sync, stop };
}

/* ---------- ST's chat list window ---------- */

const openCharacter = () => {
    const context = SillyTavern.getContext();
    return context.groupId ? null : context.characters[context.characterId] ?? null;
};
const stName = row => String(row.querySelector('.select_chat_block')?.getAttribute('file_name') ?? '').replace(/\.jsonl$/, '');
let bulk = null;

/** Chats gone from the open character: their rows go (the open one gone: the list is made anew). */
async function onStGone(names, openGone) {
    if (openGone && typeof script.displayPastChats === 'function') {
        await script.displayPastChats();
        return;
    }
    document.querySelectorAll(`#${LIST_ID} ${ROW}`).forEach(row => names.includes(stName(row)) && row.remove());
}

function dressList() {
    const usable = isOn('chatManage') && Boolean(openCharacter());
    if (usable) {
        for (const bin of document.querySelectorAll(`#${LIST_ID} .PastChat_cross`)) {
            if (!bin.previousElementSibling?.classList.contains('stqa_chat_move')) {
                const button = document.createElement('div');
                // Built like ST's own beside it
                button.className = 'stqa_chat_move opacity50p hoverglow fa-solid fa-share';
                button.title = '다른 캐릭터로 이동';
                bin.before(button);
            }
        }
    }
    bulk && (bulk.button.style.display = usable ? '' : 'none');
    bulk?.sync();
}

let moving = false;

async function onMoveClick(event) {
    const button = event.target.closest('.stqa_chat_move');
    if (!button) {
        return;
    }
    // Not a tap on the chat itself (that opens it)
    event.stopPropagation();
    const character = openCharacter();
    const name = stName(button.closest(ROW));
    if (!character || !name || moving) {
        return;
    }
    moving = true;
    try {
        const wasOpen = isOpenChat(character, name);
        const gone = await askMoveChats(character, [name]);
        gone.length && await onStGone(gone, wasOpen);
    } catch (error) {
        console.error(`[${MODULE}] Moving a chat failed`, error);
        toastr.error('처리하지 못했습니다.', TITLE);
    } finally {
        moving = false;
    }
}

export function applyChatManage() {
    const on = isOn('chatManage');
    document.body.classList.toggle('stqa_chat_manage_on', on);
    on || bulk?.stop();
    dressList();
}

export function initChatManage() {
    const list = document.getElementById(LIST_ID);
    const search = document.getElementById(SEARCH_ID);
    if (list && search) {
        bulk = createBulk({ list, rows: () => [...list.querySelectorAll(`:scope > ${ROW}`)], nameOf: stName, owner: openCharacter, onGone: onStGone });
        list.before(bulk.bar);
        // Beside the zip button
        document.getElementById('chat_import_button')?.after(bulk.button);
        list.addEventListener('click', onMoveClick, true);
        // The window opened or closed: nothing left picked from before
        document.addEventListener('click', event => event.target.closest?.('#option_select_chat, #select_chat_cross') && bulk.stop(), true);
        new MutationObserver(dressList).observe(list, { childList: true });
    }
    applyChatManage();
}
