// World info, easier to pick. The editor's dropdown opens a window instead of the browser's
// long list: a search box, every world or only the ones starred (즐겨찾기), in ST's order or the
// ones looked at lately first, and under each name the characters it is linked to as small round
// avatars. Tapping an avatar goes to that character (or, for a world bound to a chat, to that
// chat). Chats are known once they were opened with the feature on: ST keeps a chat's world
// inside the chat's own file, so there is no list of them to read.
import { MODULE, getSettings, isOn } from './settings.js';
import { isGenerating } from './util.js';
import { ownChatDelete } from './message-trash.js';

const TITLE = '편의성 모음';
const SELECT = '#world_editor_select';
// Worlds remembered as looked at lately
const RECENT_MAX = 40;
const ON_CLASS = 'stqa_world_pick_on';
const MAX_AVATARS = 8;

let wi = null;
try {
    wi = await import('../../../world-info.js');
} catch (error) {
    console.warn(`[${MODULE}] World info not available; its picker is off`, error);
}

const worldNames = () => (Array.isArray(wi?.world_names) ? wi.world_names : []);
const favorites = () => (Array.isArray(getSettings().worldFavorites) ? getSettings().worldFavorites : (getSettings().worldFavorites = []));
// Chats bound to a world, as they were seen: { world: [{ avatar, chat }] }
const chatIndex = () => (getSettings().worldChats ??= {});
const save = () => SillyTavern.getContext().saveSettingsDebounced();

/** Every world's characters: Map(world → [{ avatar, name, chat? }]), a character once per world. */
function linksByWorld() {
    const context = SillyTavern.getContext();
    const links = new Map();
    const add = (world, entry) => {
        if (!world) {
            return;
        }
        const list = links.get(world) ?? links.set(world, []).get(world);
        list.some(other => other.avatar === entry.avatar && other.chat === entry.chat) || list.push(entry);
    };
    // A character's extra books are kept under its file name without the extension
    const extra = new Map((wi?.world_info?.charLore ?? []).map(entry => [entry.name, entry.extraBooks ?? []]));
    const known = new Map();
    for (const character of context.characters ?? []) {
        if (!character?.avatar) {
            continue;
        }
        known.set(character.avatar, character.name);
        const entry = { avatar: character.avatar, name: character.name };
        add(character.data?.extensions?.world, entry);
        for (const world of extra.get(character.avatar.replace(/\.[^.]+$/, '')) ?? []) {
            add(world, entry);
        }
    }
    // Chats bound to a world (of characters still there)
    for (const [world, chats] of Object.entries(chatIndex())) {
        for (const { avatar, chat } of chats) {
            known.has(avatar) && add(world, { avatar, name: known.get(avatar), chat });
        }
    }
    return links;
}

/** The Extensions-style drawer of world info closes (the chat is about to change under it). */
function closeWorldDrawer() {
    const drawer = document.querySelector('#WI-SP-button .drawer-content');
    if (drawer?.classList.contains('openDrawer') && !drawer.classList.contains('pinnedOpen')) {
        document.querySelector('#WI-SP-button .drawer-toggle')?.click();
    }
}

/** Goes to a linked character (its latest chat), or to the chat a world is bound to. */
async function goTo(entry, close) {
    const context = SillyTavern.getContext();
    const index = context.characters.findIndex(character => character.avatar === entry.avatar);
    if (index === -1) {
        toastr.warning('캐릭터를 찾지 못했습니다.', TITLE);
        return;
    }
    if (isGenerating()) {
        toastr.info('답변을 만드는 중에는 이동할 수 없습니다.', TITLE);
        return;
    }
    // A chat noted here may be gone since (deleted on another device, or with this feature off):
    // opened by its name, ST would make a new chat under it. Not known to be there: not gone to
    if (entry.chat) {
        const response = await fetch('/api/characters/chats', { method: 'POST', headers: context.getRequestHeaders(), body: JSON.stringify({ avatar_url: entry.avatar, simple: true }) });
        const listed = response.ok ? await response.json() : null;
        if (!Array.isArray(listed)) {
            toastr.warning('채팅 목록을 읽지 못해 이동하지 않았습니다.', TITLE);
            return;
        }
        if (!listed.some(item => String(item?.file_name ?? '').replace(/\.jsonl$/, '') === entry.chat)) {
            toastr.warning('연결된 채팅을 찾을 수 없습니다.', TITLE);
            moveChatNote(entry.avatar, entry.chat, null);
            return;
        }
        if (isGenerating()) {
            return;
        }
    }
    close?.();
    closeWorldDrawer();
    if (String(context.characterId) !== String(index) || context.groupId) {
        await context.selectCharacterById(index);
        // ST may quietly not switch (a chat still saving, a group replying): then no chat of this
        // character is opened over the one open (that would point the open character at it)
        const now = SillyTavern.getContext();
        if (now.groupId || String(now.characterId) !== String(index)) {
            return;
        }
    }
    if (entry.chat && SillyTavern.getContext().getCurrentChatId() !== entry.chat && typeof context.openCharacterChat === 'function') {
        await context.openCharacterChat(entry.chat);
    }
}

/** A world's linked characters as small round avatars (the first few, then +n). `onAsk`: one was tapped. */
function avatarRow(entries, onAsk) {
    const row = document.createElement('div');
    row.className = 'stqa_world_avatars';
    const context = SillyTavern.getContext();
    for (const entry of entries.slice(0, MAX_AVATARS)) {
        const item = document.createElement('span');
        item.className = `stqa_world_avatar${entry.chat ? ' stqa_world_chat' : ''}`;
        item.title = entry.chat ? `${entry.name} · ${entry.chat}` : entry.name;
        const image = document.createElement('img');
        image.loading = 'lazy';
        image.alt = '';
        image.src = context.getThumbnailUrl('avatar', entry.avatar);
        item.append(image);
        // Bound to one chat (not the whole character): marked
        entry.chat && item.insertAdjacentHTML('beforeend', '<i class="fa-solid fa-comment"></i>');
        // Not gone to at once (small, and right under the row's own name: tapped by mistake on a
        // phone, the chat changed): asked under the row first
        item.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            onAsk(entry);
        });
        row.append(item);
    }
    if (entries.length > MAX_AVATARS) {
        const more = document.createElement('span');
        more.className = 'stqa_world_more';
        more.textContent = `+${entries.length - MAX_AVATARS}`;
        row.append(more);
    }
    return row;
}

/** The worlds of what is open: the character's own (a group's members'), its extra books, the chat's. */
function worldsHere() {
    const context = SillyTavern.getContext();
    const extra = new Map((wi?.world_info?.charLore ?? []).map(entry => [entry.name, entry.extraBooks ?? []]));
    const characters = context.groupId
        ? (context.groups?.find(group => String(group.id) === String(context.groupId))?.members ?? []).map(avatar => context.characters.find(character => character.avatar === avatar))
        : [context.characters?.[context.characterId]];
    const found = new Set();
    for (const character of characters) {
        if (character?.avatar) {
            found.add(character.data?.extensions?.world);
            (extra.get(character.avatar.replace(/\.[^.]+$/, '')) ?? []).forEach(world => found.add(world));
        }
    }
    found.add(context.chatMetadata?.world_info);
    return new Set([...found].filter(Boolean));
}

const currentWorld = () => {
    const select = document.querySelector(SELECT);
    const option = select?.selectedOptions[0];
    // By its place in ST's list (ST writes the name into the option as HTML: a name with < or &
    // reads back as other text)
    return option && option.value !== '' ? worldNames()[Number(option.value)] ?? option.textContent.trim() : '';
};

/** Picks a world in the editor the way its dropdown does ('' closes the editor). */
function pick(name) {
    const index = name ? worldNames().indexOf(name) : -1;
    $(SELECT).val(index === -1 ? '' : String(index)).trigger('change');
}

const recent = () => (Array.isArray(getSettings().worldRecent) ? getSettings().worldRecent : (getSettings().worldRecent = []));

/** The world opened in the editor goes to the front of the ones looked at lately. */
function noteOpened() {
    const world = currentWorld();
    if (!world || !isOn('worldPicker') || recent()[0] === world) {
        return;
    }
    getSettings().worldRecent = [world, ...recent().filter(name => name !== world)].slice(0, RECENT_MAX);
    save();
}

const WORLD_SORTS = Object.freeze([
    { value: 'default', label: '기본 순' },
    { value: 'recent', label: '최근 본 순' },
]);

/** The worlds in the order chosen: ST's own, or the ones looked at lately first. */
function ordered(names) {
    if (getSettings().worldSort !== 'recent') {
        return names;
    }
    const rank = new Map(recent().map((name, index) => [name, index]));
    return [...names].sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity));
}

// The window is up (a second tap on the dropdown doesn't open another over it)
let pickerOpen = false;

async function openPicker() {
    if (pickerOpen) {
        return;
    }
    const { Popup, POPUP_TYPE } = SillyTavern.getContext();
    // The open chat may have been bound to a world since it was opened
    noteChatWorld();
    // (Not shown: not gathered)
    const links = getSettings().worldLinksShown === false ? new Map() : linksByWorld();
    const current = currentWorld();
    const here = worldsHere();
    const open = SillyTavern.getContext();
    const hereName = (open.groupId ? open.groups?.find(group => String(group.id) === String(open.groupId))?.name : open.characters?.[open.characterId]?.name) ?? '';
    // Parts shown first, each under a title: the open character's (and chat's), the persona's
    // book, the ones on for every chat. A world in more than one shows in the first.
    const parts = [
        ['fa-link', hereName, here],
        ['fa-user', open.name1 ?? '', new Set([open.powerUserSettings?.persona_description_lorebook].filter(Boolean))],
        ['fa-globe', '전역', new Set(Array.isArray(wi?.selected_world_info) ? wi.selected_world_info : [])],
    ];
    const inParts = new Set(parts.flatMap(([, , names]) => [...names]));
    const root = document.createElement('div');
    root.className = 'stqa_world_pick';
    root.innerHTML = `
        <div class="stqa_world_top">
            <div class="stqa_panel_search"><i class="fa-solid fa-magnifying-glass"></i><input class="text_pole" type="search" placeholder="월드인포 찾기"></div>
        </div>
        <div class="stqa_tabs"><div class="stqa_tab" data-tab="all">전체</div><div class="stqa_tab" data-tab="fav"><i class="fa-solid fa-star"></i> 즐겨찾기</div></div>
        <div class="stqa_world_list"></div>`;
    // The same sort button as the chat lists: an icon over the device's own option list
    const sort = document.createElement('label');
    sort.className = 'stqa_chat_sort stqa_world_sort menu_button menu_button_icon';
    sort.innerHTML = '<i class="fa-solid fa-arrow-down-wide-short"></i>&#8203;';
    const sortSelect = document.createElement('select');
    sortSelect.append(...WORLD_SORTS.map(item => new Option(item.label, item.value)));
    sort.append(sortSelect);
    root.querySelector('.stqa_world_top').append(sort);
    const list = root.querySelector('.stqa_world_list');
    const search = root.querySelector('input');
    let tab = 'all';
    let popup = null;
    const close = () => popup?.complete(null);
    // ST's own dropdown can go back to no world (its x, its first option): with this window in
    // its place, this is the way
    if (current) {
        const none = document.createElement('div');
        none.className = 'stqa_world_none menu_button menu_button_icon fa-solid fa-circle-xmark';
        none.title = '선택 해제';
        none.addEventListener('click', () => {
            pick('');
            close();
        });
        root.querySelector('.stqa_world_top').append(none);
    }
    // The avatar tapped, waiting for a yes: { world, entry }
    let asking = null;
    const render = () => {
        const term = search.value.trim().toLowerCase();
        const stars = new Set(favorites());
        root.querySelectorAll('.stqa_tab').forEach(item => item.classList.toggle('stqa_tab_active', item.dataset.tab === tab));
        // The order in use: ST's own (by name), or the ones looked at lately first
        sortSelect.value = getSettings().worldSort === 'recent' ? 'recent' : 'default';
        sort.title = `정렬: ${WORLD_SORTS.find(item => item.value === sortSelect.value).label}`;
        const shown = ordered(worldNames()).filter(name => (tab === 'all' || stars.has(name)) && (!term || name.toLowerCase().includes(term)));
        const toRow = (name) => {
            const row = document.createElement('div');
            row.className = `stqa_world_row${name === current ? ' stqa_active' : ''}${inParts.has(name) ? ' stqa_world_here' : ''}`;
            row.innerHTML = '<div class="stqa_world_text"><span class="stqa_world_name"></span></div><i class="stqa_world_star fa-star"></i>';
            const star = row.querySelector('.stqa_world_star');
            star.classList.add(stars.has(name) ? 'fa-solid' : 'fa-regular');
            star.classList.toggle('stqa_starred', stars.has(name));
            star.title = '즐겨찾기';
            // Names come from files: set as text
            row.querySelector('.stqa_world_name').textContent = name;
            const entries = getSettings().worldLinksShown === false ? null : links.get(name);
            entries?.length && row.querySelector('.stqa_world_text').append(avatarRow(entries, (entry) => {
                asking = asking?.world === name && asking.entry === entry ? null : { world: name, entry };
                render();
                // (The yes under a row at the foot of the list would be out of sight)
                list.querySelector('.stqa_world_ask')?.scrollIntoView({ block: 'nearest' });
            }));
            if (asking?.world === name && entries?.includes(asking.entry)) {
                // Where it leads (a phone shows no tooltip), and the yes
                const { entry } = asking;
                const ask = document.createElement('div');
                ask.className = 'stqa_world_ask';
                ask.innerHTML = '<span></span><div class="menu_button" data-go="yes"><i class="fa-solid fa-arrow-right"></i>이동</div><div class="menu_button" data-go="no">취소</div>';
                ask.querySelector('span').textContent = entry.chat ? `${entry.name} · ${entry.chat}` : entry.name;
                ask.addEventListener('click', (event) => {
                    event.stopPropagation();
                    const choice = event.target.closest('[data-go]')?.dataset.go;
                    if (choice === 'yes') {
                        goTo(entry, close).catch(error => console.error(`[${MODULE}] Going to a linked character failed`, error));
                    } else if (choice === 'no') {
                        asking = null;
                        render();
                    }
                });
                row.querySelector('.stqa_world_text').append(ask);
            }
            star.addEventListener('click', (event) => {
                event.stopPropagation();
                const kept = favorites().filter(other => other !== name);
                getSettings().worldFavorites = stars.has(name) ? kept : [...kept, name];
                save();
                render();
            });
            row.addEventListener('click', () => {
                pick(name);
                close();
            });
            return row;
        };
        // Rows look the same everywhere: the titles are what sets the parts apart
        const titleRow = (icon, label) => {
            const title = document.createElement('div');
            title.className = `stqa_world_title${icon ? ' stqa_world_here_title' : ''}`;
            title.innerHTML = `${icon ? `<i class="fa-solid ${icon}"></i>` : ''}<span></span>`;
            title.querySelector('span').textContent = label;
            return title;
        };
        const placed = new Set();
        const rows = [];
        for (const [icon, label, names] of parts) {
            const own = shown.filter(name => names.has(name) && !placed.has(name));
            if (own.length) {
                own.forEach(name => placed.add(name));
                rows.push(titleRow(icon, label), ...own.map(toRow));
            }
        }
        const rest = shown.filter(name => !placed.has(name));
        rows.length && rest.length && rows.push(titleRow('', '기타 월드인포'));
        list.replaceChildren(...rows, ...rest.map(toRow));
        if (!shown.length) {
            list.innerHTML = `<div class="stqa_hint">${tab === 'fav' && !term ? '★ 를 눌러 즐겨찾기에 넣으세요.' : '없습니다.'}</div>`;
        }
    };
    root.querySelectorAll('.stqa_tab').forEach(item => item.addEventListener('click', () => {
        tab = item.dataset.tab;
        render();
    }));
    search.addEventListener('input', render);
    sortSelect.addEventListener('change', () => {
        getSettings().worldSort = sortSelect.value;
        save();
        render();
        list.scrollTop = 0;
    });
    render();
    popup = new Popup(root, POPUP_TYPE.TEXT, '', { okButton: '닫기' });
    pickerOpen = true;
    try {
        const shown = popup.show();
        // The world in use comes into view
        // (Among the ones in use here if it is one of them, else where it is further down)
        setTimeout(() => (list.querySelector('.stqa_world_here.stqa_active') ?? list.querySelector('.stqa_active'))?.scrollIntoView({ block: 'center' }));
        await shown;
    } finally {
        pickerOpen = false;
    }
}

/** The chat just opened: which world it is bound to is noted (and a binding gone, forgotten). */
function noteChatWorld() {
    const context = SillyTavern.getContext();
    const chat = context.getCurrentChatId();
    const avatar = context.groupId ? null : context.characters[context.characterId]?.avatar;
    if (!chat || !avatar || !isOn('worldPicker')) {
        return;
    }
    const world = context.chatMetadata?.world_info ?? '';
    const index = chatIndex();
    let changed = false;
    for (const [name, chats] of Object.entries(index)) {
        const kept = chats.filter(entry => !(entry.avatar === avatar && entry.chat === chat) || name === world);
        if (kept.length !== chats.length) {
            kept.length ? (index[name] = kept) : delete index[name];
            changed = true;
        }
    }
    if (world && !index[world]?.some(entry => entry.avatar === avatar && entry.chat === chat)) {
        (index[world] ??= []).push({ avatar, chat });
        changed = true;
    }
    changed && save();
}

/** A chat renamed (`to`) or gone: what was noted of it follows. */
function moveChatNote(avatar, from, to, toAvatar = avatar) {
    const index = chatIndex();
    const same = (name, whose = avatar) => entry => entry.avatar === whose && entry.chat === name;
    let changed = false;
    for (const [world, chats] of Object.entries(index)) {
        if (!Array.isArray(chats) || !chats.some(same(from))) {
            continue;
        }
        const kept = chats.filter(entry => !same(from)(entry));
        // (The renamed chat may have been noted already, as it was opened again)
        to && !kept.some(same(to, toAvatar)) && kept.push({ avatar: toAvatar, chat: to });
        kept.length ? (index[world] = kept) : delete index[world];
        changed = true;
    }
    changed && save();
}

/** A chat this extension deleted (its character known, maybe not the open one): its note goes. */
export function forgetWorldChat(avatar, name) {
    moveChatNote(avatar, String(name ?? '').replace(/\.jsonl$/, ''), null);
}

/** A chat moved to another character: its note goes along. */
export function moveWorldChat(avatar, name, toAvatar, newName) {
    moveChatNote(avatar, name, newName, toAvatar);
}

export function applyWorldPicker() {
    document.body.classList.toggle(ON_CLASS, Boolean(wi) && isOn('worldPicker'));
}

export function initWorldPicker() {
    const select = document.querySelector(SELECT);
    if (!wi || !select) {
        return;
    }
    // The dropdown itself takes no taps while on (CSS): a tap on it, or on the box ST puts in its
    // place on a computer, opens the window
    select.parentElement.addEventListener('click', (event) => {
        if (!isOn('worldPicker')) {
            return;
        }
        const boxes = [select, select.nextElementSibling?.classList.contains('select2') ? select.nextElementSibling : null].filter(Boolean);
        const hit = boxes.some((element) => {
            const box = element.getBoundingClientRect();
            return box.width > 0 && event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
        });
        if (hit) {
            event.preventDefault();
            event.stopPropagation();
            openPicker().catch(error => console.error(`[${MODULE}] World picker failed`, error));
        }
    }, true);
    // ST picks worlds through jQuery, which only its own listeners hear
    $(select).on('change', () => setTimeout(noteOpened));
    const { eventSource, eventTypes } = SillyTavern.getContext();
    eventSource.on(eventTypes.CHAT_CHANGED, noteChatWorld);
    // Notes of chats follow them (renamed, deleted, deleted with their character)
    const stripJsonl = name => String(name ?? '').replace(/\.jsonl$/, '');
    eventTypes.CHAT_RENAMED && eventSource.on(eventTypes.CHAT_RENAMED, ({ avatarId, groupId, oldFileName, newFileName } = {}) => {
        !groupId && avatarId && moveChatNote(avatarId, stripJsonl(oldFileName), stripJsonl(newFileName));
    });
    eventSource.on(eventTypes.CHAT_DELETED, (name) => {
        // (Deleted from the chat list window: maybe another character's chat of the same name)
        if (ownChatDelete()) {
            return;
        }
        const context = SillyTavern.getContext();
        const avatar = context.groupId ? null : context.characters?.[context.characterId]?.avatar;
        avatar && moveChatNote(avatar, stripJsonl(name), null);
    });
    eventTypes.CHARACTER_RENAMED && eventSource.on(eventTypes.CHARACTER_RENAMED, (from, to) => {
        let changed = false;
        for (const chats of Object.values(chatIndex())) {
            for (const entry of Array.isArray(chats) ? chats : []) {
                if (from && to && entry.avatar === from) {
                    entry.avatar = to;
                    changed = true;
                }
            }
        }
        changed && save();
    });
    eventSource.on(eventTypes.CHARACTER_DELETED, (data) => {
        const avatar = data?.character?.avatar;
        const index = chatIndex();
        let changed = false;
        for (const [world, chats] of Object.entries(index)) {
            const kept = Array.isArray(chats) ? chats.filter(entry => entry.avatar !== avatar) : chats;
            if (avatar && kept.length !== chats.length) {
                kept.length ? (index[world] = kept) : delete index[world];
                changed = true;
            }
        }
        changed && save();
    });
    eventSource.on(eventTypes.APP_READY, applyWorldPicker);
    applyWorldPicker();
}
