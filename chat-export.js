// "전체 내보내기" / "전체 불러오기" in the chat list (Chat History) window: every chat of the
// character in one zip file, each chat as the .jsonl ST itself saves; and such a zip (or .jsonl
// files) put back into the character under the chats' own names.
import { MODULE, isOn } from './settings.js';
import { chatNamesOf } from './chat-api.js';

const TITLE = '편의성 모음';
const BUTTON_ID = 'stqa_export_all_chats';
const IMPORT_ID = 'stqa_import_all_chats';

// CRC-32 table for the zip format
const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
        }
        table[n] = c >>> 0;
    }
    return table;
})();

function crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (const byte of bytes) {
        crc = CRC_TABLE[(crc ^ byte) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
}

/** A zip of the files as they are (stored, not compressed), names in UTF-8. */
function makeZip(files) {
    const encoder = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    const now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const { name, data } of files) {
        const nameBytes = encoder.encode(name);
        const crc = crc32(data);
        const local = new DataView(new ArrayBuffer(30));
        local.setUint32(0, 0x04034B50, true);
        local.setUint16(4, 20, true);
        local.setUint16(6, 0x0800, true); // UTF-8 names
        local.setUint16(10, time, true);
        local.setUint16(12, date, true);
        local.setUint32(14, crc, true);
        local.setUint32(18, data.length, true);
        local.setUint32(22, data.length, true);
        local.setUint16(26, nameBytes.length, true);
        parts.push(local, nameBytes, data);
        const entry = new DataView(new ArrayBuffer(46));
        entry.setUint32(0, 0x02014B50, true);
        entry.setUint16(4, 20, true);
        entry.setUint16(6, 20, true);
        entry.setUint16(8, 0x0800, true);
        entry.setUint16(12, time, true);
        entry.setUint16(14, date, true);
        entry.setUint32(16, crc, true);
        entry.setUint32(20, data.length, true);
        entry.setUint32(24, data.length, true);
        entry.setUint16(28, nameBytes.length, true);
        entry.setUint32(42, offset, true);
        central.push(entry, nameBytes);
        offset += 30 + nameBytes.length + data.length;
    }
    const centralSize = central.reduce((sum, part) => sum + part.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054B50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end], { type: 'application/zip' });
}

// (Control characters too: the server drops them, and the name left could be a chat that is there)
const safeName = name => name.replace(/[\\/:*?"<>|\u0000-\u001f\u0080-\u009f]/g, '_').trim() || 'chat';

/** The character open now (not a group), or none. */
function openCharacter() {
    const context = SillyTavern.getContext();
    return context.groupId ? null : context.characters[context.characterId];
}

let exporting = false;

/** Every chat of the character (the open one by default), or those named, in one zip file, downloaded. */
export async function exportAllChats(character = openCharacter(), only = null) {
    // (A second tap while the chats are being read: not gathered and downloaded twice)
    if (exporting) {
        return;
    }
    exporting = true;
    try {
        await exportEvery(character, only);
    } finally {
        exporting = false;
    }
}

/** The names of all the character's chats, or null (said). */
async function listNames(character, headers) {
    // (Only the names: each chat is read in full afterwards)
    const listed = await fetch('/api/characters/chats', { method: 'POST', headers, body: JSON.stringify({ avatar_url: character.avatar, simple: true }) });
    if (!listed.ok) {
        toastr.error('채팅 목록을 읽지 못했습니다.', TITLE);
        return null;
    }
    return Object.values(await listed.json()).map(item => item?.file_name).filter(Boolean).map(name => String(name).replace(/\.jsonl$/, ''));
}

async function exportEvery(character, only) {
    const context = SillyTavern.getContext();
    if (!character) {
        toastr.info('캐릭터 채팅에서만 쓸 수 있습니다.', TITLE);
        return;
    }
    const headers = context.getRequestHeaders();
    const names = only ?? await listNames(character, headers);
    if (!names) {
        return;
    }
    if (!names.length) {
        toastr.info('내보낼 채팅이 없습니다.', TITLE);
        return;
    }
    const encoder = new TextEncoder();
    const collected = new Map();
    let pending = [...new Set(names)];
    const total = pending.length;
    const { Popup, POPUP_TYPE, POPUP_RESULT } = context;
    while (pending.length) {
        const controller = new AbortController();
        const toast = toastr.info(`채팅 ${total}개 읽는 중… 누르면 중단합니다.`, TITLE,
            { timeOut: 0, extendedTimeOut: 0, onclick: () => controller.abort() });
        let next = 0;
        let finished = 0;
        const worker = async () => {
            while (next < pending.length && !controller.signal.aborted) {
                const name = pending[next++];
                try {
                    const response = await fetch('/api/chats/get', {
                        method: 'POST', headers, signal: controller.signal,
                        body: JSON.stringify({ ch_name: character.name, file_name: name, avatar_url: character.avatar }),
                    });
                    const lines = response.ok ? await response.json() : null;
                    if (Array.isArray(lines) && lines.length) {
                        collected.set(name, { name: `${safeName(name)}.jsonl`, data: encoder.encode(lines.map(line => JSON.stringify(line)).join('\n')) });
                    }
                } catch (error) {
                    if (controller.signal.aborted) return;
                    console.warn(`[${MODULE}] Chat export read failed`, error);
                }
                finished++;
                toast?.find?.('.toast-message')?.text(`채팅 읽는 중 ${finished}/${pending.length} · 누르면 중단합니다.`);
            }
        };
        try {
            await Promise.all([worker(), worker()]);
        } finally {
            toastr.clear(toast);
        }
        pending = pending.filter(name => !collected.has(name));
        if (!pending.length) break;
        const box = document.createElement('div');
        box.className = 'stqa_review';
        box.innerHTML = '<h3></h3><strong></strong><div></div>';
        box.children[0].textContent = controller.signal.aborted ? '내보내기를 중단했습니다.' : '일부 채팅을 읽지 못했습니다.';
        box.children[1].textContent = `전체 ${total}개 중 ${collected.size}개 완료 · 남은 채팅 ${pending.length}개`;
        box.children[2].textContent = pending.join('\n');
        const choice = await new Popup(box, POPUP_TYPE.CONFIRM, '', {
            okButton: '남은 채팅만 다시 읽기', cancelButton: '취소',
            customButtons: collected.size ? [`읽은 ${collected.size}개만 내보내기`] : [],
        }).show();
        if (choice === POPUP_RESULT.CUSTOM1 && collected.size) break;
        if (choice !== POPUP_RESULT.AFFIRMATIVE) return;
    }
    const files = [...new Set(names)].filter(name => collected.has(name)).map(name => collected.get(name));
    const failed = total - files.length;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(makeZip(files));
    link.download = `${safeName(character.name)} 채팅 ${failed ? `일부 ${files.length}개` : only ? `${files.length}개` : '전체'}.zip`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    failed ? toastr.warning(`채팅 ${total}개 중 ${files.length}개를 내보냈습니다. ${failed}개는 제외했습니다.`, TITLE) : toastr.success(`채팅 ${files.length}개를 내보냈습니다.`, TITLE);
}

/** The .jsonl files in a zip (stored or deflated, as zip tools make them). */
async function readZip(buffer) {
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    // The end record is in the last 64 KB (after an optional comment)
    let end = -1;
    for (let at = buffer.byteLength - 22; at >= Math.max(0, buffer.byteLength - 65557); at--) {
        if (view.getUint32(at, true) === 0x06054B50) {
            end = at;
            break;
        }
    }
    if (end < 0) {
        throw new Error('Not a zip file');
    }
    const decoder = new TextDecoder();
    const files = [];
    let at = view.getUint32(end + 16, true);
    for (let i = 0; i < view.getUint16(end + 10, true); i++) {
        const method = view.getUint16(at + 10, true);
        const size = view.getUint32(at + 20, true);
        const nameLength = view.getUint16(at + 28, true);
        const extraLength = view.getUint16(at + 30, true);
        const commentLength = view.getUint16(at + 32, true);
        const local = view.getUint32(at + 42, true);
        const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
        at += 46 + nameLength + extraLength + commentLength;
        // (A Mac's zip holds a "._name" beside each file, under __MACOSX: not chats)
        const baseName = name.split(/[\\/]/).pop();
        if (!/\.jsonl$/i.test(name) || (method !== 0 && method !== 8) || baseName.startsWith('._') || /(^|[\\/])__MACOSX[\\/]/.test(name)) {
            continue;
        }
        const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
        const raw = bytes.subarray(start, start + size);
        const data = method === 0 ? raw : new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
        files.push({ name: baseName, text: decoder.decode(data) });
    }
    return files;
}

/**
 * Chats from a zip made by 전체 내보내기 (or any zip of .jsonl) or .jsonl files, saved to the
 * character (the open one by default) under their own names; a name already there gets (2).
 * Chats already there are never written to. Returns the names saved.
 */
export async function importChatFiles(picked, character = openCharacter()) {
    const context = SillyTavern.getContext();
    if (!character) {
        toastr.info('캐릭터 채팅에서만 쓸 수 있습니다.', TITLE);
        return [];
    }
    const chats = [];
    // A file that can't be read (a broken zip) doesn't stop the others picked with it
    let unread = 0;
    for (const file of picked) {
        try {
            if (/\.zip$/i.test(file.name)) {
                chats.push(...await readZip(await file.arrayBuffer()));
            } else if (/\.jsonl$/i.test(file.name)) {
                chats.push({ name: file.name, text: await file.text() });
            }
        } catch (error) {
            console.error(`[${TITLE}] Reading ${file.name} failed`, error);
            unread++;
        }
    }
    if (!chats.length) {
        unread ? toastr.error('파일을 읽지 못했습니다.', TITLE) : toastr.info('불러올 채팅(.jsonl)이 없습니다.', TITLE);
        return [];
    }
    const headers = context.getRequestHeaders();
    // The chats already there are never written to. Not known: nothing is brought in
    const names = await chatNamesOf(character);
    if (!names) {
        toastr.error('기존 채팅 목록을 확인할 수 없어 가져오기를 중단했습니다. 잠시 후 다시 시도해 주세요.', TITLE);
        return [];
    }
    const saved = [];
    let failed = unread;
    for (const { name, text } of chats) {
        try {
            const lines = text.split('\n').filter(line => line.trim()).map(line => JSON.parse(line));
            // ST chats start with a header line (user_name / character_name / chat_metadata)
            if (!lines.length || !(lines[0].chat_metadata !== undefined || lines[0].user_name !== undefined)) {
                throw new Error('Not an ST chat');
            }
            // A header with no messages is no chat to bring in (and the empty-save guard stops it)
            if (lines.length < 2) {
                throw new Error('Empty chat');
            }
            const base = safeName(name.replace(/\.jsonl$/i, ''));
            const fileName = await names.free(base);
            // Beside a chat of the same name (most likely the one it was exported from): a mark of
            // its own, as ST gives a branch, so the two aren't taken for one chat
            if (fileName !== base && lines[0].chat_metadata?.integrity && typeof context.uuidv4 === 'function') {
                lines[0].chat_metadata.integrity = context.uuidv4();
            }
            const response = await fetch('/api/chats/save', { method: 'POST', headers, body: JSON.stringify({ ch_name: character.name, file_name: fileName, chat: lines, avatar_url: character.avatar }) });
            if (!response.ok) {
                throw new Error(`Saving failed: ${response.status}`);
            }
            names.take(fileName);
            saved.push(fileName);
        } catch (error) {
            console.error(`[${TITLE}] Importing ${name} failed`, error);
            failed++;
        }
    }
    failed ? toastr.warning(`${saved.length}개를 불러왔고, ${failed}개는 불러오지 못했습니다.`, TITLE) : toastr.success(`채팅 ${saved.length}개를 불러왔습니다.`, TITLE);
    return saved;
}

export function applyChatExport() {
    document.body.classList.toggle('stqa_chat_export_on', isOn('chatExportAll'));
}

/** A button built like the header's own (✚ New Chat...), icon only: phones have no room for words. */
function headerButton(id, icon, title, onClick) {
    const button = document.createElement('div');
    button.id = id;
    button.className = 'stqa_chat_io menu_button menu_button_icon';
    button.title = title;
    // The invisible character gives it a line of text, so it is as tall as the worded buttons
    button.innerHTML = `<i class="fa-solid ${icon}"></i>&#8203;`;
    button.addEventListener('click', onClick);
    return button;
}

export function initChatExport() {
    const anchor = document.getElementById('chat_import_button');
    // (Icon only: what it is, said on holding or hovering)
    anchor && !anchor.title && (anchor.title = '채팅 가져오기');
    if (anchor && !document.getElementById(BUTTON_ID)) {
        const picker = document.createElement('input');
        picker.type = 'file';
        picker.accept = '.zip,.jsonl';
        picker.multiple = true;
        picker.hidden = true;
        picker.addEventListener('change', () => {
            const files = [...picker.files];
            picker.value = '';
            importChatFiles(files).then((saved) => {
                // ST's chat list shows them once opened again (as ST's own ✎ does)
                const now = SillyTavern.getContext();
                // (With nothing open, ST would open its assistant instead of a list)
                if (saved.length && (now.characterId !== undefined || now.groupId) && document.getElementById('shadow_select_chat_popup')?.offsetParent) {
                    $('#option_select_chat').trigger('click');
                    $('#options').hide();
                }
            }).catch((error) => {
                console.error(`[${TITLE}] Importing chats failed`, error);
                toastr.error('불러오지 못했습니다.', TITLE);
            });
        });
        const exporter = headerButton(BUTTON_ID, 'fa-file-zipper', '전체 내보내기: 이 캐릭터의 채팅을 모두 zip 파일 하나로 내려받습니다', () => exportAllChats(openCharacter()).catch((error) => {
            console.error(`[${TITLE}] Exporting chats failed`, error);
            toastr.error('내보내지 못했습니다.', TITLE);
        }));
        const importer = headerButton(IMPORT_ID, 'fa-folder-open', '전체 불러오기: 전체 내보내기로 받은 zip 파일(또는 .jsonl 여러 개)을 이 캐릭터에 불러옵니다', () => picker.click());
        // Right after Import Chat, each an item of the header's own: a theme that arranges its buttons takes them along
        anchor.after(exporter, importer, picker);
    }
    applyChatExport();
}
