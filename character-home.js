// The start screen as a character home: two tabs, the characters (found by name or tag, sorted,
// as cards or as a list) and the recent chats. It stands in the chat's place while ST shows its
// start screen; ST's own start screen stays in the page (hidden), and its recent chats are what
// the second tab lists and opens.
import { isOn } from './settings.js';
import { atStartScreen } from './util.js';
import { isFav, toggleFav, openTagPopup } from './char-list-tools.js';
import { openChatPicker } from './chat-picker.js';
import { withOwnChatDeletes } from './message-trash.js';

const ctx = () => SillyTavern.getContext();
const TITLE = '편의성 모음';
// Cards drawn at a time: more come as the end of the list scrolls into view
const STEP = 30;
// How the home was left (tab, order, cards or list): kept in this browser
const VIEW_KEY = 'stqa_home_view';
// ST's own setting of how many recent chats its start screen keeps (in the account's storage)
const RECENT_KEY = 'recentChatsSettings';
const AMOUNTS = Object.freeze([10, 15, 20, 30, 50, 100]);
const ORDERS = Object.freeze([['recent', '최근순'], ['name', '이름순'], ['new', '추가순'], ['size', '대화량순'], ['random', '무작위']]);
const MORE = Object.freeze([
    ['character_import_button', 'fa-file-import', '파일 불러오기'],
    ['external_import_button', 'fa-link', 'URL 가져오기'],
    ['rm_button_create', 'fa-user-plus', '캐릭터 생성'],
    ['rm_button_group_chats', 'fa-users', '그룹 만들기'],
]);
// Those that open ST's own editor (in its character panel, shown straight away: not its list)
const EDITORS = Object.freeze(['rm_button_create', 'rm_button_group_chats']);
let cleanup;

function readView() {
    try {
        const view = JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}');
        return {
            tab: view.tab === 'recent' ? 'recent' : 'chars',
            order: ORDERS.some(([id]) => id === view.order) ? view.order : 'recent',
            list: view.list === true,
        };
    } catch {
        return { tab: 'chars', order: 'recent', list: false };
    }
}

function iconButton(icon, title, text = '') {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = title;
    button.setAttribute('aria-label', title);
    const glyph = document.createElement('i');
    glyph.className = `fa-solid ${icon}`;
    button.append(glyph);
    if (text) {
        const words = document.createElement('span');
        words.textContent = text;
        button.append(words);
    }
    return button;
}

/**
 * How far below the middle of its line a font draws something (px; above: negative). A box is
 * centred by its line, not by what is drawn in it, so an icon and the words beside it sit level
 * only once each is moved back by this much.
 */
function drawnOff(font, sample) {
    const measured = document.createElement('canvas').getContext('2d');
    measured.font = font;
    const size = measured.measureText(sample);
    if (!('fontBoundingBoxAscent' in size)) {
        return 0;
    }
    const drawn = (size.actualBoundingBoxAscent - size.actualBoundingBoxDescent) / 2;
    const line = (size.fontBoundingBoxAscent - size.fontBoundingBoxDescent) / 2;
    return line - drawn;
}

/** The home's icons and words set level (measured in the fonts the page really draws them in). */
function levelIcons(root) {
    const words = root.querySelector('.stqa_h_filters button');
    const icon = words?.querySelector('i');
    if (!words || !icon) {
        return;
    }
    const fontOf = (element) => {
        const style = getComputedStyle(element);
        return `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    };
    // (An icon's own glyph, as its font has it; Korean words, as these buttons have)
    const glyph = getComputedStyle(icon, '::before').content.replace(/["']/g, '');
    root.style.setProperty('--stqa-icon-nudge', `${(-drawnOff(fontOf(icon), glyph || '\uf005')).toFixed(2)}px`);
    root.style.setProperty('--stqa-text-nudge', `${(-drawnOff(fontOf(words), '전체즐겨찾기그룹태그')).toFixed(2)}px`);
}

/** One of ST's own character buttons pressed (the character panel opened first where it lives there). */
function openNative(id) {
    const target = document.getElementById(id);
    if (!target) {
        toastr.info('이 버전에서는 쓸 수 없습니다.', TITLE);
        return;
    }
    target.click();
    EDITORS.includes(id) && openEditorPanel();
}

/** ST's character panel brought up, showing whatever editor it is on (never its list). */
function openEditorPanel() {
    const panel = document.getElementById('right-nav-panel');
    panel?.classList.contains('openDrawer') || document.getElementById('rightNavDrawerIcon')?.click();
}

// What the home's own editor shows of a card: [field, label, rows, kept only in the card's "data"]
const EDIT_FIELDS = Object.freeze([
    ['description', '설명', 8],
    ['first_mes', '첫 메시지', 8],
    ['personality', '성격 요약', 3],
    ['scenario', '시나리오', 3],
    ['mes_example', '예시 대화', 5],
    ['creator_notes', '제작자 노트', 3, true],
    ['system_prompt', '시스템 프롬프트', 3, true],
    ['post_history_instructions', '마무리 지시', 3, true],
]);

/** ST's own editor for a character: the character is picked (its chat opens), then its panel brought up. */
async function openNativeEditor(avatar) {
    const context = ctx();
    const id = context.characters.findIndex(character => character.avatar === avatar);
    if (id < 0) {
        return;
    }
    await context.selectCharacterById(id);
    // (Asked for a few times: ST closes its panels while it opens a chat)
    for (const wait of [0, 250, 600, 1200]) {
        await new Promise(resolve => setTimeout(resolve, wait));
        if (ctx().characters[ctx().characterId]?.avatar !== avatar) {
            return;
        }
        openEditorPanel();
    }
}

/**
 * A character's texts edited in a window of the home's own, without opening the character (so no
 * chat is opened): the card is read from the server, and what was changed is written into it. The
 * rest (picture, name, greetings, lorebook…) is ST's editor's, one button away.
 */
async function editCharacter(avatar) {
    const context = ctx();
    const { Popup, POPUP_TYPE, POPUP_RESULT } = context;
    // (The character that is open is edited in ST's own form: two editors would overwrite each other)
    if (context.characters[context.characterId]?.avatar === avatar) {
        openEditorPanel();
        return;
    }
    const headers = context.getRequestHeaders();
    const response = await fetch('/api/characters/get', { method: 'POST', headers, body: JSON.stringify({ avatar_url: avatar }) }).catch(() => null);
    const card = response?.ok ? await response.json().catch(() => null) : null;
    if (!card) {
        toastr.error('캐릭터를 읽지 못했습니다.', TITLE);
        return;
    }
    const read = (key, dataOnly) => String((dataOnly ? card.data?.[key] : card[key] ?? card.data?.[key]) ?? '');
    const form = document.createElement('div');
    form.className = 'stqa_h_editor';
    form.innerHTML = '<h3></h3>';
    form.querySelector('h3').textContent = card.name ?? '';
    for (const [key, label, rows, dataOnly] of EDIT_FIELDS) {
        const field = document.createElement('label');
        field.innerHTML = `<span></span><textarea class="text_pole" rows="${rows}"></textarea>`;
        field.querySelector('span').textContent = label;
        const area = field.querySelector('textarea');
        area.dataset.key = key;
        area.value = read(key, dataOnly);
        form.append(field);
    }
    const result = await new Popup(form, POPUP_TYPE.CONFIRM, '', {
        okButton: '저장', cancelButton: '취소', wide: true, large: true, allowVerticalScrolling: true,
        customButtons: [{ text: 'ST 편집 화면 (채팅 열림)', result: POPUP_RESULT.CUSTOM1 }],
    }).show();
    if (result === POPUP_RESULT.CUSTOM1) {
        await openNativeEditor(avatar);
        return;
    }
    if (result !== POPUP_RESULT.AFFIRMATIVE) {
        return;
    }
    // Only what was changed is sent, to be merged into the card
    const update = { avatar, data: {} };
    for (const [key, , , dataOnly] of EDIT_FIELDS) {
        const value = form.querySelector(`textarea[data-key="${key}"]`).value;
        if (value === read(key, dataOnly)) {
            continue;
        }
        update.data[key] = value;
        if (key === 'creator_notes') {
            update.creatorcomment = value;
        } else if (!dataOnly) {
            update[key] = value;
        }
    }
    if (!Object.keys(update.data).length) {
        return;
    }
    const saved = await fetch('/api/characters/merge-attributes', { method: 'POST', headers, body: JSON.stringify(update) }).catch(() => null);
    if (!saved?.ok) {
        toastr.error('저장하지 못했습니다.', TITLE);
        return;
    }
    // ST's own copy of the card read anew (it would write the old texts back otherwise)
    const script = await import('../../../../script.js');
    await (typeof script.getOneCharacter === 'function' ? script.getOneCharacter(avatar) : context.getCharacters());
    toastr.info('저장했습니다.', TITLE);
}

// The full picture in place of the thumbnail (프로필 사진 고화질 on): fetched once the card is on
// screen, shown once it is decoded
const fullPictures = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) {
            continue;
        }
        fullPictures.unobserve(target);
        const full = target.dataset.full;
        const picture = new Image();
        picture.src = full;
        picture.decode().then(() => target.isConnected && isOn('hdAvatars') && (target.src = full), () => {});
    }
}, { rootMargin: '300px' });

function pictureOf(avatar, big) {
    const img = new Image();
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = '';
    img.src = ctx().getThumbnailUrl('avatar', avatar);
    img.onerror = () => img.remove();
    if (big && isOn('hdAvatars')) {
        img.dataset.full = `/characters/${encodeURIComponent(avatar)}`;
        fullPictures.observe(img);
    }
    return img;
}

function build(chat) {
    const view = readView();
    const root = document.createElement('section');
    root.id = 'stqa_home';
    root.innerHTML = `
        <div class="stqa_h_top">
            <div class="stqa_h_tabs" role="tablist">
                <button type="button" role="tab" data-tab="chars">캐릭터 <small></small></button>
                <button type="button" role="tab" data-tab="recent">최근 채팅</button>
            </div>
        </div>
        <div class="stqa_h_more" hidden></div>
        <div class="stqa_h_pane" data-pane="chars">
            <div class="stqa_h_search">
                <label><i class="fa-solid fa-magnifying-glass"></i><input type="search" placeholder="이름, 태그" aria-label="이름, 태그로 찾기"></label>
                <label class="stqa_h_select"><i class="fa-solid fa-arrow-down-wide-short"></i><span></span><i class="fa-solid fa-chevron-down"></i><select aria-label="정렬"></select></label>
            </div>
            <div class="stqa_h_filters"></div>
            <div class="stqa_h_cards"></div>
            <div class="stqa_h_end"></div>
        </div>
        <div class="stqa_h_pane" data-pane="recent"><div class="stqa_h_chats"></div></div>`;
    const find = selector => root.querySelector(selector);
    const search = find('input');
    const order = find('.stqa_h_search select');
    const cards = find('.stqa_h_cards');
    const filters = find('.stqa_h_filters');
    const more = find('.stqa_h_more');
    const end = find('.stqa_h_end');
    const chats = find('.stqa_h_chats');
    order.append(...ORDERS.map(([id, name]) => new Option(name, id)));
    order.value = view.order;
    // A picker's own box is not shown (themes draw it their own way): the choice is written beside it
    const showChoice = select => (select.parentElement.querySelector('span').textContent = select.selectedOptions[0]?.textContent ?? '');
    showChoice(order);

    const save = () => localStorage.setItem(VIEW_KEY, JSON.stringify(view));

    // --- top: tabs, layout, more
    const layout = iconButton('fa-list', '목록으로 보기');
    const pick = iconButton('fa-square-check', '여러 개 고르기');
    const extra = iconButton('fa-ellipsis', '캐릭터 관리');
    const amountBox = document.createElement('label');
    amountBox.className = 'stqa_h_select';
    amountBox.innerHTML = '<i class="fa-solid fa-list-ol"></i><span></span><i class="fa-solid fa-chevron-down"></i><select aria-label="보일 개수"></select>';
    find('.stqa_h_top').append(pick, layout, amountBox, extra);
    extra.onclick = () => {
        more.hidden = !more.hidden;
        extra.setAttribute('aria-expanded', String(!more.hidden));
    };
    for (const [id, icon, label] of MORE) {
        if (!document.getElementById(id)) {
            continue;
        }
        const button = iconButton(icon, label, label);
        button.onclick = () => {
            extra.click();
            openNative(id);
        };
        more.append(button);
    }
    // What ST's character list did besides: several characters at once, and the tags themselves
    for (const [icon, label, run] of [
        ['fa-list-check', '일괄 편집', () => setPicking(true)],
        ['fa-tags', '태그 관리', async () => {
            await openTagPopup([]);
            update(true);
        }],
    ]) {
        const button = iconButton(icon, label, label);
        button.onclick = () => {
            extra.click();
            Promise.resolve(run()).catch(error => console.error('[st_quick_actions] Character home menu failed', error));
        };
        more.append(button);
    }
    function showLayout() {
        cards.classList.toggle('stqa_h_list', view.list);
        layout.firstChild.className = `fa-solid ${view.list ? 'fa-table-cells' : 'fa-list'}`;
        layout.title = view.list ? '카드로 보기' : '목록으로 보기';
        layout.setAttribute('aria-label', layout.title);
    }
    layout.onclick = () => {
        view.list = !view.list;
        save();
        showLayout();
        update();
    };
    function showTab() {
        for (const tab of root.querySelectorAll('[data-tab]')) {
            tab.setAttribute('aria-selected', String(tab.dataset.tab === view.tab));
        }
        for (const pane of root.querySelectorAll('[data-pane]')) {
            pane.hidden = pane.dataset.pane !== view.tab;
        }
        layout.hidden = pick.hidden = view.tab !== 'chars';
        amountBox.hidden = view.tab !== 'recent';
        view.tab === 'chars' || setPicking(false);
        view.tab === 'recent' && drawRecent();
        root.scrollTop = 0;
    }
    find('.stqa_h_tabs').onclick = (event) => {
        const tab = event.target.closest('[data-tab]');
        if (tab) {
            view.tab = tab.dataset.tab;
            save();
            showTab();
        }
    };

    // --- several characters picked (a tap on a card ticks it): starred, tagged, edited, deleted
    let picking = false;
    const picked = new Set();
    const bar = document.createElement('div');
    bar.className = 'stqa_h_bar';
    bar.hidden = true;
    bar.innerHTML = '<b></b>';
    const barButton = (icon, title, run) => {
        const button = iconButton(icon, title);
        button.onclick = () => Promise.resolve(run()).catch((error) => {
            console.error('[st_quick_actions] Character home action failed', error);
            toastr.error('하지 못했습니다.', TITLE);
        });
        bar.append(button);
        return button;
    };
    const pickedCharacters = () => ctx().characters.filter(character => picked.has(character.avatar));
    barButton('fa-star', '즐겨찾기', async () => {
        const list = pickedCharacters();
        const star = !list.every(isFav);
        for (const character of list) {
            isFav(character) === star || await toggleFav(character);
        }
        update(true);
    });
    barButton('fa-tag', '태그', async () => {
        picked.size && await openTagPopup([...picked]);
        update(true);
    });
    const editOne = barButton('fa-pen-to-square', '편집', async () => {
        await editCharacter([...picked][0]);
    });
    barButton('fa-trash', '삭제', async () => {
        const list = pickedCharacters();
        if (!list.length) {
            return;
        }
        const { Popup, POPUP_TYPE, POPUP_RESULT } = ctx();
        const content = document.createElement('div');
        content.innerHTML = '<h3>캐릭터 삭제</h3><div></div>';
        content.querySelector('div').textContent = `${list.length === 1 ? `"${list[0].name}"` : `${list.length}개`}을(를) 지웁니다. 되돌릴 수 없습니다.`;
        const popup = new Popup(content, POPUP_TYPE.CONFIRM, '', {
            okButton: '삭제', cancelButton: '취소',
            customInputs: [{ id: 'stqa_home_delete_chats', label: '채팅도 삭제', defaultState: true }],
        });
        if (await popup.show() !== POPUP_RESULT.AFFIRMATIVE) {
            return;
        }
        const deleteChats = Boolean(popup.inputResults?.get('stqa_home_delete_chats') ?? true);
        const { deleteCharacter } = await import('../../../../script.js');
        await withOwnChatDeletes(() => deleteCharacter(list.map(character => character.avatar), { deleteChats }));
        setPicking(false);
    });
    barButton('fa-copy', '복제', async () => {
        const list = pickedCharacters();
        let made = 0;
        for (const character of list) {
            const response = await fetch('/api/characters/duplicate', {
                method: 'POST',
                headers: ctx().getRequestHeaders(),
                body: JSON.stringify({ avatar_url: character.avatar }),
            });
            response.ok && made++;
        }
        await ctx().getCharacters?.();
        made === list.length ? toastr.info(`${made}개를 복제했습니다.`, TITLE) : toastr.warning(`${list.length}개 중 ${made}개만 복제했습니다.`, TITLE);
        update(true);
    });
    const pickAll = barButton('fa-check-double', '보이는 것 모두 고르기', () => {
        const all = entries.filter(entry => !entry.group).map(entry => entry.item.avatar);
        const every = all.length && all.every(avatar => picked.has(avatar));
        every ? picked.clear() : all.forEach(avatar => picked.add(avatar));
        showPicked();
        update(true);
    });
    barButton('fa-xmark', '닫기', () => setPicking(false));
    root.append(bar);
    function showPicked() {
        bar.querySelector('b').textContent = `${picked.size}개`;
        editOne.disabled = picked.size !== 1;
        for (const button of bar.querySelectorAll('button:not(:last-child)')) {
            button === editOne || button === pickAll || (button.disabled = !picked.size);
        }
    }
    function setPicking(on, first = null) {
        if (picking === on && !first) {
            return;
        }
        picking = on;
        picked.clear();
        first && picked.add(first);
        bar.hidden = !on;
        root.classList.toggle('stqa_h_picking', on);
        pick.setAttribute('aria-pressed', String(on));
        showPicked();
        update(true);
    }
    pick.onclick = () => setPicking(!picking);

    // --- characters
    let mode = 'all';
    let tag = '';
    let entries = [];
    let drawn = 0;
    const ranks = new Map();
    const modes = [['all', 'fa-border-all', '전체'], ['fav', 'fa-star', '즐겨찾기'], ['group', 'fa-user-group', '그룹']].map(([id, icon, name]) => {
        const button = iconButton(icon, name, name);
        button.onclick = () => {
            mode = id;
            tag = '';
            update();
        };
        filters.append(button);
        return [id, button];
    });
    const tagMenu = document.createElement('select');
    tagMenu.setAttribute('aria-label', '태그로 거르기');
    const tagBox = document.createElement('label');
    tagBox.className = 'stqa_h_select';
    tagBox.innerHTML = '<i class="fa-solid fa-tag"></i><span></span><i class="fa-solid fa-chevron-down"></i>';
    tagBox.append(tagMenu);
    filters.append(tagBox);
    tagMenu.onchange = () => {
        tag = tagMenu.value;
        update();
    };

    function card(entry) {
        const { item, group, labels } = entry;
        const tile = document.createElement('article');
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'stqa_h_open';
        open.title = item.name;
        const text = document.createElement('span');
        text.innerHTML = '<strong></strong><small></small>';
        text.firstChild.textContent = item.name;
        text.lastChild.textContent = group ? `${item.members.length}명` : labels.join(' · ');
        const frame = document.createElement('span');
        frame.className = 'stqa_h_pic';
        const avatar = group ? item.members[0] : item.avatar;
        avatar && frame.append(pictureOf(avatar, !view.list));
        // The picture is the card, the name under it; at the picture's corner one small button
        // that unfolds, where it is, into star, tag and edit (a list row shows the three as they are)
        open.append(frame);
        const shot = document.createElement('div');
        shot.className = 'stqa_h_shot';
        shot.append(open);
        const foot = document.createElement('div');
        foot.className = 'stqa_h_foot';
        text.className = 'stqa_h_name';
        text.onclick = () => open.click();
        foot.append(text);
        const uid = group ? null : item.avatar;
        tile.classList.toggle('stqa_h_ticked', Boolean(uid) && picked.has(uid));
        // (A long press on a card: picking starts with it)
        open.oncontextmenu = (event) => {
            if (uid && !picking) {
                event.preventDefault();
                setPicking(true, uid);
            }
        };
        open.onclick = async () => {
            const context = ctx();
            if (picking) {
                if (uid) {
                    picked.has(uid) ? picked.delete(uid) : picked.add(uid);
                    tile.classList.toggle('stqa_h_ticked', picked.has(uid));
                    showPicked();
                }
                return;
            }
            if (group) {
                await context.openGroupChat(item.id);
                return;
            }
            const id = context.characters.findIndex(character => character.avatar === item.avatar);
            if (id < 0) {
                update();
            } else if (isOn('chatPicker')) {
                await openChatPicker(id);
            } else {
                await context.selectCharacterById(id);
            }
        };
        tile.append(shot, foot);
        if (!group) {
            const star = iconButton('fa-star', '즐겨찾기');
            star.className = 'stqa_h_star';
            star.setAttribute('aria-pressed', String(isFav(item)));
            star.onclick = async () => {
                star.disabled = true;
                await toggleFav(item);
                star.disabled = false;
                star.setAttribute('aria-pressed', String(isFav(item)));
                mode === 'fav' && update(true);
            };
            const edit = iconButton('fa-tag', '태그');
            edit.className = 'stqa_h_tag';
            edit.onclick = async () => {
                await openTagPopup([item.avatar]);
                update(true);
            };
            const change = iconButton('fa-user-pen', '캐릭터 편집');
            change.className = 'stqa_h_edit';
            change.onclick = () => editCharacter(item.avatar).catch((error) => {
                console.error('[st_quick_actions] Character edit failed', error);
                toastr.error('하지 못했습니다.', TITLE);
            });
            const tools = document.createElement('div');
            tools.className = 'stqa_h_tools';
            tools.append(star, edit, change);
            const more = iconButton('fa-ellipsis-vertical', '즐겨찾기 · 태그 · 편집');
            more.className = 'stqa_h_more_button';
            more.onclick = () => {
                cards.querySelectorAll('.stqa_h_tooling').forEach(other => other.classList.remove('stqa_h_tooling'));
                tile.classList.add('stqa_h_tooling');
            };
            shot.append(more, tools);
        }
        return tile;
    }

    // (A tap anywhere else folds a card's buttons back into its one)
    root.addEventListener('click', (event) => {
        event.target.closest('.stqa_h_more_button, .stqa_h_tools')
            || cards.querySelectorAll('.stqa_h_tooling').forEach(tile => tile.classList.remove('stqa_h_tooling'));
    });

    function drawMore() {
        if (drawn >= entries.length) {
            return;
        }
        cards.append(...entries.slice(drawn, drawn + STEP).map(card));
        drawn += STEP;
    }
    const pager = new IntersectionObserver(found => found.some(entry => entry.isIntersecting) && drawMore(), { root, rootMargin: '400px' });
    pager.observe(end);

    /** The cards drawn anew. `keep`: as far down as they were, the list staying where it is. */
    function update(keep = false) {
        const top = root.scrollTop;
        const shown = keep === true ? Math.max(drawn, STEP) : STEP;
        const { characters, groups = [], tagMap = {}, tags = [] } = ctx();
        const names = new Map(tags.map(one => [String(one.id), one.name]));
        tagMenu.replaceChildren(new Option('태그', ''), ...tags.map(one => new Option(one.name, one.id)));
        tagMenu.value = tag;
        tagBox.classList.toggle('stqa_h_picked', Boolean(tag));
        showChoice(tagMenu);
        modes.forEach(([id, button]) => button.setAttribute('aria-pressed', String(id === mode)));
        const query = search.value.trim().toLowerCase();
        const group = mode === 'group';
        entries = [];
        for (const item of group ? groups : characters) {
            if (mode === 'fav' && !isFav(item)) {
                continue;
            }
            const uid = group ? item.id : item.avatar;
            const ids = (tagMap[uid] ?? []).map(String);
            if (tag && !ids.includes(tag)) {
                continue;
            }
            const labels = ids.map(id => names.get(id)).filter(Boolean);
            if (query && ![item.name, ...labels].some(word => String(word).toLowerCase().includes(query))) {
                continue;
            }
            view.order === 'random' && !ranks.has(uid) && ranks.set(uid, Math.random());
            entries.push({ group, item, labels, uid });
        }
        entries.sort((a, b) => {
            if (view.order === 'name') {
                return a.item.name.localeCompare(b.item.name, 'ko');
            }
            if (view.order === 'random') {
                return ranks.get(a.uid) - ranks.get(b.uid);
            }
            if (view.order === 'new') {
                return String(b.item.create_date ?? '').localeCompare(String(a.item.create_date ?? ''), 'en', { numeric: true });
            }
            const field = view.order === 'size' ? 'chat_size' : 'date_last_chat';
            return Number(b.item[field] || 0) - Number(a.item[field] || 0);
        });
        find('[data-tab="chars"] small').textContent = characters.length;
        // (Characters gone meanwhile are no longer picked)
        for (const avatar of [...picked]) {
            characters.some(character => character.avatar === avatar) || picked.delete(avatar);
        }
        drawn = 0;
        cards.replaceChildren();
        if (entries.length) {
            cards.append(...entries.slice(0, shown).map(card));
            drawn = shown;
        } else {
            cards.textContent = '없음';
        }
        root.scrollTop = keep === true ? top : 0;
    }
    search.oninput = () => update();
    order.onchange = () => {
        showChoice(order);
        view.order = order.value;
        save();
        update();
    };

    // --- recent chats: ST's own rows, listed here; a tap is a tap on ST's row. How many: ST's own
    // setting (its start screen keeps that many), changed here and its start screen drawn anew
    const amount = amountBox.querySelector('select');
    const recentSettings = () => {
        try {
            return JSON.parse(ctx().accountStorage?.getItem(RECENT_KEY) ?? '{}') ?? {};
        } catch {
            return {};
        }
    };
    const shownAmount = Math.max(1, parseInt(recentSettings().maxDisplayed) || 15);
    amount.append(...[...new Set([...AMOUNTS, shownAmount])].sort((a, b) => a - b).map(number => new Option(`${number}개`, number)));
    amount.value = shownAmount;
    showChoice(amount);
    amount.onchange = async () => {
        showChoice(amount);
        const kept = recentSettings();
        const max = Number(amount.value);
        ctx().accountStorage?.setItem(RECENT_KEY, JSON.stringify({ maxDisplayed: max, collapsedDisplayed: Math.min(max, parseInt(kept.collapsedDisplayed) || 3) }));
        try {
            const screen = await import('../../../welcome-screen.js');
            atStartScreen() && await screen.openWelcomeScreen({ force: true, expand: true });
        } catch (error) {
            console.warn('[st_quick_actions] Start screen not drawn anew', error);
            toastr.info('새로고침하면 바뀝니다.', TITLE);
        }
    };

    function drawRecent() {
        const rows = [...chat.querySelectorAll('.welcomePanel .recentChat')];
        chats.replaceChildren(...rows.map((row) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'stqa_h_chat';
            button.innerHTML = '<span class="stqa_h_pic"></span><span><strong></strong><small></small><em></em></span><time></time>';
            const { avatar, group } = row.dataset;
            const members = group ? ctx().groups?.find(one => String(one.id) === group)?.members : null;
            const picture = avatar || members?.[0];
            picture && button.firstChild.append(pictureOf(picture, false));
            const [name, , chatName] = row.querySelector('.chatName')?.children ?? [];
            button.querySelector('strong').textContent = name?.textContent.trim() ?? '';
            button.querySelector('small').textContent = chatName?.textContent.trim() ?? row.dataset.file ?? '';
            button.querySelector('em').textContent = row.querySelector('.chatMessage')?.textContent.trim().slice(0, 120) ?? '';
            button.querySelector('time').textContent = row.querySelector('.chatDate')?.textContent.trim() ?? '';
            button.onclick = () => row.isConnected && row.click();
            return button;
        }));
        rows.length || (chats.textContent = '없음');
    }

    showLayout();
    update();
    showTab();
    return { root, update, drawRecent: () => view.tab === 'recent' && drawRecent(), stop: () => pager.disconnect() };
}

export function applyCharacterHome() {
    if (cleanup && isOn('characterHome')) {
        return;
    }
    cleanup?.();
    const chat = document.getElementById('chat');
    if (!chat || !isOn('characterHome')) {
        return;
    }
    let home = null;
    let welcome = null;
    // ST's recent chats are filled in a moment after its start screen is drawn
    const recents = new MutationObserver(() => home?.drawRecent());
    const drop = () => {
        recents.disconnect();
        home?.stop();
        home?.root.remove();
        home = welcome = null;
    };
    const sync = () => {
        const panel = chat.querySelector(':scope > .welcomePanel');
        if (!panel || !atStartScreen()) {
            drop();
            return;
        }
        if (panel === welcome) {
            return;
        }
        drop();
        welcome = panel;
        home = build(chat);
        chat.before(home.root);
        // (Measured once it is in the page, and again when the page's fonts have come)
        const made = home.root;
        levelIcons(made);
        document.fonts?.ready?.then(() => made.isConnected && levelIcons(made));
        recents.observe(panel, { childList: true, subtree: true });
    };
    const refresh = () => home?.update(true);
    // ST's start screen drawn anew
    const observer = new MutationObserver(sync);
    observer.observe(chat, { childList: true });
    const { eventSource, eventTypes } = ctx();
    const events = [eventTypes.CHARACTER_PAGE_LOADED, eventTypes.CHARACTER_EDITED, eventTypes.CHARACTER_DELETED, eventTypes.GROUP_UPDATED].filter(Boolean);
    events.forEach(event => eventSource.on(event, refresh));
    eventSource.on(eventTypes.CHAT_CHANGED, sync);
    sync();
    cleanup = () => {
        observer.disconnect();
        events.forEach(event => eventSource.removeListener(event, refresh));
        eventSource.removeListener(eventTypes.CHAT_CHANGED, sync);
        drop();
        cleanup = null;
    };
}
