// A character's pictures: the card's own (대표) and the further ones its chats can show instead
// (chat-photo.js), in one window; and the card exported with them in it. Opened from the character
// editor of the home, and in ST's own editor from its picture and its export menu.
import { MODULE, isOn } from './settings.js';
import { MAX_SLOTS, cssUrl, isPicture, pictureFrom } from './chat-photo.js';
import { withPictures } from './card-file.js';
import { picture } from './icons.js';

const ctx = () => SillyTavern.getContext();
const TITLE = '편의성 모음';

// Pictures changed here: a new address for each, or the page keeps showing the old one
const versions = new Map();
/** What to add to a character picture's address ('' unless it was changed here). */
export const pictureVersion = avatar => (versions.has(avatar) ? `v=${versions.get(avatar)}` : '');

/** A character's file renamed: its picture goes on being told apart. */
export const renameVersion = (from, to) => versions.has(from) && versions.set(to, versions.get(from));

/** A card's own picture is another one now: the browser's copies are fetched anew. */
export async function markChanged(avatar) {
    await fetch(ctx().getThumbnailUrl('avatar', avatar), { cache: 'reload' }).catch(() => {});
    await fetch(`/characters/${encodeURIComponent(avatar)}`, { cache: 'reload' }).catch(() => {});
    versions.set(avatar, Date.now().toString(36));
}

function post(url, body) {
    return fetch(url, { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify(body) });
}

/** The further pictures kept with a card. */
export function photosOf(card) {
    const kept = card?.data?.extensions?.stqa_photos;
    return Array.isArray(kept) ? kept.filter(isPicture) : [];
}

/** A picture as a PNG, which every ST server can make a card of. */
async function asPng(file) {
    const image = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d').drawImage(image, 0, 0);
    image.close();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) {
        throw new Error('Not a picture');
    }
    return new File([blob], 'avatar.png', { type: 'image/png' });
}

const asData = blob => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
});

/** The file a person picks (null: none). */
export function pickFile(accept) {
    return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = accept;
        input.onchange = () => resolve(input.files[0] ?? null);
        input.oncancel = () => resolve(null);
        input.click();
    });
}

async function photoFile(path, name) {
    const response = await fetch(path.startsWith('data:') || path.startsWith('/') ? path : `/${path}`, { cache: 'reload' });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    const blob = await response.blob();
    return new File([blob], name, { type: blob.type || 'image/png' });
}

/** The further pictures kept with the card: in its file and in ST's copy. */
async function savePhotos(avatar, list) {
    const response = await post('/api/characters/merge-attributes', { avatar, data: { extensions: { stqa_photos: list } } });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    const script = await import('../../../../script.js');
    await script.getOneCharacter(avatar);
    // (Open in the chat too: ST's own editor saves the card from this copy)
    const id = ctx().characters.findIndex(character => character.avatar === avatar);
    id >= 0 && id === Number(ctx().characterId) && ctx().characters[id].json_data && $('#character_json_data').val(ctx().characters[id].json_data);
}

/** The card's own picture changed. False: let go while cutting it. */
async function saveMain(avatar, file, whole) {
    const { Popup, POPUP_TYPE } = ctx();
    const data = await asData(file);
    // Cut to shape first, as ST does (unless it is set to leave pictures as they are)
    const cut = whole || ctx().powerUserSettings?.never_resize_avatars ? data
        : await new Popup('사진에서 쓸 부분', POPUP_TYPE.CROP, '', { cropImage: data }).show();
    if (!cut) {
        return false;
    }
    const form = new FormData();
    form.append('avatar', await (await fetch(String(cut))).blob(), 'avatar.png');
    form.append('avatar_url', avatar);
    const response = await fetch('/api/characters/edit-avatar', { method: 'POST', headers: ctx().getRequestHeaders({ omitContentType: true }), body: form });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    await markChanged(avatar);
    return true;
}

/** The pictures in a window of their own: one shown large, the row under it as the chat's (＋, 대표로, a bin). */
export async function openPictures(avatar, photos, { before = async () => true, changed = () => {} } = {}) {
    const { Popup, POPUP_TYPE } = ctx();
    let kept = photos;
    const photosNow = () => kept;
    const keepPhotos = async (list) => {
        await savePhotos(avatar, list);
        kept = list;
        changed(list);
    };
    /** False: not changed (what was written before couldn't be saved, or let go while cutting it). */
    const setPicture = async (file, whole = false) => {
        const done = await before() !== false && await saveMain(avatar, file, whole);
        done && changed(kept);
        return done;
    };
    const box = document.createElement('div');
    box.className = 'stqa_ed_photos';
    box.innerHTML = '<div class="stqa_ed_photo"><img alt=""></div><div class="stqa_photo_bar"><div class="stqa_photo_slots"></div></div>';
    const large = box.querySelector('img');
    const slots = box.querySelector('.stqa_photo_slots');
    let at = -1;
    let busy = false;
    const own = () => `/characters/${encodeURIComponent(avatar)}${pictureVersion(avatar) ? `?${pictureVersion(avatar)}` : ''}`;
    const tool = (icon, title, deed) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'stqa_photo_tool';
        button.title = title;
        button.innerHTML = picture(icon);
        // (One at a time: each writes the card)
        button.onclick = async () => {
            if (busy) {
                return;
            }
            busy = true;
            try {
                await deed();
            } catch (error) {
                console.error(`[${MODULE}] Character pictures failed`, error);
                toastr.error('사진을 처리하지 못했습니다.', TITLE);
            } finally {
                busy = false;
                draw();
            }
        };
        return button;
    };
    const draw = () => {
        const list = photosNow();
        at = Math.min(at, list.length - 1);
        const slot = (image, index) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = `stqa_photo_slot${index < 0 ? ' stqa_photo_main' : ''}`;
            button.title = index < 0 ? '대표 사진' : `사진 ${index + 1}`;
            button.setAttribute('aria-pressed', String(at === index));
            button.style.backgroundImage = index < 0 ? `url("${image}")` : cssUrl(image);
            button.onclick = () => {
                at = index;
                draw();
            };
            return button;
        };
        const shownNow = at < 0 ? own() : list[at];
        large.src = shownNow.startsWith('data:') || shownNow.startsWith('/') ? shownNow : `/${shownNow}`;
        const add = tool('plus', '사진 추가', async () => {
            const file = await pickFile('image/png,image/jpeg,image/webp,image/gif');
            if (file) {
                await keepPhotos([...photosNow(), await pictureFrom(file)]);
                at = photosNow().length - 1;
            }
        });
        add.hidden = list.length >= MAX_SLOTS;
        slots.replaceChildren(slot(own(), -1), ...list.map(slot), add);
        box.querySelectorAll('.stqa_photo_bar > .stqa_photo_tool').forEach(one => one.remove());
        box.querySelector('.stqa_photo_bar').append(...(at < 0
            ? [tool('camera', '대표 사진 바꾸기', async () => {
                const file = await pickFile('image/*');
                file && await setPicture(file);
            })]
            : [tool('crown', '대표 사진으로', () => makeMain(at)), tool('trash', '이 사진 지우기', async () => {
                if (await Popup.show.confirm('사진 삭제', '사진을 삭제할까요? 이 사진을 쓰는 모든 채팅이 대표 사진으로 돌아갑니다.', { okButton: '삭제', cancelButton: '취소' })) {
                    const gonePicture = photosNow()[at];
                    await keepPhotos(photosNow().filter(one => one !== gonePicture));
                    at = -1;
                }
            })]));
        slots.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    /** A further picture made the card's own; the one it was takes its place in the row. */
    const makeMain = async (index) => {
        const list = photosNow();
        const chosen = await asPng(await photoFile(list[index], 'photo'));
        // (The old one kept first, as large as it is: were the change to fail, both are still there)
        const was = await pictureFrom(await photoFile(`/characters/${encodeURIComponent(avatar)}`, 'before.png'), 4096, 0.95);
        if (!await setPicture(chosen, true)) {
            // (The chosen one stays in the row: it is the card's own nowhere)
            throw new Error('The card could not be saved');
        }
        await keepPhotos(list.map((one, place) => (place === index ? was : one)));
        at = -1;
    };
    draw();
    await new Popup(box, POPUP_TYPE.TEXT, '', { okButton: '닫기' }).show();
}

/** The card's file handed to the person: with the further pictures in it (`taken`), or without a trace of them. */
export async function exportCharacter(avatar, format, photos, taken) {
    const response = await post('/api/characters/export', { format, avatar_url: avatar });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    let out = await response.blob();
    if (photos.length) {
        // (Not wanted along: their paths go too, which lead nowhere on another server)
        out = await withPictures(out, format, taken ? await Promise.all(photos.map(async one => asData(await photoFile(one, 'photo')))) : null);
    }
    const anchor = document.createElement('a');
    anchor.href = URL.createObjectURL(out);
    anchor.download = avatar.replace(/\.png$/, `.${format}`);
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 10000);
}

/* ---------- ST's own character editor ---------- */

/** The character ST's editor is on (none while a new one is being made). */
function edited() {
    const { characters, characterId, groupId } = ctx();
    const editing = document.getElementById('form_create')?.getAttribute('actiontype') === 'editcharacter';
    return editing && !groupId && characterId !== undefined ? characters[characterId] : null;
}

/** ST's editor and the chat show the picture as it is now. */
function showMain(avatar) {
    const version = pictureVersion(avatar);
    if (!version) {
        return;
    }
    const own = encodeURIComponent(avatar);
    for (const image of document.querySelectorAll('#avatar_load_preview, #chat .mes[is_user="false"] .avatar img, #rm_print_characters_block img, #HotSwapWrapper img')) {
        const src = image.getAttribute('src') ?? '';
        if (image.id === 'avatar_load_preview' ? edited()?.avatar === avatar : src.includes(own)) {
            image.src = `${(image.id === 'avatar_load_preview' ? ctx().getThumbnailUrl('avatar', avatar) : src).replace(/&v=\w+$|\?v=\w+$/, '')}`.replace(/^([^?]*)(\?.*)?$/, (_, path, query) => `${path}${query ? `${query}&` : '?'}${version}`);
        }
    }
}

let working = false;
async function once(deed) {
    if (working) {
        return;
    }
    working = true;
    try {
        await deed();
    } catch (error) {
        console.error(`[${MODULE}] Character pictures failed`, error);
        toastr.error('처리하지 못했습니다.', TITLE);
    } finally {
        working = false;
    }
}

function onEditorClick(event) {
    if (!isOn('chatPhoto') || !(event.target instanceof Element)) {
        return;
    }
    const format = event.target.closest('.export_format')?.dataset.format;
    // (A tap on the hidden file input is the label's own doing, or a script's)
    const onPicture = event.target.closest('#avatar_div_div') && event.target.id !== 'add_avatar_button';
    if (!format && !onPicture) {
        return;
    }
    const character = edited();
    if (!character) {
        return;
    }
    const { avatar } = character;
    if (onPicture) {
        event.preventDefault();
        event.stopImmediatePropagation();
        once(async () => {
            const script = await import('../../../../script.js');
            await script.getOneCharacter(avatar);
            let main = pictureVersion(avatar);
            await openPictures(avatar, photosOf(edited()), {
                before: async () => {
                    await script.createOrEditCharacter?.();
                },
                changed: () => {
                    if (main !== pictureVersion(avatar)) {
                        main = pictureVersion(avatar);
                        showMain(avatar);
                    }
                },
            });
        });
    } else if (photosOf(character).length) {
        event.preventDefault();
        event.stopImmediatePropagation();
        // (ST's own little menu shuts by a tap elsewhere)
        document.getElementById('export_button')?.click();
        once(async () => {
            const { Popup, POPUP_TYPE, POPUP_RESULT } = ctx();
            const photos = photosOf(character);
            const answer = await new Popup(`<h3>내보내기</h3><div>추가 사진 ${photos.length}장도 카드에 담을까요?</div>`, POPUP_TYPE.TEXT, '', {
                okButton: '담기', cancelButton: '취소', customButtons: [{ text: '빼기', result: POPUP_RESULT.CUSTOM1 }],
            }).show();
            if (answer !== POPUP_RESULT.AFFIRMATIVE && answer !== POPUP_RESULT.CUSTOM1) {
                return;
            }
            const script = await import('../../../../script.js');
            await script.createOrEditCharacter?.();
            await exportCharacter(avatar, format, photos, answer === POPUP_RESULT.AFFIRMATIVE);
        });
    }
}

export function initCharacterPictures() {
    document.addEventListener('click', onEditorClick, true);
}
