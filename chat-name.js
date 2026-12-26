// A button next to ✎ (rename) on each chat in the chat list (Chat History) window: renames the
// chat after the persona or the character, with or without the date, picked from a short list
// that shows each resulting name.
import { MODULE, getSettings, isOn } from './settings.js';
import { isGenerating } from './util.js';
import { onlyOwnChanges } from './mutations.js';
import { parseStTime } from './chat-sort.js';

const TITLE = '편의성 모음';
const LIST_ID = 'select_chat_div';
// The date ST puts after a new chat's name
const DATE_PART = / - (\d{4}-\d{1,2}-\d{1,2}\s?@\d{1,2}h\s?\d{1,2}m\s?\d{1,2}s(?:\s?\d+ms)?)/;

const cleanName = name => String(name ?? '').replace(/[\\/:*?"<>|]/g, '').trim();
const pad = number => String(number).padStart(2, '0');

/** A time as ST writes it in chat names: 2026-11-05@12h30m15s */
function stDate(time) {
    const date = new Date(time);
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}@${pad(date.getHours())}h${pad(date.getMinutes())}m${pad(date.getSeconds())}s`;
}

/**
 * The persona a chat goes by: the one locked to it; else the one its latest message of the user's
 * was written as; else the one connected to its character; else ST's default; else the one in use.
 */
function personaOf(context, character, lines) {
    const power = context.powerUserSettings ?? {};
    const names = power.personas ?? {};
    const locked = lines[0]?.chat_metadata?.persona;
    if (locked && names[locked]) {
        return { name: names[locked], why: 'chat' };
    }
    for (let index = lines.length - 1; index > 0; index--) {
        const message = lines[index];
        if (message?.is_user && !message.is_system && String(message.name ?? '').trim()) {
            return { name: message.name, why: 'used' };
        }
    }
    const connected = Object.entries(power.persona_descriptions ?? {})
        .find(([avatar, description]) => names[avatar] && description?.connections?.some(link => link?.type === 'character' && link.id === character.avatar));
    if (connected) {
        return { name: names[connected[0]], why: 'character' };
    }
    return names[power.default_persona] ? { name: names[power.default_persona], why: 'default' } : { name: context.name1, why: 'now' };
}

// What the persona's name goes by, said beside it: [icon, words]
const WHY = Object.freeze({
    chat: ['fa-lock', '고정'],
    used: ['fa-comment', '이 채팅에서 마지막으로 사용'],
    character: ['fa-link', '캐릭터 연결'],
    default: ['fa-star', '기본'],
    now: ['fa-user', '현재 페르소나'],
});

/** The chat's persona and the chat's date. */
async function chatFacts(context, character, fileName) {
    const response = await fetch('/api/chats/get', { method: 'POST', headers: context.getRequestHeaders(), body: JSON.stringify({ ch_name: character.name, file_name: fileName, avatar_url: character.avatar }) });
    // (Not read: no names are offered, rather than ones made from a guess at the chat)
    if (!response.ok) {
        throw new Error(`The chat could not be read (HTTP ${response.status})`);
    }
    const lines = await response.json();
    const header = Array.isArray(lines) ? lines[0] : null;
    const found = personaOf(context, character, Array.isArray(lines) ? lines : []);
    const persona = cleanName(found.name);
    const fromName = fileName.match(DATE_PART)?.[1];
    const created = header?.create_date ?? (Array.isArray(lines) ? lines[1]?.send_date : null);
    const time = parseStTime(created, true);
    // A branch: by what ST notes in it, or by its name (as ST or this extension names one)
    const branch = Boolean(header?.chat_metadata?.main_chat) || /^Branch(?: #\d+)?(?: - |$)/.test(fileName) || / - Branch #\d+$/.test(fileName);
    return { persona, why: found.why, date: fromName ?? stDate(Number.isFinite(time) ? time : Date.now()), branch };
}

/** The name, or the name with (2), (3)... when another chat has it already. */
function freeName(name, taken, current) {
    let result = name;
    for (let n = 2; taken.has(result.toLowerCase()) && result.toLowerCase() !== current.toLowerCase(); n++) {
        result = `${name} (${n})`;
    }
    return result;
}

// The window is being made or is up (a second tap while the chat is read would put up another)
let renaming = false;

async function renameFromList(fileName) {
    if (renaming) {
        return;
    }
    renaming = true;
    try {
        await askAndRename(fileName);
    } finally {
        renaming = false;
    }
}

async function askAndRename(fileName) {
    const context = SillyTavern.getContext();
    const { Popup, POPUP_TYPE } = context;
    const character = context.characters[context.characterId];
    if (!character || context.groupId) {
        toastr.info('캐릭터 채팅에서만 쓸 수 있습니다.', TITLE);
        return;
    }
    const [{ persona, why, date, branch }, listed] = await Promise.all([
        chatFacts(context, character, fileName),
        fetch('/api/characters/chats', { method: 'POST', headers: context.getRequestHeaders(), body: JSON.stringify({ avatar_url: character.avatar, simple: true }) }).then((response) => {
            if (!response.ok) {
                throw new Error(`The chat names could not be read (HTTP ${response.status})`);
            }
            return response.json();
        }),
    ]);
    // Compared without case: a file system may take two such names as one file
    const taken = new Set(Object.values(listed).map(item => String(item?.file_name ?? '').replace(/\.jsonl$/, '').toLowerCase()));
    const charName = cleanName(character.name);
    const choices = [
        ['페르소나 이름', persona],
        ['페르소나 이름 + 날짜', persona && `${persona} - ${date}`],
        ['캐릭터 이름', charName],
        ['캐릭터 이름 + 날짜', charName && `${charName} - ${date}`],
    // (A branch keeps saying so in front, as its name did)
    ].filter(([, name]) => name).map(([label, name]) => [label, freeName(branch ? `Branch - ${name}` : name, taken, fileName)]);

    const content = document.createElement('div');
    content.className = 'stqa_rename_pick';
    content.innerHTML = '<h3>채팅 이름 바꾸기</h3><div class="stqa_hint"></div><div class="stqa_rename_choices"></div>';
    content.querySelector('.stqa_hint').textContent = `현재 이름 · ${fileName}`;
    const box = content.querySelector('.stqa_rename_choices');
    choices.forEach(([label, name], index) => {
        const row = document.createElement('label');
        row.className = 'stqa_rename_choice';
        row.innerHTML = '<input type="radio" name="stqa_rename"><span><b></b><small></small></span>';
        row.querySelector('input').value = String(index);
        row.querySelector('input').checked = index === 0;
        row.querySelector('b').textContent = label;
        if (label === '페르소나 이름' && WHY[why]) {
            const [icon, words] = WHY[why];
            row.querySelector('b').insertAdjacentHTML('beforeend', ` <em class="stqa_rename_why"><i class="fa-solid ${icon}"></i>${words}</em>`);
        }
        row.querySelector('small').textContent = name;
        box.append(row);
    });
    if (!await new Popup(content, POPUP_TYPE.CONFIRM, '', { okButton: '변경', cancelButton: '취소' }).show()) {
        return;
    }
    const picked = choices[Number(content.querySelector('input:checked')?.value ?? 0)];
    if (!picked || picked[1] === fileName) {
        return;
    }
    // Renaming reloads the open chat: never while a reply is being written into it
    if (isGenerating()) {
        toastr.warning('답변을 만드는 중에는 이름을 바꿀 수 없습니다.', TITLE);
        return;
    }
    // ST renames the chat of whoever is open now: still the character the list was of
    const now = SillyTavern.getContext();
    if (now.groupId || now.characters[now.characterId]?.avatar !== character.avatar) {
        toastr.warning('그사이 다른 채팅이 열려 바꾸지 않았습니다.', TITLE);
        return;
    }
    await context.renameChat(fileName, picked[1]);
    // The list shows the new name the way ST's own ✎ does it: opened again
    setTimeout(() => {
        // (With nothing open, ST would open its assistant instead of a list)
        const now = SillyTavern.getContext();
        if (now.characterId === undefined && !now.groupId) {
            return;
        }
        $('#option_select_chat').trigger('click');
        $('#options').hide();
    }, 250);
}

function addButtons() {
    if (!isOn('chatQuickRename')) {
        return;
    }
    for (const pencil of document.querySelectorAll(`#${LIST_ID} .renameChatButton`)) {
        if (!pencil.nextElementSibling?.classList.contains('stqa_chat_rename')) {
            const button = document.createElement('div');
            // Built like ✎ itself, so it lines up with it
            button.className = 'stqa_chat_rename hoverglow opacity50p fa-solid fa-user-pen fa-sm';
            button.title = '페르소나·캐릭터 이름으로 바꾸기';
            pencil.after(button);
        }
    }
}

function onClick(event) {
    const button = event.target.closest('.stqa_chat_rename');
    if (!button) {
        return;
    }
    // Not a tap on the chat itself (that opens it)
    event.stopPropagation();
    const fileName = button.closest('.select_chat_block_wrapper')?.querySelector('.select_chat_block_filename')?.textContent;
    fileName && renameFromList(fileName).catch((error) => {
        console.error(`[${MODULE}] Renaming the chat failed`, error);
        toastr.error('이름을 바꾸지 못했습니다.', TITLE);
    });
}

export function applyChatName() {
    document.body.classList.toggle('stqa_chat_rename_on', isOn('chatQuickRename'));
    addButtons();
}

export function initChatName() {
    // The automatic renaming of an earlier version is gone: so is its setting
    delete getSettings().chatNamePersona;
    const list = document.getElementById(LIST_ID);
    if (list) {
        list.addEventListener('click', onClick, true);
        new MutationObserver(records => !onlyOwnChanges(records) && addButtons()).observe(list, { childList: true, subtree: true });
    }
    applyChatName();
}
