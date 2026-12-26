// Server calls for one character's chat files (the same endpoints ST's own chat manager uses).
import { MODULE } from './settings.js';
import { forgetChat, moveChatTrash, withOwnChatDeletes } from './message-trash.js';
import { forgetLinkedChat, moveLinkedChat } from './prompt-toggle-sets.js';
import { forgetPersonaChat, movePersonaChat } from './persona-tools.js';
import { forgetWorldChat, moveWorldChat } from './world-pick.js';
// Whole module, not names: one ST renames leaves the rest of this extension loading
import * as script from '../../../../script.js';

const JSONL = /\.jsonl$/;

function post(url, body) {
    return fetch(url, {
        method: 'POST',
        headers: SillyTavern.getContext().getRequestHeaders(),
        body: JSON.stringify(body),
    });
}

/** Normalizes both list endpoints to one shape, newest first. */
function normalizeChats(items, { countKey, previewKey }) {
    const { timestampToMoment } = SillyTavern.getContext();
    return items
        .filter(item => item?.file_name)
        .map(item => ({
            name: item.file_name.replace(JSONL, ''),
            size: item.file_size ?? '',
            count: item[countKey] ?? 0,
            preview: item[previewKey] ?? '',
            moment: timestampToMoment(item.last_mes),
        }))
        .sort((a, b) => (b.moment.valueOf() || 0) - (a.moment.valueOf() || 0));
}

/**
 * Without a query the plain list is used: the server reads the files in parallel.
 * The search endpoint reads them one by one, so it is only used for an actual search.
 * @returns {Promise<object[]|null>} null on failure
 */
export async function listChats(avatar, query = '') {
    try {
        const response = query
            ? await post('/api/chats/search', { query, avatar_url: avatar, group_id: null })
            : await post('/api/characters/chats', { avatar_url: avatar });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const data = await response.json();
        if (data?.error) {
            return [];
        }
        const items = Array.isArray(data) ? data : Object.values(data);
        return query
            ? normalizeChats(items, { countKey: 'message_count', previewKey: 'preview_message' })
            : normalizeChats(items, { countKey: 'chat_items', previewKey: 'mes' });
    } catch (error) {
        console.error(`[${MODULE}] Could not load chats`, error);
        return null;
    }
}

/** Saves which chat opens for the character, the same way ST does. */
export async function setActiveChat(character, chatName) {
    character.chat = chatName;
    try {
        const response = await post('/api/characters/merge-attributes', { avatar: character.avatar, chat: chatName });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
    } catch (error) {
        console.warn(`[${MODULE}] Could not persist active chat`, error);
    }
}

/** @returns {Promise<string>} The final (possibly sanitized) name */
export async function renameChat(character, oldName, newName) {
    const response = await post('/api/chats/rename', {
        is_group: false,
        avatar_url: character.avatar,
        original_file: `${oldName}.jsonl`,
        renamed_file: `${newName}.jsonl`,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error) {
        throw new Error('Rename failed');
    }
    const finalName = data.sanitizedFileName || newName;
    if (character.chat === oldName) {
        await setActiveChat(character, finalName);
    }
    const { eventSource, eventTypes } = SillyTavern.getContext();
    await eventSource.emit(eventTypes.CHAT_RENAMED, {
        avatarId: character.avatar,
        groupId: null,
        oldFileName: `${oldName}.jsonl`,
        newFileName: `${finalName}.jsonl`,
    });
    return finalName;
}

/** Whether the chat is the one open now. */
export function isOpenChat(character, name) {
    const context = SillyTavern.getContext();
    return !context.groupId && context.characters[context.characterId]?.avatar === character.avatar && context.getCurrentChatId() === name;
}

/** A chat's lines (its header first), as its file has them. */
async function readChat(character, name) {
    const response = await post('/api/chats/get', { ch_name: character.name, file_name: name, avatar_url: character.avatar });
    if (!response.ok) {
        throw new Error(`Reading failed: ${response.status}`);
    }
    const lines = await response.json();
    return Array.isArray(lines) ? lines : [];
}

/**
 * Names no chat of the character has yet: `free(name)` gives the name, or it with (2), (3)...;
 * `take(name)` notes one used since; `none`: it has no chats. Null when they couldn't be read
 * (nothing may be written then: a name thought free could be a chat that is there).
 */
export async function chatNamesOf(character) {
    const listed = await post('/api/characters/chats', { avatar_url: character.avatar, simple: true }).catch(() => null);
    const list = listed?.ok ? await listed.json().catch(() => null) : null;
    if (!list || typeof list !== 'object') {
        return null;
    }
    // ST answers { error } for a character with no chats, but also when reading the list failed:
    // then each name is asked about before it is written (a chat by that name may be there)
    const unsure = Boolean(list.error);
    const names = unsure ? [] : Object.values(list).map(item => String(item?.file_name ?? '').replace(JSONL, ''));
    // Compared without case: a file system may take two such names as one file
    const taken = new Set(names.map(name => name.toLowerCase()));
    return {
        none: !taken.size,
        take: name => taken.add(name.toLowerCase()),
        async free(base) {
            let name = base;
            for (let n = 2; taken.has(name.toLowerCase()) || (unsure && (await readChat(character, name)).length > 0); n++) {
                taken.add(name.toLowerCase());
                name = `${base} (${n})`;
            }
            return name;
        },
    };
}

/**
 * A chat moved to another character: written there (under a name free there), read back, and only
 * then deleted here. What this extension noted of it goes along. Throws when it wasn't copied;
 * `gone`: whether it could be deleted here.
 */
export async function moveChat(character, name, target) {
    // (The open one: what is on the screen, not what was last saved)
    const open = isOpenChat(character, name);
    open && await SillyTavern.getContext().saveChat();
    const lines = await readChat(character, name);
    if (open && isOpenChat(character, name)) {
        // (ST doesn't say when a save failed: the file must hold what is on the screen)
        const { chat } = SillyTavern.getContext();
        if (lines.length !== chat.length + 1 || chat.some((message, index) => message.mes !== lines[index + 1]?.mes)) {
            throw new Error('The open chat was not saved');
        }
    }
    const names = lines.length ? await chatNamesOf(target) : null;
    if (!names) {
        throw new Error(lines.length ? 'The chat names could not be read' : 'Empty chat');
    }
    const newName = await names.free(name);
    if (lines[0].character_name !== undefined) {
        lines[0].character_name = target.name;
    }
    const saved = await post('/api/chats/save', { ch_name: target.name, file_name: newName, chat: lines, avatar_url: target.avatar });
    if (!saved.ok) {
        throw new Error(`Saving failed: ${saved.status}`);
    }
    const copy = await readChat(target, newName);
    if (copy.length !== lines.length || JSON.stringify(copy.at(-1)) !== JSON.stringify(lines.at(-1))) {
        throw new Error('The copy is not the same');
    }
    // The first chat of the character: the one it opens with
    names.none && await setActiveChat(target, newName);
    try {
        await deleteChat(character, name, { moved: true });
    } catch (error) {
        console.error(`[${MODULE}] The moved chat was not deleted`, error);
        return { name: newName, gone: false };
    }
    moveChatTrash(character.avatar, name, target.avatar, newName);
    moveLinkedChat(character.avatar, name, target.avatar, newName);
    movePersonaChat(character.avatar, name, target.avatar, newName);
    moveWorldChat(character.avatar, name, target.avatar, newName);
    return { name: newName, gone: true };
}

/**
 * Deletes a chat; if it was the one that opens by default, the newest remaining chat takes over
 * (and is opened, if it was open). `moved`: what was noted of it is kept for its new place.
 */
export async function deleteChat(character, name, { moved = false } = {}) {
    const wasOpen = isOpenChat(character, name);
    const response = await post('/api/chats/delete', { chatfile: `${name}.jsonl`, avatar_url: character.avatar });
    if (!response.ok) {
        throw new Error('Delete failed');
    }
    if (wasOpen && typeof script.replaceCurrentChat === 'function') {
        // (As ST does when the open chat is deleted)
        SillyTavern.getContext().updateChatMetadata({}, true);
        await script.replaceCurrentChat();
    } else if (character.chat === name) {
        const remaining = await listChats(character.avatar);
        const { humanizedDateTime } = SillyTavern.getContext();
        await setActiveChat(character, remaining?.[0]?.name ?? `${character.name} - ${humanizedDateTime()}`);
    }
    if (!moved) {
        // Its trash goes with it (this character's: ST's notice says only the chat's name)
        forgetChat('c', character.avatar, name).catch(error => console.error(`[${MODULE}] Trash cleanup failed`, error));
        forgetLinkedChat(character.avatar, name);
        // (So do what the persona list and the world list noted of it: their own watchers skip a
        // deletion made here, which may be of another character's chat than the open one)
        forgetPersonaChat(character.avatar, name);
        forgetWorldChat(character.avatar, name);
    }
    const { eventSource, eventTypes } = SillyTavern.getContext();
    await withOwnChatDeletes(() => eventSource.emit(eventTypes.CHAT_DELETED, name));
}

/** @param {'jsonl'|'txt'} format */
export async function exportChat(character, name, format) {
    const fileName = `${name}.${format}`;
    const response = await post('/api/chats/export', {
        is_group: false,
        avatar_url: character.avatar,
        file: `${name}.jsonl`,
        exportfilename: fileName,
        format,
    });
    const data = await response.json();
    if (!response.ok) {
        throw new Error(data?.message || 'Export failed');
    }
    const blob = new Blob([data.result], { type: format === 'txt' ? 'text/plain' : 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** @returns {Promise<string[]>} Names of the imported chats */
export async function importChats(character, files) {
    const { getRequestHeaders, name1 } = SillyTavern.getContext();
    const imported = [];
    for (const file of files) {
        const format = file.name.match(/\.(\w+)$/)?.[1]?.toLowerCase();
        if (!['json', 'jsonl'].includes(format)) {
            toastr.warning(`${file.name}: JSON / JSONL 파일만 됩니다.`, '편의성 모음');
            continue;
        }
        const form = new FormData();
        form.set('avatar', file);
        form.set('file_type', format);
        form.set('avatar_url', character.avatar);
        form.set('character_name', character.name);
        form.set('user_name', name1);
        const response = await fetch('/api/chats/import', {
            method: 'POST',
            body: form,
            headers: getRequestHeaders({ omitContentType: true }),
            cache: 'no-cache',
        });
        if (response.ok) {
            const data = await response.json();
            imported.push(...(data?.fileNames ?? []).map(fileName => fileName.replace(JSONL, '')));
        } else {
            toastr.warning(`${file.name}: 불러오지 못했습니다.`, '편의성 모음');
        }
    }
    return imported;
}
