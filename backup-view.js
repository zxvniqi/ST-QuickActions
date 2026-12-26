// ST's chat backups (Chat History → Backups), made easier to use: the button opens a window instead
// of a long list under the chats, with only the open character's (or group's) backups, by the time
// they were saved instead of their file name. A backup shows as a chat, with the name of the chat
// it is from; restoring makes a new chat (the open one untouched), as ST's own restore does.
import { MODULE, isOn } from './settings.js';
import { screenText } from './util.js';
// Whole modules, not names: one ST renames leaves the rest of this extension loading
import * as script from '../../../../script.js';
import * as groupChats from '../../../group-chats.js';

const TITLE = '편의성 모음';

/** SHA-256 of a text (UTF-8), in hex: ST names backups of non-ASCII names with part of it. */
function sha256(text) {
    const bytes = new TextEncoder().encode(text);
    const k = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const length = bytes.length;
    const padded = new Uint8Array(((length + 9 + 63) >> 6) << 6);
    padded.set(bytes);
    padded[length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(padded.length - 4, length * 8);
    view.setUint32(padded.length - 8, Math.floor(length / 0x20000000));
    const w = new Uint32Array(64);
    const rotate = (x, n) => (x >>> n) | (x << (32 - n));
    for (let offset = 0; offset < padded.length; offset += 64) {
        for (let i = 0; i < 16; i++) {
            w[i] = view.getUint32(offset + i * 4);
        }
        for (let i = 16; i < 64; i++) {
            const s0 = rotate(w[i - 15], 7) ^ rotate(w[i - 15], 18) ^ (w[i - 15] >>> 3);
            const s1 = rotate(w[i - 2], 17) ^ rotate(w[i - 2], 19) ^ (w[i - 2] >>> 10);
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
        }
        let [a, b, c, d, e, f, g, hh] = h;
        for (let i = 0; i < 64; i++) {
            const t1 = (hh + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + k[i] + w[i]) | 0;
            const t2 = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
            hh = g;
            g = f;
            f = e;
            e = (d + t1) | 0;
            d = c;
            c = b;
            b = a;
            a = (t1 + t2) | 0;
        }
        [a, b, c, d, e, f, g, hh].forEach((value, i) => (h[i] = (h[i] + value) | 0));
    }
    return h.map(value => (value >>> 0).toString(16).padStart(8, '0')).join('');
}

/** How ST names the backups of a card (its avatar file without .png) or of a group (its id). */
function backupKey(name) {
    const sanitized = name.replace(/[/?<>\\:*|"\u0000-\u001f\u0080-\u009f]/g, '').replace(/[. ]+$/, '').replace(/[^a-z0-9]/gi, '_').toLowerCase();
    return /[^\x20-\x7E]/.test(name) ? `${sanitized}_${sha256(name).slice(0, 8)}` : sanitized;
}

/**
 * The open character (or group), or the one given: its name, the start of its backup file
 * names, and (given) the character.
 */
function owner(character = null) {
    const context = SillyTavern.getContext();
    if (character?.avatar) {
        return { name: character.name, prefix: `chat_${backupKey(character.avatar.replace(/\.png$/, ''))}_`, character };
    }
    if (context.groupId) {
        const group = context.groups?.find(item => String(item.id) === String(context.groupId));
        return { name: group?.name ?? '그룹', prefix: `chat_${backupKey(String(context.groupId))}_` };
    }
    const open = context.characters[context.characterId];
    return open?.avatar ? { name: open.name, prefix: `chat_${backupKey(open.avatar.replace(/\.png$/, ''))}_` } : null;
}

/** Backup file name start -> whose backups they are, for every character and group. */
function ownerNames() {
    const context = SillyTavern.getContext();
    const names = new Map();
    for (const character of context.characters) {
        character?.avatar && names.set(`chat_${backupKey(character.avatar.replace(/\.png$/, ''))}_`, character.name);
    }
    for (const group of context.groups ?? []) {
        names.set(`chat_${backupKey(String(group.id))}_`, group.name);
    }
    return names;
}

/** Whose backup a file is (by the start of its name, the rest being the time). */
function ownerOf(file, names) {
    const start = file.replace(/\d{8}-\d{6}\.jsonl$/, '');
    return names.get(start) ?? '';
}

const isOwn = (file, prefix) => Boolean(prefix) && file.startsWith(prefix) && /^\d{8}-\d{6}\.jsonl$/.test(file.slice(prefix.length));
const stamp = file => file.match(/(\d{8}-\d{6})\.jsonl$/)?.[1] ?? '';

/** "20261107-102011" in a backup file name, as a readable time. */
function timeOf(file) {
    const match = file.match(/(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.jsonl$/);
    return match ? `${match[1]}.${match[2]}.${match[3]} ${match[4]}:${match[5]}:${match[6]}` : file;
}


function button(icon, text, onClick, caution = false) {
    const element = document.createElement('div');
    element.className = `menu_button menu_button_icon${caution ? ' caution' : ''}`;
    element.innerHTML = `<i class="fa-solid ${icon}"></i><span></span>`;
    element.querySelector('span').textContent = text;
    element.addEventListener('click', onClick);
    return element;
}

/**
 * ST's own restore: the backup comes in as a new chat of the open character (ST's chat list then
 * shows it), or of the one given (from the chat list window, which shows it itself). The new
 * chats' names, or false.
 */
async function restoreBackup(file, character = null, { showList = false, groupId } = {}) {
    const context = SillyTavern.getContext();
    // A group's backup goes to the group open (ST's group import takes that one): still that one
    if (!character && groupId !== undefined && context.groupId !== groupId) {
        toastr.warning('그사이 다른 채팅이 열려 불러오지 않았습니다.', TITLE);
        return false;
    }
    const response = await fetch('/api/backups/chat/download', {
        method: 'POST',
        headers: context.getRequestHeaders(),
        body: JSON.stringify({ name: file }),
    });
    if (!response.ok) {
        toastr.error('백업을 불러오지 못했습니다.', TITLE);
        return false;
    }
    const blob = await response.blob();
    // (Looked at again after the download, the long wait: ST adds the chat to the group open
    // when it is brought in)
    if (!character && groupId !== undefined && SillyTavern.getContext().groupId !== groupId) {
        toastr.warning('그사이 다른 채팅이 열려 불러오지 않았습니다.', TITLE);
        return false;
    }
    const form = new FormData();
    form.set('file_type', 'jsonl');
    form.set('avatar', new File([blob], file, { type: 'application/octet-stream' }));
    form.set('avatar_url', character?.avatar ?? context.characters[context.characterId]?.avatar ?? '');
    form.set('user_name', context.name1);
    form.set('character_name', character?.name ?? context.name2);
    const group = !character && context.groupId;
    const importer = group ? groupChats.importGroupChat : script.importCharacterChat;
    if (typeof importer !== 'function') {
        toastr.error('이 ST 버전에서는 불러올 수 없습니다.', TITLE);
        return false;
    }
    const result = await importer(form, { refresh: false });
    if (!result?.length) {
        toastr.error('백업을 새 채팅으로 불러오지 못했습니다.', TITLE);
        return false;
    }
    const whose = character && character !== context.characters[context.characterId] ? ` (${character.name})` : '';
    toastr.success(`새 채팅으로 불러왔습니다: ${result.join(', ')}${whose}`, TITLE);
    // (From the chat list window: that window shows the new chat itself)
    showList && await script.displayPastChats?.(result);
    return result;
}

// ST reads every backup file whole to list them (minutes, with thousands on a phone), so the list
// is remembered on this device: shown at once the next time, while it is read again
const LIST_KEY = 'stqa_backup_list';
// Deleted here: not in the list, whatever an earlier reading of it says
const deletedHere = new Set();
let reading = null;

/** The list as last read, or null. */
function storedBackups() {
    try {
        const stored = JSON.parse(localStorage.getItem(LIST_KEY));
        return Array.isArray(stored) ? stored.map(([file_name, chat_items, file_size]) => ({ file_name, chat_items, file_size })) : null;
    } catch {
        return null;
    }
}

function storeBackups(backups) {
    try {
        localStorage.setItem(LIST_KEY, JSON.stringify(backups.map(backup => [backup.file_name, backup.chat_items, backup.file_size])));
    } catch {
        // Only slower next time
    }
}

/** The list read from the server, newest first (one reading at a time, also after its window is closed). */
function readBackups() {
    reading ??= (async () => {
        const response = await fetch('/api/backups/chat/get', { method: 'POST', headers: SillyTavern.getContext().getRequestHeaders() });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const backups = (await response.json())
            .filter(backup => !deletedHere.has(backup.file_name))
            .sort((a, b) => stamp(b.file_name).localeCompare(stamp(a.file_name)));
        storeBackups(backups);
        return backups;
    })().finally(() => (reading = null));
    return reading;
}

async function deleteBackup(file) {
    const response = await fetch('/api/backups/chat/delete', {
        method: 'POST',
        headers: SillyTavern.getContext().getRequestHeaders(),
        body: JSON.stringify({ name: file }),
    });
    // (Not there any more: gone as asked)
    if (!response.ok && response.status !== 404) {
        toastr.error('백업을 지우지 못했습니다.', TITLE);
        return false;
    }
    deletedHere.add(file);
    const stored = storedBackups();
    stored && storeBackups(stored.filter(backup => backup.file_name !== file));
    return true;
}

function ask(title, text, okButton) {
    const { Popup, POPUP_TYPE } = SillyTavern.getContext();
    const content = document.createElement('div');
    content.innerHTML = '<h3></h3><div></div>';
    content.querySelector('h3').textContent = title;
    content.querySelector('div').textContent = text;
    return new Popup(content, POPUP_TYPE.CONFIRM, '', { okButton, cancelButton: '취소' }).show();
}

// Character -> its chats by mark, kept for the session (asked again when a mark isn't in it:
// a chat made or renamed since)
const chatLists = new Map();

/**
 * The open character's chats by the mark each chat file carries (a backup has its chat's mark,
 * not its name). Groups' chats aren't listed this way.
 */
function chatNames(fresh = false, character = null) {
    const context = SillyTavern.getContext();
    const avatar = character?.avatar ?? (context.groupId ? null : context.characters[context.characterId]?.avatar);
    if (!avatar) {
        return Promise.resolve(new Map());
    }
    if (!fresh && chatLists.has(avatar)) {
        return chatLists.get(avatar);
    }
    const loaded = loadChatNames(avatar);
    // Not read (a busy server): what was remembered stands in, and stays remembered
    const list = loaded.then(names => names ?? storedChatNames(avatar) ?? new Map());
    // Remembered on this device from last time: shown at once, while the list is read again
    const kept = !fresh && storedChatNames(avatar);
    chatLists.set(avatar, kept ? Promise.resolve(kept) : list);
    list.then(names => chatLists.set(avatar, Promise.resolve(names)));
    loaded.then(names => names && storeChatNames(avatar, names));
    return chatLists.get(avatar);
}

const CHATS_KEY = 'stqa_backup_chats';

function storedChatNames(avatar) {
    try {
        const stored = JSON.parse(localStorage.getItem(CHATS_KEY) ?? '{}')[avatar];
        return stored ? new Map(Object.entries(stored)) : null;
    } catch {
        return null;
    }
}

function storeChatNames(avatar, names) {
    try {
        const stored = JSON.parse(localStorage.getItem(CHATS_KEY) ?? '{}');
        stored[avatar] = Object.fromEntries(names);
        localStorage.setItem(CHATS_KEY, JSON.stringify(stored));
    } catch {
        // Only slower next time
    }
}

/** A character's chats by mark, read from the server; null if they couldn't be read. */
async function loadChatNames(avatar) {
    const context = SillyTavern.getContext();
    try {
        const response = await fetch('/api/characters/chats', {
            method: 'POST',
            headers: context.getRequestHeaders(),
            body: JSON.stringify({ avatar_url: avatar, metadata: true }),
        });
        if (!response.ok) {
            return null;
        }
        const chats = Object.values(await response.json());
        return new Map(chats
            .filter(chat => chat?.chat_metadata?.integrity)
            .map(chat => [chat.chat_metadata.integrity, String(chat.file_name).replace(/\.jsonl$/, '')]));
    } catch {
        return null;
    }
}

// Backup file -> the mark of the chat it is from. Backups never change, so each is read once and
// remembered on this device (only backups made since need reading the next time)
const MARKS_KEY = 'stqa_backup_marks';
const backupMarks = (() => {
    try {
        return new Map(Object.entries(JSON.parse(localStorage.getItem(MARKS_KEY) ?? '{}')));
    } catch {
        return new Map();
    }
})();
let marksSaveTimer = null;

function saveMarks() {
    clearTimeout(marksSaveTimer);
    marksSaveTimer = setTimeout(() => {
        try {
            // Backups ST has since deleted are dropped once the list grows long
            const entries = [...backupMarks].slice(-2000);
            localStorage.setItem(MARKS_KEY, JSON.stringify(Object.fromEntries(entries)));
        } catch {
            // Only slower next time
        }
    }, 500);
}

/**
 * The chat mark in a backup's first line. Only that line is read: the download is cut off as soon
 * as it has come, so a big backup costs little more than a small one.
 */
async function markOf(file) {
    if (backupMarks.has(file)) {
        return backupMarks.get(file);
    }
    let mark = null;
    try {
        const response = await fetch('/api/backups/chat/download', {
            method: 'POST',
            headers: SillyTavern.getContext().getRequestHeaders(),
            body: JSON.stringify({ name: file }),
        });
        // (An error answered counts as not read too)
        if (!response.ok || !response.body) {
            return null;
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let text = '';
        while (!text.includes('\n') && text.length < 4 * 1024 * 1024) {
            const { done, value } = await reader.read();
            if (done) {
                break;
            }
            text += decoder.decode(value, { stream: true });
        }
        reader.cancel().catch(() => {});
        mark = JSON.parse(text.split('\n')[0])?.chat_metadata?.integrity ?? null;
    } catch {
        // Not read this time (a busy server): asked again next time, not remembered as unknown
        return null;
    }
    backupMarks.set(file, mark);
    saveMarks();
    return mark;
}

/** Fills in each card's chat name, a few backups at a time (cards redrawn meanwhile are skipped). */
async function fillChatNames(cards, character = null) {
    let chats = chatNames(false, character);
    let refreshed = false;
    // The backups are read while the chat list is still coming; remembered ones need no reading
    const queue = [...cards].sort((a, b) => Number(backupMarks.has(b[1])) - Number(backupMarks.has(a[1])));
    const worker = async () => {
        while (queue.length) {
            const [card, file] = queue.shift();
            // Redrawn since (the other list was shown): not shown any more
            if (card.dataset.stqaGone) {
                continue;
            }
            const mark = await markOf(file);
            let names = await chats;
            // A chat made or renamed since the list was read: read it again, once
            if (mark && !names.has(mark) && !refreshed) {
                refreshed = true;
                chats = chatNames(true, character);
                names = await chats;
            }
            const line = card.querySelector('.stqa_backup_card_chat');
            if (line) {
                line.textContent = mark ? (names.get(mark) ?? '원본 채팅 없음') : '';
                line.title = line.textContent;
            }
        }
    };
    // A few at a time (a slow server reads them from disk)
    await Promise.all(Array.from({ length: 3 }, worker));
}

/** Shows a backup as a chat, with the name of the chat it is from. `ready`: its window comes up now. */
async function viewBackup(file, closeList, names, restore, ready) {
    const context = SillyTavern.getContext();
    const { Popup, POPUP_TYPE } = context;
    const response = await fetch('/api/backups/chat/download', {
        method: 'POST',
        headers: context.getRequestHeaders(),
        body: JSON.stringify({ name: file }),
    });
    if (!response.ok) {
        toastr.error('백업을 불러오지 못했습니다.', TITLE);
        return;
    }
    const messages = [];
    let header = null;
    for (const line of (await response.text()).split('\n')) {
        try {
            const data = JSON.parse(line);
            if (typeof data?.mes === 'string') {
                messages.push(data);
            } else if (data?.chat_metadata && !header) {
                header = data;
            }
        } catch {
            // A broken line
        }
    }
    // Each chat file carries its own mark, and so do its backups
    const integrity = header?.chat_metadata?.integrity;

    const content = document.createElement('div');
    content.className = 'stqa_backup_view';
    content.innerHTML = `
        <h3></h3>
        <div class="stqa_backup_chat"></div>
        <div class="stqa_backup_tools"></div>
        <div class="stqa_backup_messages"></div>`;
    content.querySelector('h3').textContent = timeOf(file);
    // Which chat it is a backup of (by the chat's mark); a chat deleted since has none left
    const chatName = integrity ? (await names)?.get(integrity) : null;
    const chatLine = content.querySelector('.stqa_backup_chat');
    if (integrity && names) {
        chatLine.innerHTML = '<i class="fa-solid fa-comments"></i> ';
        chatLine.append(chatName ?? '원본 채팅 없음');
    } else {
        chatLine.remove();
    }
    const list = content.querySelector('.stqa_backup_messages');
    const summary = document.createElement('small');
    const last = messages.at(-1);
    summary.textContent = `메시지 ${messages.length}개` + (last ? ` · 마지막 메시지  ${String(last.extra?.display_text ?? last.mes ?? '').slice(0, 72)}` : '');
    list.before(summary);
    const texts = new Map();
    const inView = new IntersectionObserver((entries) => {
        for (const { isIntersecting, target } of entries) {
            if (isIntersecting) {
                inView.unobserve(target);
                texts.get(target)?.();
                texts.delete(target);
            }
        }
    }, { root: list, rootMargin: '600px' });
    messages.forEach((message, index) => {
        const bubble = document.createElement('div');
        bubble.className = `stqa_backup_message${message.is_user ? ' stqa_backup_user' : ''}`;
        bubble.innerHTML = '<div class="stqa_backup_name"><b></b></div><div class="stqa_raw_text"></div>';
        bubble.querySelector('b').textContent = `#${index} ${message.name ?? ''}`;
        // As the screen shows it, as text: the translation if there is one, regexes applied (worked
        // out when the message comes into view: a backup may hold thousands)
        const body = bubble.querySelector('.stqa_raw_text');
        const written = String(message.extra?.display_text ?? message.mes ?? '');
        body.textContent = written.slice(0, 600);
        texts.set(bubble, () => (body.textContent = screenText(written, message.is_user)));
        inView.observe(bubble);
        // Long messages are folded; a tap opens one
        bubble.addEventListener('click', () => bubble.classList.toggle('stqa_backup_open'));
        list.append(bubble);
    });

    const tools = content.querySelector('.stqa_backup_tools');
    let popup = null;
    tools.append(button('fa-rotate-left', '새 채팅으로 불러오기', async () => {
        const done = await restore();
        if (done?.names) {
            popup?.completeCancelled();
            closeList?.(done.own ? done.names : null);
        }
    }));

    popup = new Popup(content, POPUP_TYPE.TEXT, '', { okButton: '닫기', wide: true });
    ready();
    await popup.show();
}

let backupsOpen = false;

/**
 * The backups window: the open character's backups (or the given one's), newest first (all of
 * them on request). The names of the chats a backup was brought in as, or null.
 */
export async function openBackups(character = null) {
    // (A second tap while the list is read would put up a second window)
    if (backupsOpen) {
        return null;
    }
    backupsOpen = true;
    try {
        return await showBackups(character);
    } finally {
        backupsOpen = false;
    }
}

async function showBackups(character) {
    const context = SillyTavern.getContext();
    // Whose chat a restored backup becomes is fixed now, not once the download is done (another
    // character may be open by then)
    const target = character ?? (context.groupId ? null : context.characters[context.characterId] ?? null);
    const restoreOptions = { showList: !character, groupId: target ? undefined : (context.groupId ?? null) };
    const { Popup, POPUP_TYPE } = context;
    // The chat list (for the chat names) comes alongside the backups list
    chatNames(false, character);
    const who = owner(character);
    // The window is up at once, saying it is loading: a phone's server may take long over the list
    const content = document.createElement('div');
    content.className = 'stqa_trash stqa_backup_list';
    content.innerHTML = '<div class="stqa_backup_head"><h3></h3></div><div class="stqa_backup_loading"><i class="fa-solid fa-spinner fa-spin"></i>백업을 불러오는 중…</div>';
    content.querySelector('h3').textContent = who?.name ?? '전체';
    const popup = new Popup(content, POPUP_TYPE.TEXT, '', { okButton: '닫기' });
    let closed = false;
    const shown = popup.show().finally(() => (closed = true));
    // (A reading begun by an earlier window lacks the backups made since: read again after it)
    const earlier = storedBackups() && reading;
    const read = earlier ? earlier.catch(() => []).then(list => (closed ? list : readBackups())) : readBackups();
    // The last list known, shown at once; the first time ever, it is waited for
    let backups = storedBackups();
    let checking = Boolean(backups);
    try {
        backups ??= await read;
    } catch (error) {
        console.error(`[${MODULE}] Backups failed`, error);
        if (!closed) {
            toastr.error('백업 목록을 불러오지 못했습니다.', TITLE);
            await popup.completeCancelled();
        }
        return null;
    }
    // (Closed while it was loading)
    if (closed) {
        return null;
    }
    let restored = null;
    let showAll = !who;
    // Whose each backup is: worked out once, the first time the full list is shown
    let names = null;
    // Where a backup goes back to: one of this character (or group) to the one fixed above; another
    // character's (in the full list) to that character. Another group's can't (ST brings a group's
    // chat only into the group open). One at a time.
    let restoring = false;
    let viewing = false;
    const restoreOne = async (file) => {
        if (restoring) {
            return null;
        }
        restoring = true;
        try {
            if (who && isOwn(file, who.prefix)) {
                return { names: await restoreBackup(file, target, restoreOptions), own: true };
            }
            const prefix = file.replace(/\d{8}-\d{6}\.jsonl$/, '');
            const other = context.characters.find(item => item?.avatar && `chat_${backupKey(item.avatar.replace(/\.png$/, ''))}_` === prefix);
            if (!other) {
                const group = (context.groups ?? []).some(item => `chat_${backupKey(String(item.id))}_` === prefix);
                toastr.warning(group ? '그룹 백업은 그 그룹을 열고 불러와 주세요.' : '어떤 캐릭터의 백업인지 확인할 수 없어 불러오지 않았습니다.', TITLE);
                return null;
            }
            return { names: await restoreBackup(file, other), own: false };
        } finally {
            restoring = false;
        }
    };

    const render = () => {
        const shown = showAll ? backups : backups.filter(backup => isOwn(backup.file_name, who.prefix));
        content.querySelectorAll('.stqa_backup_card').forEach(card => (card.dataset.stqaGone = '1'));
        const top = content.querySelector('.stqa_backup_scroll')?.scrollTop ?? 0;
        content.innerHTML = '<div class="stqa_backup_head"><h3></h3></div><div class="stqa_trash_items stqa_backup_scroll"></div>';
        content.querySelector('h3').textContent = `${showAll ? '전체' : who.name} · 총 ${shown.length}`;
        // The other characters' backups, or back to this one's
        if (who) {
            const toggle = button(showAll ? 'fa-user' : 'fa-users', showAll ? '현재 캐릭터' : '전체', () => {
                showAll = !showAll;
                render();
            });
            content.querySelector('.stqa_backup_head').append(toggle);
        }
        // In the full list each backup says whose it is
        names ??= showAll ? ownerNames() : null;
        const list = content.querySelector('.stqa_trash_items');
        if (checking) {
            list.innerHTML = '<div class="stqa_backup_checking"><i class="fa-solid fa-spinner fa-spin"></i>새 백업을 확인하는 중…</div>';
        } else if (!shown.length) {
            list.innerHTML = '<div class="stqa_hint">백업이 없습니다.</div>';
        }
        // This character's backups say which chat each one is from (filled in as they are read)
        const named = [];
        for (const backup of shown) {
            const card = document.createElement('div');
            card.className = 'stqa_trash_item stqa_backup_card';
            card.innerHTML = '<div class="stqa_backup_card_text"><b></b><span class="stqa_backup_card_chat"></span><small></small></div><div class="stqa_backup_card_actions"></div>';
            if (!showAll && (character || !context.groupId)) {
                // "…" until the chat's name is found
                card.querySelector('.stqa_backup_card_chat').textContent = '…';
                named.push([card, backup.file_name]);
            }
            card.querySelector('b').textContent = timeOf(backup.file_name);
            const small = card.querySelector('small');
            small.innerHTML = '<i class="fa-solid fa-comment"></i> ';
            small.append(`${backup.chat_items ?? '?'} · ${backup.file_size ?? ''}${showAll ? ` · ${ownerOf(backup.file_name, names) || '알 수 없음'}` : ''}`);
            const actions = card.querySelector('.stqa_backup_card_actions');
            const icon = (name, title, onClick, caution = false) => {
                const element = document.createElement('div');
                element.className = `menu_button fa-solid ${name}${caution ? ' caution' : ''}`;
                element.title = title;
                element.addEventListener('click', (event) => {
                    event.stopPropagation();
                    Promise.resolve(onClick()).catch(failed);
                });
                actions.append(element);
            };
            // The open character's chats tell which chat one of its backups is from
            // Restoring brings it in as the chat of the character (or group) fixed above
            const close = (names) => {
                restored = names ?? restored;
                popup.completeCancelled();
            };
            // (One at a time: a second tap while the backup is read would put up a second window)
            const view = () => {
                if (viewing) {
                    return;
                }
                viewing = true;
                const eye = card.querySelector('.fa-eye');
                eye?.classList.replace('fa-eye', 'fa-spinner');
                eye?.classList.add('fa-spin');
                const ready = () => {
                    eye?.classList.replace('fa-spinner', 'fa-eye');
                    eye?.classList.remove('fa-spin');
                };
                return viewBackup(backup.file_name, close, who && isOwn(backup.file_name, who.prefix) ? chatNames(false, character) : null, () => restoreOne(backup.file_name), ready)
                    .catch(failed)
                    .finally(() => {
                        ready();
                        viewing = false;
                    });
            };
            icon('fa-eye', '보기', view);
            icon('fa-rotate-left', '새 채팅으로 불러오기', async () => {
                const done = await restoreOne(backup.file_name);
                done?.names && close(done.own ? done.names : null);
            });
            icon('fa-trash', '백업 삭제', async () => {
                if (await ask('백업 삭제', `${timeOf(backup.file_name)} 백업을 지웁니다. 되돌릴 수 없습니다.`, '삭제') && await deleteBackup(backup.file_name)) {
                    backups = backups.filter(other => other.file_name !== backup.file_name);
                    // Only its card goes: the whole list may be thousands of them
                    const redrawn = !card.isConnected;
                    card.dataset.stqaGone = '1';
                    card.remove();
                    const left = list.querySelectorAll('.stqa_backup_card').length;
                    if (redrawn || !left) {
                        render();
                    } else {
                        content.querySelector('h3').textContent = `${showAll ? '전체' : who.name} · 총 ${left}`;
                    }
                }
            }, true);
            card.addEventListener('click', view);
            list.append(card);
        }
        list.scrollTop = top;
        if (named.length) {
            fillChatNames(named, character).catch(error => console.error(`[${MODULE}] Backup chat names failed`, error));
        }
    };

    render();
    if (checking) {
        read.then((fresh) => {
            const names = list => list.map(backup => backup.file_name).join();
            const news = names(fresh) !== names(backups);
            backups = fresh.filter(backup => !deletedHere.has(backup.file_name));
            return news;
        }, (error) => {
            console.error(`[${MODULE}] Backups failed`, error);
            closed || toastr.warning('최신 백업을 확인할 수 없어 이전 목록을 표시합니다.', TITLE);
            return false;
        }).then((news) => {
            checking = false;
            if (closed) {
                return;
            }
            // (Nothing new: only the line goes, the cards stay as they are)
            !news && content.querySelector('.stqa_backup_card') ? content.querySelector('.stqa_backup_checking')?.remove() : render();
        });
    }
    await shown;
    // Chat names still being read for the closed window: no more downloads for it
    content.querySelectorAll('.stqa_backup_card').forEach(card => (card.dataset.stqaGone = '1'));
    return restored;
}

/** ST's Backups button (beside the chat search) opens our window instead of its list. */
function onClick(event) {
    if (!isOn('backupView')) {
        return;
    }
    const target = event.target.closest('button, .menu_button');
    // ST's button has no name of its own: the box icon, in the row of the chat search (not by
    // being right before the search: another extension's button may sit between)
    const search = document.getElementById('select_chat_search');
    if (!target?.querySelector(':scope > .fa-box-open') || !search || target.parentElement !== search.parentElement) {
        return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    openBackups().catch(failed);
}

/** Something of the backups did not come (a phone off the network): said, not only noted. */
function failed(error) {
    console.error(`[${MODULE}] Backups failed`, error);
    toastr.error('백업을 불러오지 못했습니다.', TITLE);
}

export function applyBackupView() {
    document.body.classList.toggle('stqa_backup_view_on', isOn('backupView'));
}

export function initBackupView() {
    document.addEventListener('click', onClick, true);
    // Chats renamed or deleted: their names are read anew, not taken from what was remembered
    const { eventSource, eventTypes } = SillyTavern.getContext();
    const forget = () => {
        chatLists.clear();
        try {
            localStorage.removeItem(CHATS_KEY);
        } catch {
            // Read anew all the same
        }
    };
    [eventTypes.CHAT_RENAMED, eventTypes.CHAT_DELETED, eventTypes.CHARACTER_RENAMED].filter(Boolean).forEach(type => eventSource.on(type, forget));
    applyBackupView();
}
