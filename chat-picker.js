// Selecting a character shows its chat list (with rename / export / delete / import)
// instead of opening the latest chat.
import { MODULE, isOn } from './settings.js';
import { isGenerating, escapeHtml } from './util.js';
import { listChats, setActiveChat, renameChat, deleteChat, exportChat, importChats } from './chat-api.js';
import { askNewChatName } from './chat-new-name.js';
import { openBackups } from './backup-view.js';
import { deleteCharacters } from './character-editor.js';
import { exportAllChats, importChatFiles } from './chat-export.js';
import { sortChats, createSortButton } from './chat-sort.js';
import { askMoveChats, createBulk } from './chat-manage.js';

const CHARACTER_LIST_ID = 'rm_print_characters_block';
// Classes ST puts on the character list while in bulk-edit / multi-select mode
const BULK_MODE_CLASSES = ['bulk_select', 'group_overlay_mode_select'];
const SEARCH_DEBOUNCE_MS = 300;
const TITLE = '편의성 모음';

const ITEM_ACTIONS = [
    ['rename', 'fa-pen', '이름 바꾸기'],
    ['export-jsonl', 'fa-file-export', '내보내기 (.jsonl)'],
    ['export-txt', 'fa-file-lines', '내보내기 (.txt)'],
    ['move', 'fa-share', '다른 캐릭터로 이동'],
    ['delete', 'fa-trash-can', '삭제'],
];

let isPickerOpen = false;

async function openCharacterAtChat(characterId, chatName) {
    const context = SillyTavern.getContext();
    const character = context.characters[characterId];
    // ST doesn't switch while a reply is written, but the chat to open would already be noted
    if (isGenerating()) {
        toastr.info('답변 생성 중에는 채팅을 바꿀 수 없습니다.', TITLE);
        return;
    }
    // The character already open: selecting it again would not switch chats, so the chat is
    // opened directly (ST's own way, which saves the current one first)
    if (!context.groupId && String(context.characterId) === String(characterId)) {
        if (chatName && chatName !== context.getCurrentChatId()) {
            await context.openCharacterChat(chatName);
        }
        return;
    }
    if (chatName && character.chat !== chatName) {
        await setActiveChat(character, chatName);
    }
    await context.selectCharacterById(characterId);
}

function renderChatList(listElement, chats, activeChat, highlight = []) {
    const fragment = document.createDocumentFragment();
    const actionsHtml = ITEM_ACTIONS
        .map(([action, icon, label]) => `<div class="stqa_chat_action fa-solid ${icon}" data-action="${action}" title="${label}"></div>`)
        .join('');

    for (const chat of chats) {
        const item = document.createElement('div');
        item.className = 'stqa_chat_item';
        item.dataset.chat = chat.name;
        item.classList.toggle('stqa_active', chat.name === activeChat);
        item.classList.toggle('stqa_flash', highlight.includes(chat.name));

        const header = document.createElement('div');
        header.className = 'stqa_chat_header';
        const title = document.createElement('span');
        title.className = 'stqa_chat_name';
        title.title = chat.name;
        const letters = Array.from(chat.name);
        title.textContent = /^Branch - /.test(chat.name) && letters.length > 36
            ? `${letters.slice(0, 15).join('')}…${letters.slice(-18).join('')}` : chat.name;
        const meta = document.createElement('span');
        meta.className = 'stqa_chat_meta';
        // (The joiner keeps the bubble on the number's line)
        meta.textContent = [chat.moment.isValid() ? chat.moment.format('lll') : '', chat.size, `${chat.count}\u2060💬`].filter(Boolean).join(' · ');
        header.append(title, meta);

        const preview = document.createElement('div');
        preview.className = 'stqa_chat_preview';
        preview.textContent = chat.preview;

        const actions = document.createElement('div');
        actions.className = 'stqa_chat_actions';
        actions.innerHTML = actionsHtml;

        item.append(header, preview, actions);
        fragment.append(item);
    }

    if (chats.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'stqa_chat_empty';
        empty.textContent = listElement.parentElement?.querySelector('.stqa_picker_search')?.value.trim() ? '검색 결과가 없습니다.' : '채팅이 없습니다.';
        fragment.append(empty);
    }

    listElement.replaceChildren(fragment);
}

async function askRename(character, name) {
    const { callGenericPopup, POPUP_TYPE } = SillyTavern.getContext();
    const input = await callGenericPopup('바꿀 채팅 이름', POPUP_TYPE.INPUT, name, { okButton: '바꾸기', cancelButton: '취소' });
    let newName = typeof input === 'string' ? input.trim() : '';
    if (!newName || newName === name) {
        return null;
    }
    const existing = await listChats(character.avatar);
    if (!existing) return null;
    const taken = new Set(existing.map(chat => chat.name.toLowerCase()));
    if (taken.has(newName.toLowerCase())) {
        let n = 2;
        while (taken.has(`${newName} (${n})`.toLowerCase())) n++;
        newName = `${newName} (${n})`;
        if (!await SillyTavern.getContext().Popup.show.confirm('이미 쓰는 이름입니다', `‘${escapeHtml(newName)}’ 이름으로 저장할까요?`)) return null;
    }
    return renameChat(character, name, newName);
}

async function askDelete(character, name) {
    const { Popup, POPUP_RESULT } = SillyTavern.getContext();
    // The popup renders HTML, and chat names are user-defined
    const answer = await Popup.show.confirm('채팅 삭제', `"${escapeHtml(name)}" 채팅을 지웁니다. 되돌릴 수 없습니다.`, { okButton: '삭제', cancelButton: '취소' });
    if (answer !== POPUP_RESULT.AFFIRMATIVE) {
        return false;
    }
    await deleteChat(character, name);
    return true;
}

/**
 * The character itself deleted, the way ST's own delete button does it (the chat open now is
 * closed first, as ST does). Its chats go too unless unticked. True: it was deleted.
 */
async function askDeleteCharacter(character, chatCount) {
    // ST names each deleted chat while the open chat may be another character's: the trash goes
    // by the character (CHARACTER_DELETED), not by those names
    return deleteCharacters([character], `채팅 ${chatCount}개도 삭제`);
}

/**
 * @returns {Promise<{chat?: string, newChat?: boolean}|null>} The user's choice, or null if cancelled.
 */
async function showChatPicker(character, initialChats) {
    const { Popup, POPUP_TYPE, POPUP_RESULT, getThumbnailUrl } = SillyTavern.getContext();

    const root = document.createElement('div');
    root.className = 'stqa_picker';
    // Take the popup's initial focus here, so the search box (and the phone keyboard) only
    // activates when the user taps it
    root.tabIndex = -1;
    root.setAttribute('autofocus', '');
    root.innerHTML = `
        <div class="stqa_picker_head">
            <img class="stqa_picker_avatar" alt="">
            <b class="stqa_picker_title"></b>
            <div class="menu_button menu_button_icon stqa_picker_export" title="전체 내보내기: 이 캐릭터의 채팅을 모두 zip 파일 하나로 내려받습니다"><i class="fa-solid fa-file-zipper"></i>&#8203;</div>
            <label class="menu_button menu_button_icon stqa_picker_import" title="불러오기: 전체 내보내기로 받은 zip 파일이나 채팅 파일(.jsonl)을 채팅 이름 그대로 불러옵니다">
                <i class="fa-solid fa-folder-open"></i>&#8203;
                <input type="file" accept=".zip,.jsonl" multiple hidden>
            </label>
            <label class="menu_button menu_button_icon stqa_picker_import_one" title="채팅 파일 하나 가져오기">
                <i class="fa-solid fa-file-import"></i>&#8203;
                <input type="file" accept=".jsonl,.json" hidden>
            </label>
            <div class="menu_button menu_button_icon stqa_picker_backups" title="백업 보기"><i class="fa-solid fa-box-open"></i>&#8203;</div>
            <div class="menu_button menu_button_icon stqa_picker_delete caution" title="캐릭터 삭제"><i class="fa-solid fa-skull"></i>&#8203;</div>
        </div>
        <div class="stqa_picker_searchbar"><input class="text_pole stqa_picker_search" type="search" placeholder="채팅 검색..."></div>
        <div class="stqa_chat_list"></div>`;
    root.querySelector('.stqa_picker_avatar').src = getThumbnailUrl('avatar', character.avatar);
    root.querySelector('.stqa_picker_title').textContent = character.name;

    const listElement = root.querySelector('.stqa_chat_list');
    const searchInput = root.querySelector('.stqa_picker_search');
    const nameOf = chat => chat.name;
    // The list as fetched (latest message first): a new sort only reorders it
    let fetched = initialChats;
    // How many chats the character has (what deleting it deletes), whatever the search shows
    let allCount = initialChats.length;

    // Stale search responses (and sorts) are dropped by sequence number
    let refreshSeq = 0;
    let sortSeq = 0;
    const searching = document.createElement('small');
    searching.className = 'stqa_hint';
    searching.setAttribute('role', 'status');
    searching.hidden = true;
    listElement.before(searching);
    const show = async (highlight = []) => {
        const seq = ++sortSeq;
        const sorted = await sortChats(fetched, character, nameOf);
        if (seq === sortSeq && searching.hidden) {
            renderChatList(listElement, sorted, character.chat, highlight);
            bulk.sync();
        }
    };
    const refresh = async (highlight = []) => {
        const seq = ++refreshSeq;
        const query = searchInput.value.trim();
        const chats = await listChats(character.avatar, query);
        if (seq !== refreshSeq) return;
        listElement.inert = false;
        bulk.bar.inert = false;
        bulk.button.inert = false;
        searching.hidden = Boolean(chats);
        if (!chats) {
            searching.textContent = '채팅 목록을 불러오지 못했습니다. 다시 검색하세요.';
            fetched = [];
            listElement.replaceChildren();
            bulk.sync();
            return;
        }
        fetched = chats;
        // (A search shows some of them: the count stays all of them)
        query || (allCount = chats.length);
        await show(highlight);
    };
    const bulk = createBulk({
        list: listElement,
        rows: () => [...listElement.querySelectorAll('.stqa_chat_item')],
        nameOf: row => row.dataset.chat,
        owner: () => character,
        onGone: () => refresh(),
    });
    listElement.before(bulk.bar);
    await show();
    searchInput.after(createSortButton(() => {
        show();
    }));
    root.querySelector('.stqa_picker_export').before(bulk.button);

    let choice = null;
    const popup = new Popup(root, POPUP_TYPE.TEXT, '', {
        okButton: false,
        cancelButton: '취소',
        allowVerticalScrolling: true,
        customButtons: [{ text: '새 채팅', icon: 'fa-plus', result: POPUP_RESULT.CUSTOM1 }],
    });

    // (One at a time: a second tap while one is at work would export twice)
    let acting = false;
    const runItemAction = async (action, name) => {
        if (acting) {
            return;
        }
        acting = true;
        try {
            if (action === 'rename') {
                const renamed = await askRename(character, name);
                renamed && await refresh([renamed]);
            } else if (action === 'move') {
                (await askMoveChats(character, [name])).length && await refresh();
            } else if (action === 'delete') {
                (await askDelete(character, name)) && await refresh();
            } else {
                await exportChat(character, name, action === 'export-txt' ? 'txt' : 'jsonl');
            }
        } catch (error) {
            console.error(`[${MODULE}] Chat action failed`, error);
            toastr.error('채팅 이름을 바꾸지 못했습니다.', TITLE);
        } finally {
            acting = false;
        }
    };

    listElement.addEventListener('click', (event) => {
        const item = event.target.closest('.stqa_chat_item');
        if (!item) {
            return;
        }
        const action = event.target.closest('[data-action]')?.dataset.action;
        if (action) {
            runItemAction(action, item.dataset.chat);
            return;
        }
        choice = { chat: item.dataset.chat };
        popup.complete(POPUP_RESULT.AFFIRMATIVE);
    });

    root.querySelector('.stqa_picker_export').addEventListener('click', () => exportAllChats(character).catch((error) => {
        console.error(`[${MODULE}] Exporting chats failed`, error);
        toastr.error('내보내지 못했습니다.', TITLE);
    }));
    root.querySelector('.stqa_picker_import input').addEventListener('change', async (event) => {
        const files = [...event.target.files];
        event.target.value = '';
        if (files.length === 0) {
            return;
        }
        try {
            const imported = await importChatFiles(files, character);
            imported.length && await refresh(imported);
        } catch (error) {
            console.error(`[${MODULE}] Importing chats failed`, error);
            toastr.error('불러오지 못했습니다.', TITLE);
        }
    });

    root.querySelector('.stqa_picker_import_one input').addEventListener('change', async (event) => {
        const files = [...event.target.files];
        event.target.value = '';
        if (!files.length) {
            return;
        }
        try {
            const imported = await importChats(character, files);
            imported.length ? toastr.success(`‘${imported.join(', ')}’ 채팅을 불러왔습니다.`, TITLE) : toastr.error('불러오지 못했습니다.', TITLE);
            imported.length && await refresh(imported);
        } catch (error) {
            console.error(`[${MODULE}] Importing a chat failed`, error);
            toastr.error('불러오지 못했습니다.', TITLE);
        }
    });
    root.querySelector('.stqa_picker_backups').addEventListener('click', async () => {
        try {
            const restored = await openBackups(character);
            restored?.length && await refresh(restored.map(name => String(name).replace(/\.jsonl$/, '')));
        } catch (error) {
            console.error(`[${MODULE}] Backups failed`, error);
            toastr.error('백업을 열지 못했습니다.', TITLE);
        }
    });

    root.querySelector('.stqa_picker_delete').addEventListener('click', async () => {
        try {
            (await askDeleteCharacter(character, allCount)) && popup.complete(POPUP_RESULT.CANCELLED);
        } catch (error) {
            console.error(`[${MODULE}] Deleting the character failed`, error);
            toastr.error('캐릭터를 삭제하지 못했습니다.', TITLE);
        }
    });

    let searchTimer = 0;
    searchInput.addEventListener('input', () => {
        ++refreshSeq;
        clearTimeout(searchTimer);
        ++sortSeq;
        searching.hidden = false;
        searching.textContent = '채팅 찾는 중…';
        listElement.inert = true;
        bulk.bar.inert = true;
        bulk.button.inert = true;
        searchTimer = setTimeout(refresh, SEARCH_DEBOUNCE_MS);
    });

    const result = await popup.show();
    clearTimeout(searchTimer);
    return result === POPUP_RESULT.CUSTOM1 ? { newChat: true } : choice;
}

export async function openChatPicker(characterId) {
    if (isPickerOpen) {
        return;
    }
    isPickerOpen = true;

    const context = SillyTavern.getContext();
    // Characters with many long chats take a while to list: say so instead of seeming stuck
    const loadingToast = setTimeout(() => toastr.info('채팅 목록을 불러오는 중…', TITLE, { timeOut: 2000 }), 400);
    try {
        const character = context.characters[characterId];
        const chats = await listChats(character.avatar);
        clearTimeout(loadingToast);

        // The list failed: say so, rather than opening a chat the user didn't pick
        if (!chats) {
            toastr.error('채팅 목록을 불러오지 못했습니다. 다시 눌러 주세요.', TITLE);
            return;
        }
        // No chats yet: ST's own way starts one
        if (chats.length === 0) {
            await context.selectCharacterById(characterId);
            return;
        }

        const choice = await showChatPicker(character, chats);
        // (새 채팅 이름 정하기: asked first; cancelled there, no chat is made)
        const newName = choice?.newChat ? await askNewChatName(character) : '';
        if (choice?.newChat && newName === null) {
            return;
        }
        if (choice?.newChat && !newName && !context.groupId && String(context.characterId) === String(characterId)) {
            // A new chat for the character already open: ST's own command
            await context.executeSlashCommandsWithOptions('/newchat');
        } else if (choice?.newChat) {
            // (Under a name of its own: opened by that name, which makes it)
            await openCharacterAtChat(characterId, newName || `${character.name} - ${context.humanizedDateTime()}`);
        } else if (choice?.chat) {
            await openCharacterAtChat(characterId, choice.chat);
        }
    } catch (error) {
        console.error(`[${MODULE}] Chat picker failed`, error);
        toastr.error('채팅 목록을 열지 못했습니다.', TITLE);
    } finally {
        clearTimeout(loadingToast);
        isPickerOpen = false;
    }
}

/**
 * Capture-phase listener so it runs before ST's delegated `.character_select` handler.
 */
function onCharacterClickCapture(event) {
    if (!isOn('chatPicker')) {
        return;
    }
    // The character list, and the favorites row above it (HotSwaps: ST makes those character buttons too)
    const block = event.target.closest(`#${CHARACTER_LIST_ID} .character_select, #right-nav-panel .hotswap .character_select`);
    if (!block) {
        return;
    }
    const list = document.getElementById(CHARACTER_LIST_ID);
    if (BULK_MODE_CLASSES.some(cls => list?.classList.contains(cls))) {
        return;
    }
    // A tap on the ☆ / tag buttons (char-list-tools.js) isn't an opening. The buttons only: the
    // strip holding them spans the card, and a tap on the rest of it is a tap on the character
    if (event.target.closest('.stqa_char_tool')) {
        return;
    }

    const context = SillyTavern.getContext();
    const characterId = Number(block.dataset.chid);
    if (!context.characters[characterId]) {
        return;
    }
    // The character already open: ST's own tap (its card) stays
    if (!context.groupId && String(context.characterId) === String(characterId)) {
        return;
    }

    event.stopImmediatePropagation();
    event.preventDefault();
    openChatPicker(characterId);
}

export function initChatPicker() {
    document.addEventListener('click', onCharacterClickCapture, true);
}
