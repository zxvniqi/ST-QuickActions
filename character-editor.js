// A character edited from the home without opening it (ST's own editor edits only the character it
// is on, which has its chat open). A full sheet: the picture, name and tags; a row of things to do
// with the card; description; the first messages (the card's own and its further ones, by number);
// then what is less often touched, folded. What is typed is saved by itself a moment later, as in ST. The card is read from and written to the server, only
// what changed being sent; ST's own copy of it is brought up to date when the window closes.
import { MODULE } from './settings.js';
import { escapeHtml } from './util.js';
import { picture } from './icons.js';
import { isFav, toggleFav, openTagPopup, paintTagChip } from './char-list-tools.js';
import { withOwnChatDeletes } from './message-trash.js';

const ctx = () => SillyTavern.getContext();
const TITLE = '편의성 모음';
const SAVE_AFTER = 900;
const COUNT_AFTER = 500;
const ROLES = Object.freeze([['system', '시스템'], ['user', '사용자'], ['assistant', 'AI']]);

// Pictures changed here: a new address for each, or the page keeps showing the old one
const versions = new Map();
/** What to add to a character picture's address ('' unless it was changed here). */
export const pictureVersion = avatar => (versions.has(avatar) ? `v=${versions.get(avatar)}` : '');

function post(url, body) {
    return fetch(url, { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify(body) });
}

/** The characters deleted, asked first (their chats too unless unticked). True: they were. */
export async function deleteCharacters(list) {
    const { Popup, POPUP_TYPE, POPUP_RESULT } = ctx();
    const content = document.createElement('div');
    content.innerHTML = '<h3>캐릭터 삭제</h3><div></div>';
    content.querySelector('div').textContent = `${list.length === 1 ? `"${list[0].name}"` : `${list.length}개`}을(를) 지웁니다. 되돌릴 수 없습니다.`;
    const popup = new Popup(content, POPUP_TYPE.CONFIRM, '', {
        okButton: '삭제', cancelButton: '취소',
        customInputs: [{ id: 'stqa_home_delete_chats', label: '채팅도 삭제', defaultState: true }],
    });
    if (await popup.show() !== POPUP_RESULT.AFFIRMATIVE) {
        return false;
    }
    const deleteChats = Boolean(popup.inputResults?.get('stqa_home_delete_chats') ?? true);
    const { deleteCharacter } = await import('../../../../script.js');
    const deleted = (await withOwnChatDeletes(() => deleteCharacter(list.map(character => character.avatar), { deleteChats }))) !== false;
    // ST leaves an empty page after this: its start screen (which the home stands on) brought back
    if (deleted && !ctx().getCurrentChatId()) {
        try {
            const screen = await import('../../../welcome-screen.js');
            await screen.openWelcomeScreen({ force: true });
        } catch (error) {
            console.warn(`[${MODULE}] Start screen not brought back`, error);
        }
    }
    return deleted;
}

/** Copies made of the characters; says how many. */
export async function duplicateCharacters(list) {
    let made = 0;
    for (const character of list) {
        const response = await post('/api/characters/duplicate', { avatar_url: character.avatar });
        response.ok && made++;
    }
    await ctx().getCharacters?.();
    made === list.length ? toastr.info(`${made}개를 복제했습니다.`, TITLE) : toastr.warning(`${list.length}개 중 ${made}개만 복제했습니다.`, TITLE);
}

/** Where each field is kept in a card: how it is read, and what is sent to change it. */
const both = key => ({ read: card => card.data?.[key] ?? card[key], write: value => ({ [key]: value, data: { [key]: value } }) });
const dataOnly = key => ({ read: card => card.data?.[key], write: value => ({ data: { [key]: value } }) });
const KEPT = Object.freeze({
    description: both('description'),
    first_mes: both('first_mes'),
    personality: both('personality'),
    scenario: both('scenario'),
    mes_example: both('mes_example'),
    creator_notes: { read: card => card.data?.creator_notes ?? card.creatorcomment, write: value => ({ creatorcomment: value, data: { creator_notes: value } }) },
    system_prompt: dataOnly('system_prompt'),
    post_history_instructions: dataOnly('post_history_instructions'),
    creator: dataOnly('creator'),
    character_version: dataOnly('character_version'),
    tags: { read: card => (card.data?.tags ?? card.tags ?? []).join(', '), write: (value) => {
        const list = value.split(',').map(tag => tag.trim()).filter(Boolean);
        return { tags: list, data: { tags: list } };
    } },
    alternate_greetings: dataOnly('alternate_greetings'),
    note_prompt: { read: card => card.data?.extensions?.depth_prompt?.prompt, write: value => ({ data: { extensions: { depth_prompt: { prompt: value } } } }) },
    note_depth: { read: card => card.data?.extensions?.depth_prompt?.depth ?? 4, write: value => ({ data: { extensions: { depth_prompt: { depth: Math.max(0, Math.trunc(Number(value)) || 0) } } } }) },
    note_role: { read: card => card.data?.extensions?.depth_prompt?.role ?? 'system', write: value => ({ data: { extensions: { depth_prompt: { role: value } } } }) },
    talkativeness: { read: card => card.data?.extensions?.talkativeness ?? card.talkativeness ?? 0.5, write: value => ({ talkativeness: Number(value), data: { extensions: { talkativeness: Number(value) } } }) },
    world: { read: card => card.data?.extensions?.world, write: value => ({ data: { extensions: { world: value } } }) },
});

/** One change laid over another (lists are taken whole). */
function mergeInto(target, source) {
    for (const [key, value] of Object.entries(source)) {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
            target[key] = mergeInto(target[key] ?? {}, value);
        } else {
            target[key] = value;
        }
    }
    return target;
}

const area = (key, label, rows, placeholder = '') => `
    <div class="stqa_ed_field">
        <div class="stqa_ed_label"><span>${label}</span><small data-count="${key}"></small><div class="editor_maximize stqa_ed_big" data-for="stqa_ed_${key}" title="크게 쓰기">${picture('expand')}</div></div>
        <textarea id="stqa_ed_${key}" class="text_pole mdHotkeys" rows="${rows}" data-field="${key}" placeholder="${placeholder}"></textarea>
    </div>`;
const fold = (title, inside) => `
    <div class="stqa_ed_fold">
        <div class="stqa_ed_fold_head" data-act="fold"><span>${title}</span>${picture('down')}</div>
        <div class="stqa_ed_fold_body" hidden>${inside}</div>
    </div>`;
const act = (name, icon, label) => `<div class="stqa_ed_act" data-act="${name}">${picture(icon)}<span>${label}</span></div>`;

const LAYOUT = `
    <div class="stqa_ed_bar"><small></small><div class="stqa_ed_close" data-act="close" title="닫기">${picture('close')}</div></div>
    <div class="stqa_ed_scroll">
        <div class="stqa_ed_hero">
            <div class="stqa_ed_picture" data-act="picture" title="사진 바꾸기"><img alt=""><span>${picture('camera')}</span></div>
            <div class="stqa_ed_who">
                <div class="stqa_ed_name" data-act="rename" title="이름 바꾸기"><strong></strong>${picture('pen')}</div>
                <small class="stqa_ed_total"></small>
                <div class="stqa_ed_tags" data-act="tags" title="태그"></div>
            </div>
        </div>
        <div class="stqa_ed_acts">
            ${act('star', 'star', '즐겨찾기')}${act('world', 'world', '로어북')}${act('export', 'upload', '내보내기')}${act('copy', 'copy', '복제')}${act('delete', 'trash', '삭제')}
        </div>
        ${area('description', '설명', 10, '캐릭터의 겉모습과 성격')}
        <div class="stqa_ed_field">
            <div class="stqa_ed_label"><span>첫 메시지</span><small data-count="first"></small><div class="editor_maximize stqa_ed_big" data-for="stqa_ed_first" title="크게 쓰기">${picture('expand')}</div></div>
            <div class="stqa_ed_pager"></div>
            <textarea id="stqa_ed_first" class="text_pole mdHotkeys" rows="9" placeholder="새 채팅을 여는 캐릭터의 첫 메시지"></textarea>
        </div>
        <div class="stqa_ed_folds">
            ${fold('제작자 노트', area('creator_notes', '제작자 노트', 6))}
            ${fold('고급 정의', `
                ${area('personality', '성격 요약', 4)}
                ${area('scenario', '시나리오', 4)}
                ${area('note_prompt', '캐릭터 노트', 4)}
                <div class="stqa_ed_pair">
                    <label><span>깊이</span><input class="text_pole" type="number" min="0" max="9999" inputmode="numeric" data-field="note_depth"></label>
                    <label><span>역할</span><select class="text_pole" data-field="note_role">${ROLES.map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select></label>
                </div>
                ${area('mes_example', '예시 대화', 7, '&lt;START&gt;')}
                <div class="stqa_ed_field">
                    <div class="stqa_ed_label"><span>그룹 채팅에서 말하는 정도</span><small data-talk></small></div>
                    <input type="range" min="0" max="1" step="0.05" data-field="talkativeness">
                </div>`)}
            ${fold('프롬프트 덮어쓰기', `${area('system_prompt', '메인 프롬프트', 4)}${area('post_history_instructions', '채팅 기록 뒤 지시문', 4)}`)}
            ${fold('카드 정보', `
                <div class="stqa_ed_pair">
                    <label><span>제작자</span><input class="text_pole" data-field="creator"></label>
                    <label><span>버전</span><input class="text_pole" data-field="character_version"></label>
                </div>
                <div class="stqa_ed_field"><div class="stqa_ed_label"><span>카드에 넣을 태그 (쉼표로 나눔)</span></div><input class="text_pole" data-field="tags"></div>`)}
        </div>
    </div>`;

/** The editor for one character (its avatar file); resolves when it is closed. */
export async function editCharacterCard(startAvatar) {
    const { Popup, POPUP_TYPE, POPUP_RESULT } = ctx();
    let avatar = startAvatar;
    const answer = await post('/api/characters/get', { avatar_url: avatar }).catch(() => null);
    const card = answer?.ok ? await answer.json().catch(() => null) : null;
    if (!card) {
        toastr.error('캐릭터를 읽지 못했습니다.', TITLE);
        return;
    }
    const root = document.createElement('div');
    root.className = 'stqa_ed';
    root.innerHTML = LAYOUT;
    const find = selector => root.querySelector(selector);
    const mine = () => ctx().characters.find(character => character.avatar === avatar);
    // The first messages: the card's own, then its further ones; one of them is shown at a time
    const firsts = [String(KEPT.first_mes.read(card) ?? ''), ...(card.data?.alternate_greetings ?? []).map(String)];
    const first = find('#stqa_ed_first');
    let shown = 0;
    let popup = null;
    let gone = false;
    let touched = false;

    // --- saving: what changed, a moment after the last change, one save at a time
    let waiting = {};
    let timer = 0;
    let saving = Promise.resolve(true);
    const status = text => (find('.stqa_ed_bar small').textContent = text);
    function change(key, value) {
        mergeInto(waiting, KEPT[key].write(value));
        status('');
        clearTimeout(timer);
        timer = setTimeout(flush, SAVE_AFTER);
    }
    /** What is waiting sent now. False: it could not be saved (it stays waiting). */
    function flush() {
        clearTimeout(timer);
        saving = saving.catch(() => false).then(async () => {
            if (!Object.keys(waiting).length) {
                return true;
            }
            const sent = waiting;
            waiting = {};
            status('저장 중…');
            const response = await post('/api/characters/merge-attributes', { avatar, ...sent }).catch(() => null);
            if (!response?.ok) {
                waiting = mergeInto(sent, waiting);
                status('저장 실패');
                return false;
            }
            touched = true;
            Object.keys(waiting).length || status('저장됨');
            return true;
        });
        return saving;
    }

    // --- tokens
    const counts = new Map();
    const countTimers = new Map();
    const SENT = ['description', 'personality', 'scenario', 'first_mes', 'mes_example', 'note_prompt'];
    async function count(key, text, label = key) {
        const tokens = text ? await ctx().getTokenCountAsync(text) : 0;
        counts.set(key, tokens);
        const shownAt = find(`[data-count="${label}"]`);
        shownAt && (shownAt.textContent = tokens.toLocaleString());
        find('.stqa_ed_total').textContent = `토큰 ${SENT.reduce((sum, one) => sum + (counts.get(one) ?? 0), 0).toLocaleString()}`;
    }
    function countSoon(key, text, label = key) {
        clearTimeout(countTimers.get(label));
        countTimers.set(label, setTimeout(() => count(key, text, label).catch(() => {}), COUNT_AFTER));
    }
    // (Only the card's own first message is sent with every chat: the further ones are counted, not summed)
    const firstKey = () => (shown ? 'first_other' : 'first_mes');

    // --- the parts that are not plain fields
    function drawHead() {
        find('.stqa_ed_name strong').textContent = card.name ?? '';
        const version = pictureVersion(avatar);
        find('.stqa_ed_picture img').src = `/characters/${encodeURIComponent(avatar)}${version ? `?${version}` : ''}`;
        const character = mine();
        find('[data-act="star"]').classList.toggle('stqa_ed_on', Boolean(character && isFav(character)));
        const world = KEPT.world.read(card);
        find('[data-act="world"]').classList.toggle('stqa_ed_on', Boolean(world));
        find('[data-act="world"]').title = world ? `로어북: ${world}` : '로어북';
    }
    function drawTags() {
        const { tagMap = {}, tags = [] } = ctx();
        const own = (tagMap[avatar] ?? []).map(id => tags.find(tag => tag.id === id)).filter(Boolean);
        const box = find('.stqa_ed_tags');
        box.replaceChildren(...own.map((tag) => {
            const chip = document.createElement('span');
            chip.textContent = tag.name;
            // Filled with its colour, as in the tag window (none of its own: a soft one)
            tag.color ? paintTagChip(chip, tag) : chip.classList.add('stqa_ed_tag_plain');
            return chip;
        }));
        box.insertAdjacentHTML('beforeend', `<span class="stqa_ed_tag_add">${picture('plus')}${own.length ? '' : '<em>태그</em>'}</span>`);
    }
    /** The row of numbers over the first message: one for each, + for another, a bin for the one shown (not the card's own). */
    function drawPager() {
        const pager = find('.stqa_ed_pager');
        pager.innerHTML = `${firsts.map((_, index) => `<div class="stqa_ed_page${index === shown ? ' stqa_ed_page_on' : ''}" data-act="first" data-index="${index}">${index + 1}</div>`).join('')}
            <div class="stqa_ed_page stqa_ed_page_add" data-act="first-add" title="첫 메시지 추가">${picture('plus')}</div>
            ${shown ? `<div class="stqa_ed_page_off" data-act="first-off" title="이 첫 메시지 지우기">${picture('trash')}</div>` : ''}`;
        first.value = firsts[shown];
        count(firstKey(), first.value, 'first').catch(() => {});
    }
    const saveFirsts = () => change('alternate_greetings', firsts.slice(1));

    // --- fields
    for (const field of root.querySelectorAll('[data-field]')) {
        const key = field.dataset.field;
        field.value = KEPT[key].read(card) ?? '';
        field.matches('textarea') && count(key, field.value).catch(() => {});
    }
    counts.set('first_mes', 0);
    count('first_mes', firsts[0], 'first').catch(() => {});
    const showTalk = () => (find('[data-talk]').textContent = `${Math.round(Number(find('[data-field="talkativeness"]').value) * 100)}%`);
    showTalk();
    drawHead();
    drawTags();
    drawPager();
    // (jQuery's own listener: ST's big-writing window tells of its changes through jQuery only)
    $(root).on('input change', '[data-field], #stqa_ed_first', (event) => {
        const field = event.target;
        if (event.type === 'change' && !field.matches('select')) {
            return;
        }
        if (field === first) {
            firsts[shown] = first.value;
            shown ? saveFirsts() : change('first_mes', first.value);
            countSoon(firstKey(), first.value, 'first');
            return;
        }
        change(field.dataset.field, field.value);
        field.matches('textarea') && countSoon(field.dataset.field, field.value);
        field.dataset.field === 'talkativeness' && showTalk();
    });

    async function changePicture() {
        const file = await new Promise((resolve) => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/*';
            input.onchange = () => resolve(input.files[0] ?? null);
            input.oncancel = () => resolve(null);
            input.click();
        });
        if (!file) {
            return;
        }
        const data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
        });
        // Cut to shape first, as ST does (unless it is set to leave pictures as they are)
        const cut = ctx().powerUserSettings?.never_resize_avatars ? data
            : await new Popup('사진에서 쓸 부분', POPUP_TYPE.CROP, '', { cropImage: data }).show();
        if (!cut) {
            return;
        }
        await flush();
        const form = new FormData();
        form.append('avatar', await (await fetch(String(cut))).blob(), 'avatar.png');
        form.append('avatar_url', avatar);
        const response = await fetch('/api/characters/edit-avatar', { method: 'POST', headers: ctx().getRequestHeaders({ omitContentType: true }), body: form });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        await fetch(ctx().getThumbnailUrl('avatar', avatar), { cache: 'reload' }).catch(() => {});
        await fetch(`/characters/${encodeURIComponent(avatar)}`, { cache: 'reload' }).catch(() => {});
        versions.set(avatar, Date.now().toString(36));
        touched = true;
        drawHead();
        status('저장됨');
    }

    /** The name, and with it the card's file: what ST keeps by that file is moved along, as ST's own rename does. */
    async function rename() {
        const name = String(await Popup.show.input('캐릭터 이름', '지난 채팅 속 이름은 바뀌지 않습니다.', card.name) || '').trim();
        if (!name || name === card.name || !await flush()) {
            return;
        }
        const response = await post('/api/characters/rename', { avatar_url: avatar, new_name: name });
        const renamed = response.ok ? (await response.json())?.avatar : null;
        if (!renamed) {
            throw new Error(`HTTP ${response.status}`);
        }
        const old = avatar;
        const [oldKey, newKey] = [old, renamed].map(file => file.replace(/\.[^/.]+$/, ''));
        const tagsApi = await import('../../../tags.js');
        tagsApi.renameTagKey?.(old, renamed);
        const worlds = await import('../../../world-info.js');
        for (const entry of [worlds.world_info?.charLore?.find(one => one.name === oldKey), ctx().extensionSettings.note?.chara?.find(one => one.name === oldKey)]) {
            entry && (entry.name = newKey);
        }
        ctx().saveSettingsDebounced();
        avatar = renamed;
        card.name = name;
        versions.has(old) && versions.set(renamed, versions.get(old));
        const { eventSource, eventTypes } = ctx();
        await eventSource.emit(eventTypes.CHARACTER_RENAMED, old, renamed);
        await ctx().getCharacters();
        touched = true;
        drawHead();
        status('저장됨');
    }

    async function pickWorld() {
        const names = ctx().getWorldInfoNames?.() ?? [];
        const now = KEPT.world.read(card) ?? '';
        const box = document.createElement('div');
        box.innerHTML = '<h3>로어북</h3><select class="text_pole"></select>';
        const select = box.querySelector('select');
        select.append(new Option('없음', ''), ...[...new Set([...names, ...(now ? [now] : [])])].map(name => new Option(name, name)));
        select.value = now;
        if (await new Popup(box, POPUP_TYPE.CONFIRM, '', { okButton: '확인', cancelButton: '취소' }).show() !== POPUP_RESULT.AFFIRMATIVE || select.value === now) {
            return;
        }
        mergeInto(card, KEPT.world.write(select.value));
        change('world', select.value);
        drawHead();
    }

    async function exportCard() {
        const choice = await new Popup('<h3>내보내기</h3>', POPUP_TYPE.TEXT, '', {
            okButton: '취소',
            customButtons: [{ text: 'PNG', result: POPUP_RESULT.CUSTOM1 }, { text: 'JSON', result: POPUP_RESULT.CUSTOM2 }],
        }).show();
        const format = choice === POPUP_RESULT.CUSTOM1 ? 'png' : choice === POPUP_RESULT.CUSTOM2 ? 'json' : null;
        if (!format || !await flush()) {
            return;
        }
        const response = await post('/api/characters/export', { format, avatar_url: avatar });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const anchor = document.createElement('a');
        anchor.href = URL.createObjectURL(await response.blob());
        anchor.download = avatar.replace(/\.png$/, `.${format}`);
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(anchor.href), 10000);
    }

    const ACTS = {
        close: () => popup.completeAffirmative(),
        picture: changePicture,
        rename,
        world: pickWorld,
        export: exportCard,
        star: async () => {
            const character = mine();
            character && await toggleFav(character);
            drawHead();
        },
        tags: async () => {
            await openTagPopup([avatar]);
            drawTags();
        },
        copy: async () => {
            await flush() && await duplicateCharacters([{ avatar }]);
        },
        delete: async () => {
            const character = mine();
            if (character && await deleteCharacters([character])) {
                gone = true;
                await popup.completeAffirmative();
            }
        },
        fold: (target) => {
            const body = target.nextElementSibling;
            body.hidden = !body.hidden;
            target.parentElement.classList.toggle('stqa_ed_open', !body.hidden);
        },
        first: (target) => {
            shown = Number(target.dataset.index);
            drawPager();
        },
        'first-add': () => {
            firsts.push('');
            shown = firsts.length - 1;
            saveFirsts();
            drawPager();
            first.focus();
        },
        'first-off': async () => {
            if (!shown || (firsts[shown].trim() && !await Popup.show.confirm(`첫 메시지 ${shown + 1} 삭제`, escapeHtml(firsts[shown].slice(0, 120))))) {
                return;
            }
            firsts.splice(shown, 1);
            shown = Math.min(shown, firsts.length - 1);
            saveFirsts();
            drawPager();
        },
    };
    let acting = false;
    root.addEventListener('click', async (event) => {
        const target = event.target.closest('[data-act]');
        if (!target || acting) {
            return;
        }
        acting = true;
        try {
            await ACTS[target.dataset.act]?.(target);
        } catch (error) {
            console.error(`[${MODULE}] Character editor failed`, error);
            toastr.error('하지 못했습니다.', TITLE);
        } finally {
            acting = false;
        }
    });

    popup = new Popup(root, POPUP_TYPE.TEXT, '', {
        okButton: '닫기', wide: true, large: true,
        // Closed only once everything typed is saved (or the user lets it go)
        onClosing: async () => gone || await flush() || Boolean(await Popup.show.confirm('저장하지 못했습니다', '저장하지 않고 닫습니다.')),
    });
    popup.dlg.classList.add('stqa_ed_dialog');
    await popup.show();
    if (gone || !touched) {
        return;
    }
    const script = await import('../../../../script.js');
    await script.getOneCharacter?.(avatar);
    const { eventSource, eventTypes, characters } = ctx();
    const id = characters.findIndex(character => character.avatar === avatar);
    id >= 0 && await eventSource.emit(eventTypes.CHARACTER_EDITED, { detail: { id, character: characters[id] } });
}
