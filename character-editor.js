// A character edited from the home without opening it (ST's own editor edits only the character it
// is on, which has its chat open). A full sheet: the picture, name and tags; a row of things to do
// with the card (the less common ones behind ⋯); then what is written in it, on four tabs. All that
// ST's editor and its "advanced definitions" can do is here, but for what belongs to a chat (its
// lorebook, its overrides). What is typed is saved by itself a moment later, as in ST. The card is
// read from and written to the server, only what changed being sent; ST's own copy of it is brought up to date when the window closes.
import { MODULE } from './settings.js';
import { MAX_SLOTS, cssUrl, isPicture, pictureFrom } from './chat-photo.js';
import { withPictures } from './card-file.js';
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
export async function deleteCharacters(list, chatsLabel = '이 캐릭터의 채팅도 함께 삭제') {
    const { Popup, POPUP_TYPE, POPUP_RESULT } = ctx();
    const content = document.createElement('div');
    content.innerHTML = '<h3>캐릭터 삭제</h3><div></div>';
    content.querySelector('div').textContent = list.length === 1 ? `"${list[0].name}"을(를) 지웁니다. 되돌릴 수 없습니다.` : `캐릭터 ${list.length}명을 지웁니다. 되돌릴 수 없습니다.`;
    const popup = new Popup(content, POPUP_TYPE.CONFIRM, '', {
        okButton: '삭제', cancelButton: '취소',
        customInputs: [{ id: 'stqa_home_delete_chats', label: chatsLabel, defaultState: true }],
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
        <div class="stqa_ed_label"><span>${label}</span><small data-count="${key}"></small><div class="editor_maximize stqa_ed_big" data-for="stqa_ed_${key}" title="편집창 확대">${picture('expand')}</div></div>
        <textarea id="stqa_ed_${key}" class="text_pole mdHotkeys" rows="${rows}" data-field="${key}" placeholder="${placeholder}"></textarea>
    </div>`;
const act = (name, icon, label) => `<div class="stqa_ed_act" data-act="${name}">${picture(icon)}<span>${label}</span></div>`;

const deed = (name, icon, label) => `<div class="stqa_ed_deed" data-act="${name}">${picture(icon)}<span>${label}</span></div>`;
const TABS = Object.freeze([['who', '설명'], ['talk', '대사'], ['more', '고급'], ['card', '카드 정보']]);
const page = (id, inside) => `<div class="stqa_ed_part" data-part="${id}"${id === TABS[0][0] ? '' : ' hidden'}>${inside}</div>`;
const choice = (name, label, options) => `
    <label class="stqa_ed_row" data-row="${name}"><span>${label}</span><select class="text_pole" data-set="${name}">${options.map(([id, word]) => `<option value="${id}">${word}</option>`).join('')}</select></label>`;

const LAYOUT = `
    <div class="stqa_ed_bar"><small></small><div class="stqa_ed_close" data-act="close" title="닫기">${picture('close')}</div></div>
    <div class="stqa_ed_scroll">
        <div class="stqa_ed_hero">
            <div class="stqa_ed_picture" data-act="picture" title="사진"><img alt=""><span>${picture('camera')}</span></div>
            <div class="stqa_ed_who">
                <div class="stqa_ed_name" data-act="rename" title="이름 바꾸기"><strong></strong>${picture('pen')}</div>
                <small class="stqa_ed_total"></small>
                <div class="stqa_ed_tags" data-act="tags" title="태그"></div>
            </div>
        </div>
        <div class="stqa_ed_acts">
            ${act('star', 'star', '즐겨찾기')}${act('world', 'world', '로어북')}${act('persona', 'face', '페르소나')}${act('export', 'upload', '내보내기')}${act('more', 'dots', '더 보기')}
        </div>
        <div class="stqa_ed_deeds" hidden>
            ${deed('copy', 'copy', '복제')}${deed('replace', 'refresh', '카드 교체')}${deed('card-tags', 'tag', '카드 태그 가져오기')}${deed('to-persona', 'person', '페르소나로 만들기')}${deed('helper', 'home', '시작 화면 도우미')}${deed('source', 'link', '원본 페이지 열기').replace('data-act', 'hidden data-act')}${deed('delete', 'trash', '삭제')}
        </div>
        <div class="stqa_ed_tabs">${TABS.map(([id, name], index) => `<div data-act="tab" data-tab="${id}"${index ? '' : ' class="stqa_ed_tab_on"'}><strong>${name}</strong></div>`).join('')}</div>
        ${page('who', `
            ${area('description', '설명', 14, '캐릭터의 겉모습과 성격')}
            ${area('personality', '성격 요약', 3)}
            ${area('scenario', '시나리오', 3)}`)}
        ${page('talk', `
            <div class="stqa_ed_field">
                <div class="stqa_ed_label"><span>첫 메시지</span><small data-count="first"></small><div class="editor_maximize stqa_ed_big" data-for="stqa_ed_first" title="크게 쓰기">${picture('expand')}</div></div>
                <div class="stqa_ed_pager"></div>
                <textarea id="stqa_ed_first" class="text_pole mdHotkeys" rows="12" placeholder="새 채팅에서 캐릭터가 처음 보내는 메시지"></textarea>
            </div>
            ${area('mes_example', '예시 대화', 6, '&lt;START&gt;')}`)}
        ${page('more', `
            ${area('note_prompt', '캐릭터 노트', 4)}
            <div class="stqa_ed_pair">
                <label><span>깊이</span><input class="text_pole" type="number" min="0" max="9999" inputmode="numeric" data-field="note_depth"></label>
                <label><span>역할</span><select class="text_pole" data-field="note_role">${ROLES.map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select></label>
            </div>
            ${area('system_prompt', '메인 프롬프트 덮어쓰기', 4, '{{original}} 자리에 원래 프롬프트가 들어갑니다')}
            ${area('post_history_instructions', '채팅 기록 뒤 지시문 덮어쓰기', 4, '{{original}} 자리에 원래 지시문이 들어갑니다')}
            <div class="stqa_ed_field">
                <div class="stqa_ed_label"><span>그룹 채팅에서 말하는 빈도</span><small data-talk></small></div>
                <input type="range" min="0" max="1" step="0.05" data-field="talkativeness">
            </div>
            ${choice('media', '외부 이미지·영상', [['', '전체 설정대로'], ['allowed', '허용'], ['forbidden', '차단']])}
            ${choice('styles', '제작자 노트의 스타일', [['false', '노트에만'], ['true', '앱 전체']])}`)}
        ${page('card', `
            <div class="stqa_ed_field">
                <div class="stqa_ed_label"><span>제작자 노트</span><div class="stqa_ed_big" data-act="note" title="고치기">${picture('pen')}</div><div class="editor_maximize stqa_ed_big" data-for="stqa_ed_creator_notes" title="크게 쓰기">${picture('expand')}</div></div>
                <div class="stqa_ed_note"></div>
                <textarea id="stqa_ed_creator_notes" class="text_pole mdHotkeys" rows="8" data-field="creator_notes"></textarea>
            </div>
            <div class="stqa_ed_pair">
                <label><span>제작자</span><input class="text_pole" data-field="creator"></label>
                <label><span>버전</span><input class="text_pole" data-field="character_version"></label>
            </div>
            <div class="stqa_ed_field"><div class="stqa_ed_label"><span>카드에 넣을 태그 (쉼표로 나눔)</span></div><input class="text_pole" data-field="tags"></div>`)}
    </div>`;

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
function pickFile(accept) {
    return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = accept;
        input.onchange = () => resolve(input.files[0] ?? null);
        input.oncancel = () => resolve(null);
        input.click();
    });
}

/** Rows to tick, the ticked first; where there are many, with a box to find one in. */
function tickList(items, ticked) {
    const box = document.createElement('div');
    box.className = 'stqa_ed_ticks';
    const on = new Set(ticked);
    const rows = [...items].sort((a, b) => on.has(b.id) - on.has(a.id)).map((item) => {
        const row = document.createElement('label');
        row.innerHTML = `${item.image ? '<img alt="" loading="lazy">' : ''}<span></span><input type="checkbox">`;
        row.querySelector('span').textContent = item.name;
        item.image && (row.querySelector('img').src = item.image);
        const tick = row.querySelector('input');
        tick.checked = on.has(item.id);
        tick.onchange = () => (tick.checked ? on.add(item.id) : on.delete(item.id));
        return { row, name: item.name.toLowerCase() };
    });
    const list = document.createElement('div');
    list.append(...rows.map(one => one.row));
    if (rows.length > 8) {
        const search = document.createElement('input');
        search.type = 'search';
        search.className = 'text_pole';
        search.placeholder = '이름으로 찾기';
        search.oninput = () => rows.forEach(one => (one.row.hidden = !one.name.includes(search.value.trim().toLowerCase())));
        box.append(search);
    }
    box.append(list);
    return { box, chosen: () => items.map(item => item.id).filter(id => on.has(id)) };
}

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
    const worldInfo = await import('../../../world-info.js');
    const chatsApi = await import('../../../chats.js');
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
    let afterwards = null;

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

    // --- what ST keeps of a character outside its card
    const bookKey = () => avatar.replace(/\.[^/.]+$/, '');
    const extraBooks = () => worldInfo.world_info?.charLore?.find(one => one.name === bookKey())?.extraBooks ?? [];
    function setExtraBooks(names) {
        const others = (worldInfo.world_info.charLore ?? []).filter(one => one.name !== bookKey());
        worldInfo.world_info.charLore = names.length ? [...others, { name: bookKey(), extraBooks: names }] : others;
        ctx().saveSettingsDebounced();
    }
    const settings = () => ctx().powerUserSettings;
    const isMine = one => one.type === 'character' && one.id === avatar;
    const connected = () => Object.entries(settings().persona_descriptions ?? {}).filter(([, about]) => about?.connections?.some(isMine)).map(([id]) => id);
    const LISTS = Object.freeze({ allowed: 'external_media_allowed_overrides', forbidden: 'external_media_forbidden_overrides' });
    const mediaNow = () => Object.keys(LISTS).find(one => settings()[LISTS[one]]?.includes(avatar)) ?? '';
    function setMedia(value) {
        for (const [one, list] of Object.entries(LISTS)) {
            const others = (settings()[list] ?? []).filter(entry => entry !== avatar);
            settings()[list] = one === value ? [...others, avatar] : others;
        }
        ctx().saveSettingsDebounced();
    }
    const stylesKey = () => `AllowGlobalStyles-${avatar}`;
    /** ST's own copy of the card as it is now (what ST's own functions work on); its number, or -1. */
    async function refreshed() {
        if (!await flush()) {
            return -1;
        }
        const script = await import('../../../../script.js');
        await script.getOneCharacter(avatar);
        // (ST's copy is another object now: what shows the character is drawn anew on closing)
        touched = true;
        return ctx().characters.findIndex(character => character.avatar === avatar);
    }

    // --- the parts that are not plain fields
    function drawHead() {
        find('.stqa_ed_name strong').textContent = card.name ?? '';
        const version = pictureVersion(avatar);
        find('.stqa_ed_picture img').src = `/characters/${encodeURIComponent(avatar)}${version ? `?${version}` : ''}`;
        const character = mine();
        find('[data-act="star"]').classList.toggle('stqa_ed_on', Boolean(character && isFav(character)));
        const world = KEPT.world.read(card);
        find('[data-act="world"]').classList.toggle('stqa_ed_on', Boolean(world || extraBooks().length));
        find('[data-act="world"]').title = world ? `로어북: ${world}` : '로어북';
        find('[data-act="persona"]').classList.toggle('stqa_ed_on', connected().length > 0);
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
        pager.innerHTML = `<div class="stqa_ed_pages">${firsts.map((_, index) => `<div class="stqa_ed_page${index === shown ? ' stqa_ed_page_on' : ''}" data-act="first" data-index="${index}">${index + 1}</div>`).join('')}
            <div class="stqa_ed_page stqa_ed_page_add" data-act="first-add" title="첫 메시지 추가">${picture('plus')}</div></div>
            ${firsts.length > 1 ? `<div class="stqa_ed_page_off${shown ? '' : ' stqa_ed_off'}" data-act="first-move" data-by="-1" title="앞으로 옮기기">${picture('left')}</div>
            <div class="stqa_ed_page_off${shown < firsts.length - 1 ? '' : ' stqa_ed_off'}" data-act="first-move" data-by="1" title="뒤로 옮기기">${picture('right')}</div>` : ''}
            ${shown ? `<div class="stqa_ed_page_off" data-act="first-off" title="이 첫 메시지 지우기">${picture('trash')}</div>` : ''}`;
        pager.querySelector('.stqa_ed_page_on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        first.value = firsts[shown];
        count(firstKey(), first.value, 'first').catch(() => {});
    }
    const saveFirsts = () => change('alternate_greetings', firsts.slice(1));

    /** The creator's notes as they are meant to be read (their styles kept inside); written in once the pen is pressed. */
    const note = find('.stqa_ed_note');
    const noteField = find('#stqa_ed_creator_notes');
    function drawNote(writing = false) {
        const text = noteField.value;
        const reading = !writing && Boolean(text.trim());
        note.hidden = !reading;
        noteField.hidden = reading;
        find('[data-act="note"]').hidden = !text.trim();
        find('[data-act="note"]').classList.toggle('stqa_ed_on', writing);
        if (reading) {
            // (Written by whoever made the card: cleaned by ST's own means, as where ST shows it)
            const html = chatsApi.formatCreatorNotes(text.replace(/{{char}}/gi, () => card.name ?? ''), null);
            note.innerHTML = html.replaceAll('#creator_notes_spoiler ', '.stqa_ed_note ');
        }
        find('[data-row="styles"]').hidden = !/<style/i.test(text);
    }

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
    drawNote();
    find('[data-set="media"]').value = mediaNow();
    find('[data-set="media"]').onchange = event => setMedia(event.target.value);
    find('[data-set="styles"]').value = String(ctx().accountStorage.getItem(stylesKey()) === 'true');
    find('[data-set="styles"]').onchange = event => ctx().accountStorage.setItem(stylesKey(), event.target.value);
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
        field === noteField && field.hidden && drawNote();
    });

    // --- the pictures: the card's own (대표) and those chats can show instead (see chat-photo.js)
    const photosNow = () => {
        const kept = card.data?.extensions?.stqa_photos;
        return Array.isArray(kept) ? kept.filter(isPicture) : [];
    };
    /** The further pictures kept with the card: in its file, in this window and in ST's copy. */
    async function keepPhotos(list) {
        const response = await post('/api/characters/merge-attributes', { avatar, data: { extensions: { stqa_photos: list } } });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        ((card.data ??= {}).extensions ??= {}).stqa_photos = list;
        const script = await import('../../../../script.js');
        await script.getOneCharacter(avatar);
        // (Open in the chat too: ST's own editor saves the card from this copy)
        const id = ctx().characters.findIndex(character => character.avatar === avatar);
        id >= 0 && id === Number(ctx().characterId) && ctx().characters[id].json_data && $('#character_json_data').val(ctx().characters[id].json_data);
        touched = true;
    }
    const photoFile = async (path, name) => {
        const response = await fetch(path.startsWith('data:') || path.startsWith('/') ? path : `/${path}`, { cache: 'reload' });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const blob = await response.blob();
        return new File([blob], name, { type: blob.type || 'image/png' });
    };

    /** The pictures in a window of their own: one shown large, the row under it as the chat's (＋, 대표로, a bin). */
    async function showPictures() {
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
            const before = await pictureFrom(await photoFile(`/characters/${encodeURIComponent(avatar)}`, 'before.png'), 4096, 0.95);
            await setPicture(chosen, true);
            await keepPhotos(list.map((one, place) => (place === index ? before : one)));
            at = -1;
        };
        draw();
        await new Popup(box, POPUP_TYPE.TEXT, '', { okButton: '닫기' }).show();
    }

    async function setPicture(file, whole = false) {
        const data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
        });
        // Cut to shape first, as ST does (unless it is set to leave pictures as they are)
        const cut = whole || ctx().powerUserSettings?.never_resize_avatars ? data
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
        const media = mediaNow();
        const styles = ctx().accountStorage.getItem(stylesKey());
        const personas = connected();
        setMedia('');
        ctx().accountStorage.removeItem(stylesKey());
        const [oldKey, newKey] = [old, renamed].map(file => file.replace(/\.[^/.]+$/, ''));
        const tagsApi = await import('../../../tags.js');
        tagsApi.renameTagKey?.(old, renamed);
        const worlds = await import('../../../world-info.js');
        for (const entry of [worlds.world_info?.charLore?.find(one => one.name === oldKey), ctx().extensionSettings.note?.chara?.find(one => one.name === oldKey)]) {
            entry && (entry.name = newKey);
        }
        avatar = renamed;
        setMedia(media);
        styles !== null && ctx().accountStorage.setItem(stylesKey(), styles);
        for (const id of personas) {
            settings().persona_descriptions[id].connections.forEach(one => one.type === 'character' && one.id === old && (one.id = renamed));
        }
        ctx().saveSettingsDebounced();
        card.name = name;
        versions.has(old) && versions.set(renamed, versions.get(old));
        const { eventSource, eventTypes } = ctx();
        await eventSource.emit(eventTypes.CHARACTER_RENAMED, old, renamed);
        // (Its groups know it by the old file: ST would take it for gone and drop it from them)
        await (await import('../../../group-chats.js')).renameGroupMember?.(old, renamed, name);
        await ctx().getCharacters();
        touched = true;
        drawHead();
        status('저장됨');
    }

    /** The card's own lorebook and those used along with it; from here one is opened, or the one inside the card taken out. */
    async function pickWorld() {
        const names = ctx().getWorldInfoNames?.() ?? [];
        const now = KEPT.world.read(card) ?? '';
        const inside = card.data?.character_book;
        const box = document.createElement('div');
        box.className = 'stqa_ed_pick';
        box.innerHTML = '<h3>로어북</h3><strong>기본</strong><select class="text_pole"></select><strong>함께 쓰기</strong>';
        const select = box.querySelector('select');
        select.append(new Option('없음', ''), ...[...new Set([...names, ...(now ? [now] : [])])].map(name => new Option(name, name)));
        select.value = now;
        const before = extraBooks();
        const extra = tickList([...new Set([...names, ...before])].map(name => ({ id: name, name })), before);
        box.append(extra.box);
        const answer = await new Popup(box, POPUP_TYPE.CONFIRM, '', {
            okButton: '확인', cancelButton: '취소',
            customButtons: [
                ...(now && names.includes(now) ? [{ text: '열기', result: POPUP_RESULT.CUSTOM1 }] : []),
                ...(inside ? [{ text: '카드에서 꺼내기', result: POPUP_RESULT.CUSTOM2 }] : []),
            ],
        }).show();
        if (answer === POPUP_RESULT.CUSTOM2) {
            await takeBookOut(inside, names);
            return;
        }
        if (answer !== POPUP_RESULT.AFFIRMATIVE && answer !== POPUP_RESULT.CUSTOM1) {
            return;
        }
        const chosen = extra.chosen();
        JSON.stringify(chosen) === JSON.stringify(before) || setExtraBooks(chosen);
        select.value === now || linkWorld(select.value);
        drawHead();
        if (answer === POPUP_RESULT.CUSTOM1 && select.value) {
            afterwards = () => worldInfo.openWorldInfoEditor(select.value);
            await popup.completeAffirmative();
        }
    }
    function linkWorld(name) {
        mergeInto(card, KEPT.world.write(name));
        change('world', name);
    }
    async function takeBookOut(book, names) {
        const name = book.name || `${card.name}'s Lorebook`;
        if (names.includes(name) && !await Popup.show.confirm('같은 이름의 로어북이 있습니다', `${escapeHtml(name)} 로어북을 덮어씁니다.`)) {
            return;
        }
        await ctx().saveWorldInfo(name, ctx().convertCharacterBook(book), true);
        await ctx().updateWorldInfoList();
        linkWorld(name);
        drawHead();
        toastr.success(`"${escapeHtml(name)}" 로어북을 꺼내 연결했습니다.`, TITLE);
    }

    /** The personas that come with this character. */
    async function pickPersonas() {
        const about = settings().persona_descriptions ?? {};
        const items = Object.entries(settings().personas ?? {}).filter(([id]) => about[id])
            .map(([id, name]) => ({ id, name: name || id, image: ctx().getThumbnailUrl('persona', id) }));
        const before = connected();
        const list = tickList(items, before);
        const box = document.createElement('div');
        box.className = 'stqa_ed_pick';
        box.innerHTML = '<h3>연결할 페르소나</h3>';
        box.append(list.box);
        if (await new Popup(box, POPUP_TYPE.CONFIRM, '', { okButton: '확인', cancelButton: '취소' }).show() !== POPUP_RESULT.AFFIRMATIVE) {
            return;
        }
        const chosen = list.chosen();
        for (const { id } of items) {
            if (chosen.includes(id) !== before.includes(id)) {
                const others = (about[id].connections ?? []).filter(one => !isMine(one));
                about[id].connections = chosen.includes(id) ? [...others, { type: 'character', id: avatar }] : others;
            }
        }
        ctx().saveSettingsDebounced();
        (await import('../../../personas.js')).updatePersonaConnectionsAvatarList?.();
        drawHead();
    }

    /** What the ⋯ rows depend on: whether it is the start screen's helper, and where the card came from. */
    async function readDeeds() {
        const welcome = await import('../../../welcome-screen.js');
        find('[data-act="helper"]').classList.toggle('stqa_ed_on', welcome.getPermanentAssistantAvatar() === avatar);
        const id = await refreshed();
        find('[data-act="source"]').hidden = id < 0 || !ctx().getCharacterSource(id);
    }

    /** Another card in this one's place: its chats stay, with the star; what was written here goes. */
    async function replaceCard() {
        const id = await refreshed();
        if (id < 0) {
            return;
        }
        const source = ctx().getCharacterSource(id);
        const choice = await new Popup('<h3>카드 교체</h3><div>새 카드로 교체할까요? 현재 카드의 수정 내용은 사라지고 채팅은 유지됩니다.</div>', POPUP_TYPE.TEXT, '', {
            okButton: '취소',
            customButtons: [{ text: '파일', result: POPUP_RESULT.CUSTOM1 }, { text: '주소', result: POPUP_RESULT.CUSTOM2 }],
        }).show();
        // (And the pictures chat-photo.js keeps with the card, which its chats go by)
        const photos = ctx().characters[id].data?.extensions?.stqa_photos;
        const kept = { chat: ctx().characters[id].chat, fav: isFav(ctx().characters[id]), photos: Array.isArray(photos) && photos.length ? { stqa_photos: photos } : {} };
        if (choice === POPUP_RESULT.CUSTOM1) {
            const file = await pickFile('.png,.json,.yaml,.yml,.charx,.byaf');
            if (!file) {
                return;
            }
            const form = new FormData();
            form.append('avatar', file);
            form.append('file_type', file.name.split('.').pop().toLowerCase());
            form.append('user_name', ctx().name1);
            form.append('preserved_name', avatar);
            const response = await fetch('/api/characters/import', { method: 'POST', headers: ctx().getRequestHeaders({ omitContentType: true }), body: form });
            const result = response.ok ? await response.json() : null;
            if (!result?.file_name || result.error) {
                throw new Error(result?.error ? 'The card could not be read' : `HTTP ${response.status}`);
            }
        } else if (choice === POPUP_RESULT.CUSTOM2) {
            const url = String(await Popup.show.input('카드 주소', '', source) || '').trim();
            if (!url) {
                return;
            }
            await ctx().importFromExternalUrl(url, { preserveFileName: avatar });
        } else {
            return;
        }
        await post('/api/characters/merge-attributes', { avatar, chat: kept.chat, fav: kept.fav, data: { extensions: { fav: kept.fav, ...kept.photos } } });
        await fetch(ctx().getThumbnailUrl('avatar', avatar), { cache: 'reload' }).catch(() => {});
        await fetch(`/characters/${encodeURIComponent(avatar)}`, { cache: 'reload' }).catch(() => {});
        versions.set(avatar, Date.now().toString(36));
        touched = true;
        afterwards = () => editCharacterCard(avatar);
        await popup.completeAffirmative();
    }

    async function exportCard() {
        const photos = photosNow();
        const content = document.createElement('div');
        content.innerHTML = '<h3>내보내기</h3>';
        let withPhotos = null;
        if (photos.length) {
            const line = document.createElement('label');
            line.className = 'checkbox_label stqa_ed_with';
            line.innerHTML = '<input type="checkbox" checked><span></span>';
            line.querySelector('span').textContent = `추가 사진 ${photos.length}장도 담기`;
            withPhotos = line.querySelector('input');
            content.append(line);
        }
        const choice = await new Popup(content, POPUP_TYPE.TEXT, '', {
            okButton: '취소',
            customButtons: [{ text: 'PNG', result: POPUP_RESULT.CUSTOM1 }, { text: 'JSON', result: POPUP_RESULT.CUSTOM2 }],
        }).show();
        const format = choice === POPUP_RESULT.CUSTOM1 ? 'png' : choice === POPUP_RESULT.CUSTOM2 ? 'json' : null;
        const taken = withPhotos?.checked ?? false;
        if (!format || !await flush()) {
            return;
        }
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

    const ACTS = {
        close: () => popup.completeAffirmative(),
        picture: showPictures,
        rename,
        world: pickWorld,
        export: exportCard,
        star: async () => {
            const character = mine();
            character && await toggleFav(character);
            touched = true;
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
        persona: pickPersonas,
        replace: replaceCard,
        more: (target) => {
            const deeds = find('.stqa_ed_deeds');
            deeds.hidden = !deeds.hidden;
            target.classList.toggle('stqa_ed_open', !deeds.hidden);
            // (Not waited for: the sheet can be used meanwhile)
            deeds.hidden || readDeeds().catch(error => console.warn(`[${MODULE}] Card not looked up`, error));
        },
        'card-tags': async () => {
            const id = await refreshed();
            const names = id < 0 ? [] : (ctx().characters[id].tags ?? []).map(tag => tag.trim()).filter(Boolean);
            const { tagMap = {}, tags = [] } = ctx();
            const own = new Set((tagMap[avatar] ?? []).map(one => tags.find(tag => tag.id === one)?.name.toLowerCase()));
            if (!names.some(name => !own.has(name.toLowerCase()))) {
                toastr.info('카드에서 더 가져올 태그가 없습니다.', TITLE);
                return;
            }
            const { tag_import_setting: ways } = await import('../../../tags.js');
            await ctx().importTags(ctx().characters[id], { importSetting: ways.ASK });
            drawTags();
        },
        'to-persona': async () => {
            const id = await refreshed();
            id >= 0 && await (await import('../../../personas.js')).convertCharacterToPersona(id);
        },
        helper: async (target) => {
            const welcome = await import('../../../welcome-screen.js');
            welcome.assignCharacterAsAssistant(ctx().characters.findIndex(character => character.avatar === avatar));
            target.classList.toggle('stqa_ed_on', welcome.getPermanentAssistantAvatar() === avatar);
        },
        source: async () => {
            const url = ctx().getCharacterSource(ctx().characters.findIndex(character => character.avatar === avatar));
            if (/^https?:\/\//i.test(url) && await Popup.show.confirm('받은 곳 열기', escapeHtml(url))) {
                window.open(url, '_blank', 'noopener');
            }
        },
        note: () => {
            drawNote(noteField.hidden);
            noteField.hidden || noteField.focus();
        },
        tab: (target) => {
            const { tab } = target.dataset;
            for (const one of root.querySelectorAll('[data-tab]')) {
                one.classList.toggle('stqa_ed_tab_on', one.dataset.tab === tab);
            }
            for (const part of root.querySelectorAll('[data-part]')) {
                part.hidden = part.dataset.part !== tab;
            }
            // (Scrolled down: the new tab from its top)
            const scroll = find('.stqa_ed_scroll');
            const top = target.parentElement.previousElementSibling.offsetHeight ? target.parentElement.previousElementSibling : find('.stqa_ed_acts');
            scroll.scrollTop = Math.min(scroll.scrollTop, top.offsetTop + top.offsetHeight - scroll.offsetTop);
        },
        'first-move': (target) => {
            const to = shown + Number(target.dataset.by);
            if (to < 0 || to >= firsts.length) {
                return;
            }
            [firsts[shown], firsts[to]] = [firsts[to], firsts[shown]];
            shown = to;
            if (!Math.min(to, to - Number(target.dataset.by))) {
                change('first_mes', firsts[0]);
                countSoon('first_mes', firsts[0], 'first_own');
            }
            saveFirsts();
            drawPager();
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
            toastr.error('처리하지 못했습니다.', TITLE);
        } finally {
            acting = false;
        }
    });

    popup = new Popup(root, POPUP_TYPE.TEXT, '', {
        okButton: '닫기', wide: true, large: true,
        // Closed only once everything typed is saved (or the user lets it go)
        onClosing: async () => gone || await flush() || Boolean(await Popup.show.confirm('저장하지 못했습니다', '창을 닫으면 저장하지 않은 내용이 사라집니다.', { okButton: '저장하지 않고 닫기', cancelButton: '계속 편집' })),
    });
    popup.dlg.classList.add('stqa_ed_dialog');
    await popup.show();
    if (gone) {
        return;
    }
    if (!touched) {
        await afterwards?.();
        return;
    }
    const script = await import('../../../../script.js');
    await script.getOneCharacter?.(avatar);
    const { eventSource, eventTypes, characters } = ctx();
    const id = characters.findIndex(character => character.avatar === avatar);
    id >= 0 && await eventSource.emit(eventTypes.CHARACTER_EDITED, { detail: { id, character: characters[id] } });
    await afterwards?.();
}
