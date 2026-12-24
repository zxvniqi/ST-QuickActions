// A chat's own picture for its character: the pictures (slots) are kept per character, all its
// chats sharing them, and each chat shows one of them or the card's own. Picked in ST's zoomed picture (a tap on the character's picture in a message): a row
// of small pictures under the big one. The messages themselves are not touched: the picture is
// drawn over the card's by CSS, so switching this off shows the card's again.
import { MODULE, getSettings, isOn } from './settings.js';
import { atStartScreen, isGenerating } from './util.js';

const TITLE = '편의성 모음';
// In the chat's metadata: { shared: true, on: picture ('': the card's own) }. Before the slots were
// shared: { list: [picture, …], on: index (-1: the card's own) }
const KEY = 'stqa_chat_photos';
// One picture, as it was kept before there were slots
const OLD_KEY = 'stqa_chat_photo';
const MAX_SLOTS = 20;
const MAX_SIDE = 768;
const BAR_CLASS = 'stqa_photo_bar';
const ctx = () => SillyTavern.getContext();
const valid = () => !atStartScreen() && !ctx().groupId && ctx().characterId != null && Boolean(ctx().getCurrentChatId());
const isPicture = value => typeof value === 'string'
    && (/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(value) || /^\/?user\/files\/[\w.-]+$/.test(value));

let dispose = null;

const avatarNow = () => ctx().characters[ctx().characterId]?.avatar;

/** The open character's pictures and which one this chat shows (-1: the card's own). */
function stateOf(metadata) {
    const list = (getSettings().photoSlots?.[avatarNow()] ?? []).filter(isPicture);
    return { list, on: list.indexOf(metadata?.[KEY]?.on) };
}

function keepList(avatar, list) {
    const all = (getSettings().photoSlots ??= {});
    list.length ? (all[avatar] = list) : delete all[avatar];
    ctx().saveSettingsDebounced();
}

/** A chat from before the slots were shared: its pictures join the character's, once. */
function shareOld(metadata) {
    const kept = metadata?.[KEY];
    const old = Array.isArray(kept?.list) ? kept : isPicture(metadata?.[OLD_KEY]) ? { list: [metadata[OLD_KEY]], on: 0 } : null;
    const avatar = avatarNow();
    if (!old || kept?.shared || !avatar) {
        return;
    }
    const { list } = stateOf(metadata);
    const added = old.list.filter(picture => isPicture(picture) && !list.includes(picture));
    added.length && keepList(avatar, [...list, ...added]);
    metadata[KEY] = { shared: true, on: old.list[old.on] ?? '' };
    delete metadata[OLD_KEY];
    ctx().saveMetadataDebounced?.();
}

/** The file made small (no side over 768) and put on the server; kept in the chat itself if the server won't take it. */
async function pictureFrom(file) {
    if (!/^image\/(jpeg|webp|png|gif)$/.test(file.type) || file.size > 20 * 1024 * 1024) {
        throw new Error('Not a picture');
    }
    const image = await createImageBitmap(file);
    let data;
    try {
        const factor = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * factor));
        canvas.height = Math.max(1, Math.round(image.height * factor));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        data = canvas.toDataURL('image/webp', 0.86);
    } finally {
        image.close();
    }
    try {
        const name = `stqa-photo-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.webp`;
        const response = await fetch('/api/files/upload', {
            method: 'POST',
            headers: ctx().getRequestHeaders(),
            body: JSON.stringify({ name, data: data.slice(data.indexOf(',') + 1) }),
        });
        const path = response.ok ? (await response.json())?.path : null;
        if (isPicture(path)) {
            return path;
        }
    } catch (error) {
        console.warn(`[${MODULE}] Chat picture kept in the chat (not uploaded)`, error);
    }
    if (data.length > 600000) {
        throw new Error('Too big to keep in the chat');
    }
    return data;
}

const cssUrl = picture => `url("${picture.startsWith('data:') || picture.startsWith('/') ? picture : `/${picture}`}")`;

export function applyChatPhoto() {
    if (dispose && isOn('chatPhoto')) {
        return;
    }
    dispose?.();
    if (!isOn('chatPhoto')) {
        return;
    }
    const style = document.createElement('style');
    style.id = 'stqa_photo_style';
    document.head.append(style);
    const { eventSource, eventTypes } = ctx();
    let saving = false;
    let looking = 0;

    function paint() {
        valid() && shareOld(ctx().chatMetadata);
        const state = valid() ? stateOf(ctx().chatMetadata) : { list: [], on: -1 };
        const shown = state.list[state.on];
        // Over the pictures of this character's messages only (by name: a hidden message is still its own)
        const name = ctx().characters[ctx().characterId]?.name;
        style.textContent = shown && name
            ? `#chat .mes[is_user="false"][ch_name=${JSON.stringify(name)}] .avatar img { content: ${cssUrl(shown)}; }`
            : '';
        for (const zoom of document.querySelectorAll('.zoomed_avatar.stqa_photo_zoom')) {
            zoom.classList.toggle('stqa_custom_zoom', Boolean(shown));
            shown ? zoom.style.setProperty('--stqa-photo', cssUrl(shown)) : zoom.style.removeProperty('--stqa-photo');
        }
    }

    function clearBars() {
        looking++;
        for (const bar of document.querySelectorAll(`.${BAR_CLASS}`)) {
            const zoom = bar.closest('.zoomed_avatar');
            zoom?.classList.remove('stqa_photo_zoom', 'stqa_custom_zoom');
            zoom?.style.removeProperty('--stqa-photo');
            bar.remove();
        }
    }

    /** The row under the zoomed picture: the card's own, the character's pictures, + and (for the one shown) a bin. */
    function mount(zoom, original) {
        const metadata = ctx().chatMetadata;
        const chatId = ctx().getCurrentChatId();
        const same = () => isOn('chatPhoto') && valid() && ctx().chatMetadata === metadata && ctx().getCurrentChatId() === chatId;
        const bar = document.createElement('div');
        bar.className = BAR_CLASS;
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/png,image/jpeg,image/webp,image/gif';
        zoom.classList.add('stqa_photo_zoom');

        const free = () => {
            if (same() && !saving && !isGenerating()) {
                return true;
            }
            toastr.info(isGenerating() ? '답변 생성 중에는 바꿀 수 없습니다.' : '채팅이 바뀌었습니다.', TITLE);
            return false;
        };

        /** What this chat shows ('': the card's own), and the character's pictures where they change. */
        async function change(picture, list = null) {
            if (!free()) {
                return;
            }
            saving = true;
            list && keepList(avatarNow(), list);
            metadata[KEY] = { shared: true, on: picture };
            paint();
            draw();
            try {
                await ctx().saveMetadata();
            } finally {
                saving = false;
            }
        }

        async function removeShown() {
            const { list, on } = stateOf(metadata);
            const picture = list[on];
            if (!picture || !free()) {
                return;
            }
            const yes = await ctx().Popup.show.confirm('사진 삭제', '이 캐릭터의 모든 채팅에서 이 사진을 지웁니다.', { okButton: '삭제', cancelButton: '취소' });
            // (Looked at again: the chat may have changed while the question was up)
            yes && await change('', same() ? stateOf(metadata).list.filter(other => other !== picture) : null);
        }

        function thumb(picture, index, state) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'stqa_photo_slot';
            button.title = index < 0 ? '원래 프사' : `사진 ${index + 1}`;
            button.setAttribute('aria-pressed', String(state.on === index));
            button.style.backgroundImage = index < 0 ? `url("${picture}")` : cssUrl(picture);
            button.onclick = () => state.on !== index && change(index < 0 ? '' : picture);
            return button;
        }

        function draw() {
            const state = stateOf(metadata);
            const add = document.createElement('button');
            add.type = 'button';
            add.className = 'stqa_photo_tool fa-solid fa-plus';
            add.title = '사진 추가';
            add.hidden = state.list.length >= MAX_SLOTS;
            add.onclick = () => input.click();
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'stqa_photo_tool fa-solid fa-trash';
            remove.title = '이 사진 지우기';
            remove.hidden = state.on < 0;
            remove.onclick = () => removeShown().catch(error => console.error(`[${MODULE}] Chat picture not removed`, error));
            const slots = document.createElement('div');
            slots.className = 'stqa_photo_slots';
            slots.append(thumb(original, -1, state), ...state.list.map((picture, index) => thumb(picture, index, state)), add);
            bar.replaceChildren(slots, remove);
        }

        input.onchange = async () => {
            const [file] = input.files;
            input.value = '';
            if (!file) {
                return;
            }
            try {
                const picture = await pictureFrom(file);
                await change(picture, same() ? [...stateOf(metadata).list, picture] : null);
            } catch (error) {
                console.error(`[${MODULE}] Chat picture failed`, error);
                toastr.error('사진을 넣지 못했습니다.', TITLE);
            }
        };
        // (A tap on the zoomed picture closes it: not the taps on this row)
        for (const type of ['click', 'touchend', 'mousedown', 'touchstart']) {
            bar.addEventListener(type, event => event.stopPropagation());
        }
        zoom.append(bar);
        draw();
        paint();
    }

    function onAvatar(event) {
        const avatar = event.target.closest('#chat .mes[is_user="false"] .avatar');
        const character = ctx().characters[ctx().characterId];
        if (!avatar || !valid() || avatar.closest('.mes').getAttribute('ch_name') !== character?.name) {
            return;
        }
        const original = ctx().getThumbnailUrl('avatar', ctx().characters[ctx().characterId]?.avatar);
        // ST adds the zoomed picture in this very click (a tap that closes one adds nothing). Looked
        // for a few times: another extension may hold back what a watcher of the page is told
        const turn = ++looking;
        const before = new Set(document.querySelectorAll('body > .zoomed_avatar'));
        const look = (tries) => {
            if (turn !== looking || !dispose) {
                return;
            }
            const zoom = [...document.querySelectorAll('body > .zoomed_avatar')].find(one => !before.has(one));
            if (zoom) {
                zoom.querySelector(`.${BAR_CLASS}`) || mount(zoom, original);
            } else if (tries) {
                setTimeout(look, 80, tries - 1);
            }
        };
        setTimeout(look, 0, 8);
    }

    function onChat() {
        clearBars();
        paint();
    }

    // The slots follow a character given another file name, and go with one deleted
    function onRenamed(old, renamed) {
        const list = getSettings().photoSlots?.[old];
        if (list && renamed && old !== renamed) {
            keepList(old, []);
            keepList(renamed, list);
            paint();
        }
    }
    const onDeleted = data => getSettings().photoSlots?.[data?.character?.avatar] && keepList(data.character.avatar, []);

    paint();
    document.addEventListener('click', onAvatar, true);
    eventTypes.CHARACTER_RENAMED && eventSource.on(eventTypes.CHARACTER_RENAMED, onRenamed);
    eventSource.on(eventTypes.CHARACTER_DELETED, onDeleted);
    eventSource.on(eventTypes.CHAT_CHANGED, onChat);
    dispose = () => {
        clearBars();
        document.removeEventListener('click', onAvatar, true);
        eventSource.removeListener(eventTypes.CHAT_CHANGED, onChat);
        eventTypes.CHARACTER_RENAMED && eventSource.removeListener(eventTypes.CHARACTER_RENAMED, onRenamed);
        eventSource.removeListener(eventTypes.CHARACTER_DELETED, onDeleted);
        style.remove();
        dispose = null;
    };
}
