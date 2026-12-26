// Names for chats as they are made. A chat gets its name before it is opened, so it is loaded
// once (renaming an open chat makes ST load it a second time: slow, and a moment in between
// where the chat has its other name).
//  - a new chat: ST's own "Start new chat?" window gets a name box (with a few names to tap
//    under it). With a name given the chat is made here under that name; left empty, ST makes it
//    its own way. The chat list window of this extension asks too.
//  - a branch: made by ST's own function (which doesn't open it), its file renamed to
//    "Branch - <the chat it came from> - <time>", then opened. Anything going wrong after ST made
//    it, the branch is opened under the name ST gave it.
// Only chats of a character (a group's chats are left as ST names them).
import { MODULE, isOn } from './settings.js';
import { isGenerating } from './util.js';
import { deleteChat } from './chat-api.js';

const TITLE = '편의성 모음';
const BOX_ID = 'stqa_new_chat_name';
// The date ST puts in a chat's name
const DATE_PART = / - \d{4}-\d{1,2}-\d{1,2}\s?@\d{1,2}h\s?\d{1,2}m\s?\d{1,2}s(?:\s?\d+ms)?/;

const cleanName = name => String(name ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/[. ]+$/, '').trim();
const pad = number => String(number).padStart(2, '0');

/** A time as ST writes it in chat names: 2026-11-05@12h30m15s */
function stDate(time = Date.now()) {
    const date = new Date(time);
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}@${pad(date.getHours())}h${pad(date.getMinutes())}m${pad(date.getSeconds())}s`;
}

/** The open character (not in a group), or none. */
function openCharacter() {
    const context = SillyTavern.getContext();
    return context.groupId ? null : context.characters[context.characterId] ?? null;
}

/** The character's chat names, lower case (a file system may take two names apart only by case as one file). */
async function takenNames(character, wanted = '') {
    const context = SillyTavern.getContext();
    const headers = context.getRequestHeaders();
    const response = await fetch('/api/characters/chats', { method: 'POST', headers, body: JSON.stringify({ avatar_url: character.avatar, simple: true }) });
    const listed = response.ok ? await response.json() : null;
    if (listed && !listed.error) {
        return new Set(Object.values(listed).map(item => String(item?.file_name ?? '').replace(/\.jsonl$/, '').toLowerCase()));
    }
    // Not read, or (ST answers { error } for both) no chat at all: not known, which is not "none".
    // A name thought free could be a chat that is there, and opening by it would open that chat
    // instead of making one: the wanted name and those after it are asked about one by one
    if (!listed || !wanted) {
        throw new Error(`The chat names could not be read (HTTP ${response.status})`);
    }
    const taken = new Set();
    for (let name = wanted, n = 2; n < 50; name = `${wanted} (${n++})`) {
        const asked = await fetch('/api/chats/get', { method: 'POST', headers, body: JSON.stringify({ ch_name: character.name, file_name: name, avatar_url: character.avatar }) });
        if (!asked.ok) {
            throw new Error(`The chat names could not be read (HTTP ${asked.status})`);
        }
        const lines = await asked.json();
        if (!Array.isArray(lines) || !lines.length) {
            break;
        }
        taken.add(name.toLowerCase());
    }
    return taken;
}

/** The name, or the name with (2), (3)... when another chat has it already. */
function freeName(name, taken) {
    let result = name;
    for (let n = 2; taken.has(result.toLowerCase()); n++) {
        result = `${name} (${n})`;
    }
    return result;
}

/* ---------- a new chat ---------- */

/** The names offered under the box: [what it is, the name]. */
function nameChoices(character) {
    const context = SillyTavern.getContext();
    const date = stDate();
    const charName = cleanName(character.name);
    const persona = cleanName(context.name1);
    return [
        ['기본 이름 예시', `${charName} - ${date}`],
        ['페르소나 이름 + 날짜', persona && `${persona} - ${date}`],
        ['캐릭터 이름', charName],
        ['페르소나 이름', persona],
    ].filter(([, name]) => name);
}

/** The name box with its names to tap. `onEnter`: Enter in the box. */
function nameBox(character, onEnter) {
    const box = document.createElement('div');
    box.id = BOX_ID;
    box.className = 'stqa_new_name';
    box.innerHTML = '<input type="text" class="text_pole" autocomplete="off" placeholder="비워 두면 캐릭터 이름과 날짜를 씁니다."><div class="stqa_new_name_choices"></div>';
    const input = box.querySelector('input');
    for (const [label, name] of nameChoices(character)) {
        const row = document.createElement('div');
        row.className = 'stqa_new_name_choice';
        row.innerHTML = '<small></small><span></span>';
        row.querySelector('small').textContent = label;
        row.querySelector('span').textContent = name;
        row.addEventListener('click', () => {
            input.value = name;
            input.focus();
        });
        box.querySelector('.stqa_new_name_choices').append(row);
    }
    input.addEventListener('keydown', (event) => {
        // (Not the Enter that ends a Korean syllable being typed)
        if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
            event.preventDefault();
            event.stopPropagation();
            onEnter?.();
        }
    });
    return box;
}

/**
 * Asks for a new chat's name in a window of its own (the chat list window's 새 채팅).
 * Returns the name ('' for ST's own), or null when cancelled.
 */
export async function askNewChatName(character) {
    if (!isOn('newChatName')) {
        return '';
    }
    const { Popup, POPUP_TYPE, POPUP_RESULT } = SillyTavern.getContext();
    const content = document.createElement('div');
    content.innerHTML = '<h3>새 채팅 이름</h3>';
    let popup = null;
    const box = nameBox(character, () => popup?.complete(POPUP_RESULT.AFFIRMATIVE));
    content.append(box);
    popup = new Popup(content, POPUP_TYPE.CONFIRM, '', { okButton: '만들기', cancelButton: '취소' });
    if (await popup.show() !== POPUP_RESULT.AFFIRMATIVE) {
        return null;
    }
    const name = cleanName(box.querySelector('input').value);
    return name ? freeName(name, await takenNames(character, name)) : '';
}

let making = false;

/**
 * A new chat of the open character made under a name: opened by that name, which makes it (the
 * way ST makes one itself, but for the name). `from`: the chat open before; `dropOld`: that one
 * is deleted (ST's "also delete the current chat").
 */
async function makeNamedChat(character, from, wanted, dropOld) {
    if (making) {
        return;
    }
    making = true;
    try {
        const context = SillyTavern.getContext();
        if (isGenerating()) {
            toastr.info('답변을 만드는 중에는 새 채팅을 만들 수 없습니다.', TITLE);
            return;
        }
        // (The names not read: nothing is opened, nothing deleted)
        const name = freeName(wanted, await takenNames(character, wanted));
        // As ST does before it deletes the chat: saved first, so its backup has the latest of it
        if (dropOld) {
            await context.saveChat();
        }
        // (Another character or chat opened meanwhile, or the form for a new character: opening a
        // chat there would send that form off, which ST's own new chat doesn't do either)
        if (openCharacter()?.avatar !== character.avatar || context.getCurrentChatId() !== from || SillyTavern.getContext().menuType === 'create') {
            return;
        }
        await context.openCharacterChat(name);
        if (!dropOld || !from || from === name) {
            return;
        }
        // The old chat goes only once the new one is surely there: open now, under a name no chat
        // had before, and its file on the server
        const made = openCharacter()?.avatar === character.avatar
            && SillyTavern.getContext().getCurrentChatId() === name
            && (await takenNames(character, name).catch(() => new Set())).has(name.toLowerCase());
        if (!made) {
            toastr.warning('새 채팅을 확인하지 못해 이전 채팅은 지우지 않았습니다.', TITLE);
            return;
        }
        try {
            await deleteChat(character, from);
        } catch (error) {
            // (The new chat is made and open: only the old one is still there)
            console.error(`[${MODULE}] Deleting the chat before failed`, error);
            toastr.warning('이전 채팅을 지우지 못했습니다.', TITLE);
        }
    } finally {
        making = false;
    }
}

/** ST's "Start new chat?" window just opened: the name box goes into it. */
function fillNewChatWindow(character, from) {
    const check = document.querySelector('dialog[open] #del_chat_checkbox');
    const dialog = check?.closest('dialog');
    if (!dialog || dialog.querySelector(`#${BOX_ID}`)) {
        return Boolean(dialog);
    }
    const ok = dialog.querySelector('.popup-button-ok');
    const cancel = dialog.querySelector('.popup-button-cancel');
    const box = nameBox(character, () => ok?.click());
    // (Above the tick box's line; a window built another way has it above the box itself)
    (check.closest('label') ?? check).before(box);
    /** ST's yes was given: with a name, the chat is made here instead. */
    const onYes = (event) => {
        const name = cleanName(box.querySelector('input').value);
        // No name, or no way to close ST's window without its yes: ST makes the chat its own way
        if (!name || !cancel) {
            return;
        }
        // A name: ST's window is closed as a "no" (it makes nothing), and the chat is made here
        event.preventDefault();
        event.stopImmediatePropagation();
        const dropOld = Boolean(check.checked);
        cancel.click();
        makeNamedChat(character, from, name, dropOld).catch((error) => {
            console.error(`[${MODULE}] Making the named chat failed`, error);
            toastr.error('새 채팅을 만들지 못했습니다.', TITLE);
        });
    };
    // On the window, on the way down to the button: before ST's own listener on the button in
    // every browser (listeners on the button itself run in the order they were put there in
    // older ones, ST's first: it would make its chat, and this one a second)
    dialog.addEventListener('click', event => event.target.closest('.popup-button-ok') && onYes(event), true);
    // (Enter with the yes button in focus is ST's yes too, given without a click)
    dialog.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.altKey && !event.shiftKey && document.activeElement?.closest('.popup-button-ok')) {
            onYes(event);
        }
    }, true);
    return true;
}

// Waiting for ST's window after a tap (one at a time: an earlier tap's wait would fill a later
// window with the chat that was open at that tap)
let windowTimer = 0;

function onNewChatTap(event) {
    if (!event.target.closest?.('#option_start_new_chat') || !isOn('newChatName')) {
        return;
    }
    clearInterval(windowTimer);
    const character = openCharacter();
    // (The form for a new character is up: ST's window comes, and its yes makes nothing)
    if (!character || SillyTavern.getContext().menuType === 'create') {
        return;
    }
    const from = SillyTavern.getContext().getCurrentChatId();
    // ST's window comes a moment after the tap (later on a slow phone: it is fetched first)
    let tries = 0;
    const timer = setInterval(() => {
        if (fillNewChatWindow(character, from) || ++tries > 120) {
            clearInterval(timer);
        }
    }, 50);
    windowTimer = timer;
}

/* ---------- a branch ---------- */

/** The chat a branch came from, by its name alone: without its date and without what marks it a branch itself. */
function branchSource(name) {
    return String(name ?? '')
        .replace(DATE_PART, '')
        .replace(/ - Branch #\d+$/, '')
        .replace(/^Branch(?: #\d+)?(?: - |$)/, '')
        .trim();
}

let bookmarks = null;
let branching = false;

/** A branch of the open chat at a message, named after the chat, then opened. */
async function makeBranch(character, messageId) {
    const context = SillyTavern.getContext();
    const from = context.getCurrentChatId();
    // ST's own function: the branch as a file, under ST's name, not opened
    const made = await bookmarks.createBranch(messageId);
    if (!made) {
        return;
    }
    let name = made;
    try {
        const source = branchSource(from);
        const wanted = cleanName(source ? `Branch - ${source} - ${stDate()}` : `Branch - ${stDate()}`);
        // The file renamed while nothing has it open (the server refuses a name that is taken)
        const response = await fetch('/api/chats/rename', {
            method: 'POST',
            headers: context.getRequestHeaders(),
            body: JSON.stringify({ is_group: false, avatar_url: character.avatar, original_file: `${made}.jsonl`, renamed_file: `${wanted}.jsonl` }),
        });
        const answer = response.ok ? await response.json() : null;
        if (answer?.ok) {
            name = answer.sanitizedFileName || wanted;
            // (The message keeps a note of its branches, by name)
            const noted = context.chat[messageId]?.extra?.branches;
            Array.isArray(noted) && noted.includes(made) && noted.splice(noted.indexOf(made), 1, name);
        }
    } catch (error) {
        // Opened under ST's name
        console.warn(`[${MODULE}] The branch was not renamed`, error);
    }
    try {
        // As ST does before opening a branch: what was sent for each message goes with it
        await (await import('../../../itemized-prompts.js')).saveItemizedPrompts?.(name);
    } catch (error) {
        console.warn(`[${MODULE}] Itemized prompts not kept for the branch`, error);
    }
    // (Another chat opened meanwhile: the branch is there, just not gone to. Looked at last, with
    // nothing waited for between this and the opening)
    if (openCharacter()?.avatar !== character.avatar || SillyTavern.getContext().getCurrentChatId() !== from) {
        return;
    }
    await context.openCharacterChat(name);
}

function onBranchTap(event) {
    const button = event.target.closest?.('.mes_create_branch');
    const character = button && isOn('branchName') && bookmarks?.createBranch ? openCharacter() : null;
    const messageId = Number(button?.closest('.mes')?.getAttribute('mesid'));
    // (A group's, or nothing to go by: ST's own handler does it)
    if (!character || !Number.isInteger(messageId)) {
        return;
    }
    // In ST's place: its handler would open the branch under its own name
    event.preventDefault();
    event.stopImmediatePropagation();
    if (branching) {
        return;
    }
    if (isGenerating()) {
        toastr.info('답변을 만드는 중에는 분기를 만들 수 없습니다.', TITLE);
        return;
    }
    branching = true;
    makeBranch(character, messageId)
        .catch((error) => {
            console.error(`[${MODULE}] Making the branch failed`, error);
            toastr.error('분기를 만들지 못했습니다.', TITLE);
        })
        .finally(() => (branching = false));
}

export function initChatNewName() {
    // ST's own way of making a branch file (without it, ST's handler is left to do it all)
    import('../../../bookmarks.js').then(module => (bookmarks = module)).catch(error => console.warn(`[${MODULE}] Branches are named by ST`, error));
    // Before ST's own handlers
    document.addEventListener('click', onNewChatTap, true);
    document.addEventListener('click', onBranchTap, true);
}
