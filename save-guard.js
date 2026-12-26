// Guards chats against being saved over by what is not them.
//
// 1. While a chat is being opened, ST briefly holds an empty chat with no integrity mark; a save
//    fired in that moment (by ST's delayed save or by any extension) reaches the server, which
//    only checks integrity when the save carries a mark, and the chat file is replaced by an
//    empty one. Such saves (no messages, no mark) are stopped; a chat emptied on purpose still
//    carries its mark and saves as usual.
// 2. A chat the server did not give (the phone off the network for a moment, the server busy)
//    is taken by ST for a new one: it puts the first message in and saves that over the file,
//    under the same mark when the chat was only being read again. From then on nothing is saved
//    to that chat until the server has given it (the chat opened again).
import { MODULE, getSettings } from './settings.js';
import { backupStart, noteOpenedChat } from './backup-view.js';
import { noteSaved } from './backup-list.js';

const TITLE = '편의성 모음';
const SAVE_PATHS = ['/api/chats/save', '/api/chats/group/save'];
const GET_PATHS = ['/api/chats/get', '/api/chats/group/get'];
// Only small requests are looked into for an empty chat: an empty chat is tiny, real chats are not parsed
const MAX_LOOK = 200_000;
// (Compressed: an empty chat's is a few hundred bytes; a real chat's is not unpacked on every save)
const MAX_LOOK_PACKED = 4_000;
// The warning again at most this often (ST saves a chat every few moments)
const WARN_EVERY = 8000;

// Chats the server did not give when ST asked for them to show: 'c|avatar|chat' or 'g|chat id'
const unread = new Set();
let warnedAt = 0;

function pathOf(input) {
    const url = typeof input === 'string' ? input : input?.url;
    if (!url) {
        return '';
    }
    try {
        return new URL(url, location.href).pathname;
    } catch {
        return '';
    }
}

const stripJsonl = name => String(name ?? '').replace(/\.jsonl$/i, '');

/** Which chat a request to read or save one is about ('' when it doesn't say). */
function chatKey(path, body) {
    if (path.includes('/group/')) {
        return body?.id ? `g|${body.id}` : '';
    }
    return body?.avatar_url && body?.file_name ? `c|${body.avatar_url}|${stripJsonl(body.file_name)}` : '';
}

/** The chat ST has open now, named as chatKey names one. */
function openKey() {
    const context = SillyTavern.getContext();
    if (context.groupId) {
        const group = context.groups?.find(one => String(one.id) === String(context.groupId));
        return group?.chat_id ? `g|${group.chat_id}` : '';
    }
    const character = context.characters?.[context.characterId];
    return character?.avatar && character.chat ? `c|${character.avatar}|${stripJsonl(character.chat)}` : '';
}

function parse(text) {
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

/** A request's body as text: as it is, or unpacked (ST may send it gzipped). Null: not readable. */
async function bodyText(init, most = Infinity) {
    const body = init?.body;
    if (typeof body === 'string') {
        return body;
    }
    const packed = new Headers(init?.headers ?? {}).get('Content-Encoding') === 'gzip';
    if (!packed || !(body instanceof Uint8Array) || body.byteLength > most || typeof DecompressionStream !== 'function') {
        return null;
    }
    return new Response(new Blob([body]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

/** The header line only (no messages), without an integrity mark, not a forced overwrite. */
function isEmptyUnmarked(body) {
    const chat = body?.chat;
    return Array.isArray(chat) && chat.length <= 1 && !chat[0]?.chat_metadata?.integrity && !body.force;
}

const pretendSaved = () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });

function warnUnread() {
    if (Date.now() - warnedAt > WARN_EVERY) {
        warnedAt = Date.now();
        toastr.warning('이 채팅을 서버에서 읽지 못했습니다. 지금 보이는 내용이 원래 채팅을 덮어쓰지 않도록 저장을 막았습니다. 채팅을 다시 열어 주세요.', TITLE, { timeOut: 12000, extendedTimeOut: 6000 });
    }
}

/** Whether ST is reading the chat of this key to show it: its open chat, holding no message yet. */
function loadingNow(key) {
    try {
        return key === openKey() && SillyTavern.getContext().chat.length === 0;
    } catch {
        // Not known which chat is open
        return false;
    }
}

function note(key) {
    unread.add(key);
    console.warn(`[${MODULE}] The chat could not be read: nothing is saved over it until it is (${key})`);
}

/**
 * A chat asked for: noted when the server did not give it to ST showing it (another part of the
 * page looking into a chat that is open and read is not that). No longer noted once ST itself has
 * it whole: a read by something else, while ST still holds the first message in the chat's
 * place, gives ST nothing.
 */
/**
 * Whether an answer came to its end and starts as a chat does ([ or {). Read as it comes, not
 * made into one long text first (a long chat is tens of megabytes).
 */
async function cameWhole(copy) {
    if (!copy.body) {
        return /^\s*[[{]/.test(await copy.text());
    }
    const reader = copy.body.getReader();
    // Spaces, line breaks and the byte order mark before it
    const blank = new Set([0x20, 0x09, 0x0A, 0x0D, 0xEF, 0xBB, 0xBF]);
    let first = null;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) {
            return first === 0x5B || first === 0x7B;
        }
        for (let i = 0; first === null && i < value.length; i++) {
            blank.has(value[i]) || (first = value[i]);
        }
    }
}

function watchRead(key, request) {
    return request.then(async (response) => {
        const loading = loadingNow(key);
        if (loading) {
            try {
                noteOpenedChat();
            } catch {
                // Only the list of backups may lack some
            }
        }
        if (!response.ok) {
            loading && note(key);
            return response;
        }
        if (!loading) {
            // (Not ST's own reading. The note stays while ST shows this chat with something in it)
            let standIn = false;
            try {
                standIn = key === openKey();
            } catch {
                // Not known: no longer noted, as before
            }
            standIn || unread.delete(key);
            return response;
        }
        // Answered, but the chat itself may break off on its way (a long chat, a phone's network):
        // ST then takes it for a new chat all the same. Looked at before ST gets it
        let whole = false;
        try {
            whole = await cameWhole(response.clone());
        } catch {
            // It did not come whole
        }
        whole ? unread.delete(key) : note(key);
        return response;
    }, (error) => {
        loadingNow(key) && note(key);
        throw error;
    });
}

/** The open character's card asked for whole (a server that sends cards in part) and not come: ST goes on as if its chat were new. */
function watchCard(avatar, request) {
    return request.catch((error) => {
        try {
            const context = SillyTavern.getContext();
            const key = openKey();
            avatar && key && context.chat.length === 0 && context.characters?.[context.characterId]?.avatar === avatar && note(key);
        } catch {
            // Not known which chat is open: nothing is noted
        }
        throw error;
    });
}

/** Whether the chat ST has open is one noted as not read (only then is a whole chat's save looked into). */
function openUnread() {
    try {
        return unread.size > 0 && unread.has(openKey());
    } catch {
        return false;
    }
}

/** Whether a save is one to stop: [stop, why]. */
function judge(path, body) {
    if (!body) {
        return null;
    }
    if (unread.size && unread.has(chatKey(path, body))) {
        return 'unread';
    }
    return isEmptyUnmarked(body) ? 'empty' : null;
}

/** ST's own save of the open chat, gone through: noted, so the backup ST makes of it can be found by its name. */
function watchSave(send) {
    let key = '';
    let messages = 0;
    try {
        key = openKey();
        messages = SillyTavern.getContext().chat.length;
    } catch {
        // Not known which chat is open: not noted
    }
    const request = send();
    key && request.then((response) => {
        const at = Date.parse(response.headers.get('Date') ?? '');
        response.ok && Number.isFinite(at) && noteSaved(backupStart(key), messages, at);
    }).catch(() => {});
    return request;
}

function stopped(why, input) {
    if (why === 'unread') {
        console.warn(`[${MODULE}] Blocked a save over a chat the server had not given`, input);
        warnUnread();
    } else {
        console.warn(`[${MODULE}] Blocked saving an empty, unmarked chat over a chat file (a chat was being opened)`, input);
        toastr.warning('기존 대화가 지워지지 않도록 빈 채팅의 저장을 막았습니다.', TITLE);
    }
    return pretendSaved();
}

export function initSaveGuard() {
    const original = window.fetch;
    window.fetch = function (input, init) {
        const send = () => original.apply(this, arguments);
        try {
            const path = getSettings().enabled !== false && String(init?.method).toUpperCase() === 'POST' ? pathOf(input) : '';
            if (path === '/api/characters/get' && typeof init.body === 'string') {
                return watchCard(parse(init.body)?.avatar_url, send());
            }
            if (GET_PATHS.includes(path) && typeof init.body === 'string') {
                const key = chatKey(path, parse(init.body));
                return key ? watchRead(key, send()) : send();
            }
            if (SAVE_PATHS.includes(path)) {
                const body = init.body;
                const deep = openUnread();
                if (typeof body === 'string') {
                    // (A real chat's text is looked into only while the open chat is noted as not read)
                    const why = deep || body.length <= MAX_LOOK ? judge(path, parse(body)) : null;
                    return why ? Promise.resolve(stopped(why, input)) : watchSave(send);
                }
                // Packed: unpacked first, a real chat's only while the open chat is noted as not read
                if (body instanceof Uint8Array && (deep || body.byteLength <= MAX_LOOK_PACKED)) {
                    return bodyText(init, deep ? Infinity : MAX_LOOK_PACKED).then(text => judge(path, parse(text ?? '')), () => null)
                        .then(why => (why ? stopped(why, input) : watchSave(send)));
                }
                return watchSave(send);
            }
        } catch {
            // Anything unexpected: the request goes on as it was
        }
        return send();
    };
}
