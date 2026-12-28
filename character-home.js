// The start screen as a character home, on one page: a search, the chats to go on with (cards passed
// sideways), the favourites, then every character (sorted, filtered, as cards or as a list). It
// stands in the chat's place while ST shows its start screen; ST's own start screen stays in the page
// (hidden), and its recent chats are what the first cards and the list of recent chats show and open.
import { isOn } from './settings.js';
import { atStartScreen, screenText } from './util.js';
import { isFav, toggleFav, openTagPopup } from './char-list-tools.js';
import { openChatPicker } from './chat-picker.js';
import { picture } from './icons.js';
import { editCharacterCard, deleteCharacters, duplicateCharacters } from './character-editor.js';
import { pictureVersion } from './character-pictures.js';

const ctx = () => SillyTavern.getContext();
const TITLE = '편의성 모음';
// Cards drawn at a time: more come as the end of the list scrolls into view
const STEP = 30;
// How the home was left (order, cards or list): kept in this browser
const VIEW_KEY = 'stqa_home_view';
// ST's own setting of how many recent chats its start screen keeps (in the account's storage)
const RECENT_KEY = 'recentChatsSettings';
const AMOUNTS = Object.freeze([10, 15, 20, 30, 50, 100]);
const ORDERS = Object.freeze([['recent', '최근순'], ['name', '이름순'], ['new', '추가순'], ['size', '대화량순'], ['random', '무작위']]);
const MORE = Object.freeze([
    ['character_import_button', 'download', '파일 불러오기'],
    ['external_import_button', 'link', 'URL 가져오기'],
    ['rm_button_create', 'person', '캐릭터 생성'],
    ['rm_button_group_chats', 'group', '그룹 만들기'],
]);
// Those that open ST's own editor (in its character panel, shown straight away: not its list)
const EDITORS = Object.freeze(['rm_button_create', 'rm_button_group_chats']);
let cleanup;
// The home drawn anew by us while its list of recent chats is open: open on it again
let reopenRecent = false;
// How the cards were left for a chat (what was searched for, the filter, how far down): the home
// made anew is put back there. Only while this page is open
let left = null;

function readView() {
    try {
        const view = JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}');
        return {
            order: ORDERS.some(([id]) => id === view.order) ? view.order : 'recent',
            list: view.list === true,
        };
    } catch {
        return { order: 'recent', list: false };
    }
}

/** A button: a picture (icons.js) and, if any, words. */
function iconButton(icon, title, text = '') {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = title;
    button.setAttribute('aria-label', title);
    button.innerHTML = picture(icon);
    if (text) {
        const words = document.createElement('span');
        words.textContent = text;
        button.append(words);
    }
    return button;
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

/** A picture as a few colours of its middle (3 : 4), to be told from another. */
function printOf(img) {
    const canvas = document.createElement('canvas');
    canvas.width = 12;
    canvas.height = 16;
    const brush = canvas.getContext('2d', { willReadFrequently: true });
    const { naturalWidth: width, naturalHeight: height } = img;
    const unit = Math.min(width / 3, height / 4);
    brush.drawImage(img, (width - unit * 3) / 2, (height - unit * 4) / 2, unit * 3, unit * 4, 0, 0, 12, 16);
    return brush.getImageData(0, 0, 12, 16).data;
}

// ST's own picture for a character without one (kept in the card itself, so only its looks tell)
let blankPrint;
const blankReady = () => (blankPrint ??= (async () => {
    const img = new Image();
    img.src = '/img/ai4.png';
    await img.decode();
    return (blankPrint = printOf(img));
})().catch(() => (blankPrint = [])));
// Thumbnails looked at already: true for the default picture
const blanks = new Map();

function isBlank(img, print) {
    try {
        const own = printOf(img);
        return print.length === own.length && own.reduce((sum, value, at) => sum + Math.abs(value - print[at]), 0) / own.length < 10;
    } catch {
        return false;
    }
}

/** The first letter of a name, for a character without a picture. */
function letterOf(name) {
    const letter = document.createElement('span');
    letter.className = 'stqa_h_letter';
    letter.textContent = String(name ?? '').match(/[\p{L}\p{N}]/u)?.[0] ?? '';
    return letter;
}

/** A character's picture put in its frame. */
function fillPicture(frame, avatar, name, big) {
    // (A picture changed in the editor: a new address, or the page keeps the old one)
    const version = avatar ? pictureVersion(avatar) : '';
    const address = avatar ? `${ctx().getThumbnailUrl('avatar', avatar)}${version ? `&${version}` : ''}` : '';
    if (!address || blanks.get(address)) {
        frame.replaceChildren(letterOf(name));
        return;
    }
    const img = new Image();
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = '';
    img.onerror = () => img.replaceWith(letterOf(name));
    img.addEventListener('load', async () => {
        if (!blanks.has(address)) {
            // (Known already but for the first pictures: told before this one is painted)
            blanks.set(address, isBlank(img, Array.isArray(blankPrint) || ArrayBuffer.isView(blankPrint) ? blankPrint : await blankReady()));
        }
        if (blanks.get(address)) {
            img.replaceWith(letterOf(name));
        } else if (big && isOn('hdAvatars')) {
            img.dataset.full = `/characters/${encodeURIComponent(avatar)}${version ? `?${version}` : ''}`;
            fullPictures.observe(img);
        }
    }, { once: true });
    img.src = address;
    frame.replaceChildren(img);
}

// A message's first words as the screen shows it, on one line (worked out once for each message)
const lines = new Map();
function lineOf(message) {
    if (!lines.has(message)) {
        lines.size > 200 && lines.clear();
        const said = message
            .replace(/<(think|thinking|thought)\b[^>]*>[\s\S]*?(<\/\1>|$)/gi, '')
            .replace(/^[\s\S]*?<\/think(ing)?>/i, '');
        lines.set(message, screenText(said, false, true)
            .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
            .replace(/^\s*(#{1,6}|>|[-*_]{3,})\s*/gm, '')
            .replace(/[*~`]+/g, '')
            .replace(/\s+/g, ' ').trim().slice(0, 140));
    }
    return lines.get(message);
}

/** How long ago, from ST's own words for the time (another language's: its short date as it is). */
function agoOf(long, short) {
    const found = String(long ?? '').match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})\D*?(오전|오후)?\s*(\d{1,2}):(\d{2})/);
    if (!found) {
        return short;
    }
    const [, year, month, day, half, hour, minute] = found;
    const hours = half ? (Number(hour) % 12) + (half === '오후' ? 12 : 0) : Number(hour);
    const then = new Date(Number(year), Number(month) - 1, Number(day), hours, Number(minute));
    const now = new Date();
    const minutes = Math.floor((now - then) / 60000);
    const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(then.getFullYear(), then.getMonth(), then.getDate())) / 86400000);
    if (minutes < 1) {
        return '방금';
    }
    if (minutes < 60) {
        return `${minutes}분 전`;
    }
    if (days < 1) {
        return `${Math.floor(minutes / 60)}시간 전`;
    }
    if (days < 7) {
        return days === 1 ? '어제' : `${days}일 전`;
    }
    return then.getFullYear() === now.getFullYear() ? `${month}월 ${day}일` : `${year}. ${month}. ${day}.`;
}

/** The colour seen behind the home (themes lay it on different things), or the windows' where it is a picture. */
function groundBehind(root) {
    const { left, top, width } = root.getBoundingClientRect();
    const layers = [];
    const seen = document.elementsFromPoint(left + width / 2, top + 4);
    // (What lies over the home is not looked at)
    for (const element of seen.includes(root) ? seen.slice(seen.indexOf(root)) : []) {
        const { backgroundColor, backgroundImage } = getComputedStyle(element);
        if (backgroundImage !== 'none') {
            break;
        }
        const alpha = backgroundColor === 'transparent' ? 0 : Number(backgroundColor.match(/[,/]\s*([\d.]+)\)$/)?.[1] ?? 1);
        const solid = !/^rgba|\//.test(backgroundColor) && backgroundColor !== 'transparent' || alpha === 1;
        if (solid || alpha > 0) {
            layers.push(`linear-gradient(${backgroundColor}, ${backgroundColor})`);
        }
        if (solid) {
            return layers.join(', ');
        }
    }
    return 'var(--SmartThemeBlurTintColor)';
}

function build(chat) {
    const view = readView();
    const root = document.createElement('section');
    root.id = 'stqa_home';
    root.innerHTML = `
        <div class="stqa_h_pane" data-pane="chars">
            <div class="stqa_h_head">
                <label class="stqa_h_find">${picture('search')}<input type="search" placeholder="이름, 태그" aria-label="이름, 태그로 찾기"></label>
            </div>
            <div class="stqa_h_more" hidden></div>
            <div class="stqa_h_go" hidden></div>
            <div class="stqa_h_favs" hidden></div>
            <div class="stqa_h_line">
                <div class="stqa_h_title"><strong></strong><small></small></div>
                <label class="stqa_h_select"><span></span>${picture('down')}<select aria-label="정렬"></select></label>
            </div>
            <div class="stqa_h_cards"></div>
            <div class="stqa_h_end"></div>
        </div>
        <div class="stqa_h_pane" data-pane="recent" hidden>
            <div class="stqa_h_line"><div class="stqa_h_title"><strong>최근 채팅</strong></div></div>
            <div class="stqa_h_chats"></div>
        </div>`;
    const find = selector => root.querySelector(selector);
    const search = find('input');
    const line = find('.stqa_h_line');
    const order = line.querySelector('select');
    // What is shown (all, the favourites, the groups, a tag): picked from a list folded behind an icon
    const sieve = iconButton('tag', '목록 필터');
    const tagList = document.createElement('div');
    tagList.className = 'stqa_h_tags';
    tagList.setAttribute('role', 'radiogroup');
    tagList.setAttribute('aria-label', '걸러 보기');
    const go = find('.stqa_h_go');
    const favs = find('.stqa_h_favs');
    const cards = find('.stqa_h_cards');
    const more = find('.stqa_h_more');
    const end = find('.stqa_h_end');
    const chats = find('.stqa_h_chats');
    order.append(...ORDERS.map(([id, name]) => new Option(name, id)));
    order.value = view.order;
    // A picker's own box is not shown (themes draw it their own way): the choice is written beside it
    const showChoice = select => (select.parentElement.querySelector('span').textContent = select.selectedOptions[0]?.textContent ?? '');
    showChoice(order);

    const save = () => localStorage.setItem(VIEW_KEY, JSON.stringify(view));

    // --- more: what is not needed every time
    const pick = iconButton('checkbox', '여러 개 고르기');
    const extra = iconButton('dots', '캐릭터 관리');
    const back = iconButton('left', '돌아가기');
    const recent = iconButton('clock', '최근 채팅');
    const layout = iconButton('list', '목록으로 보기');
    for (const button of [pick, extra, back, recent, layout, sieve]) {
        button.className = 'stqa_h_icon';
    }
    recent.onclick = () => showPane('recent');
    layout.onclick = () => {
        view.list = !view.list;
        save();
        showLayout();
        update();
    };
    const amountBox = document.createElement('label');
    amountBox.className = 'stqa_h_select';
    amountBox.innerHTML = `<span></span>${picture('down')}<select aria-label="표시할 채팅 수"></select>`;
    find('.stqa_h_head').append(recent, extra);
    line.append(sieve, layout, pick, tagList);
    find('[data-pane="recent"] .stqa_h_line').prepend(back);
    find('[data-pane="recent"] .stqa_h_line').append(amountBox);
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
        ['checklist', '일괄 편집', () => setPicking(true)],
        ['tag', '태그 관리', async () => {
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
        layout.title = view.list ? '카드로 보기' : '목록으로 보기';
        layout.setAttribute('aria-label', layout.title);
        layout.innerHTML = picture(view.list ? 'grid' : 'list');
    }
    let shownPane = 'chars';
    function showPane(name) {
        shownPane = name;
        for (const pane of root.querySelectorAll('[data-pane]')) {
            pane.hidden = pane.dataset.pane !== name;
        }
        name === 'chars' || setPicking(false);
        drawRecent();
        root.scrollTop = 0;
    }
    back.onclick = () => showPane('chars');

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
            toastr.error('처리하지 못했습니다.', TITLE);
        });
        bar.append(button);
        return button;
    };
    const pickedCharacters = () => ctx().characters.filter(character => picked.has(character.avatar));
    barButton('star', '즐겨찾기', async () => {
        const list = pickedCharacters();
        const star = !list.every(isFav);
        for (const character of list) {
            isFav(character) === star || await toggleFav(character);
        }
        update(true);
    });
    barButton('tag', '태그', async () => {
        picked.size && await openTagPopup([...picked]);
        update(true);
    });
    const editOne = barButton('pen', '편집', async () => {
        await editCharacterCard([...picked][0]);
    });
    barButton('trash', '삭제', async () => {
        const list = pickedCharacters();
        if (list.length && await deleteCharacters(list)) {
            setPicking(false);
        }
    });
    barButton('copy', '복제', async () => {
        await duplicateCharacters(pickedCharacters());
        update(true);
    });
    const pickAll = barButton('checklist', '현재 목록 전체 선택', () => {
        const all = entries.filter(entry => !entry.group).map(entry => entry.item.avatar);
        const every = all.length && all.every(avatar => picked.has(avatar));
        every ? picked.clear() : all.forEach(avatar => picked.add(avatar));
        showPicked();
        update(true);
    });
    barButton('close', '닫기', () => setPicking(false));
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
    // What is shown: 'all', 'fav', 'group', or 'tag:' and a tag's id
    let filter = 'all';
    let entries = [];
    let drawn = 0;
    const ranks = new Map(left?.ranks);
    let sieveDrawn = '';
    sieve.onclick = () => foldTags(!tagList.hidden);
    const outside = event => tagList.contains(event.target) || sieve.contains(event.target) || foldTags(true);
    /** The list of tags put away or shown (a tap elsewhere puts it away). */
    function foldTags(hidden) {
        tagList.hidden = hidden;
        sieve.setAttribute('aria-expanded', String(!hidden));
        document[hidden ? 'removeEventListener' : 'addEventListener']('pointerdown', outside, true);
    }
    foldTags(true);

    /** The filters, the chosen one filled (one that is gone: all again); a tap on it takes it off. Returns its name. */
    function drawSieve(tags) {
        const choices = [['all', '전체'], ['fav', '즐겨찾기'], ['group', '그룹'], ...tags.map(one => [`tag:${one.id}`, one.name])];
        choices.some(([id]) => id === filter) || (filter = 'all');
        const drawing = JSON.stringify(choices);
        if (drawing !== sieveDrawn) {
            sieveDrawn = drawing;
            tagList.replaceChildren(...choices.map(([id, name]) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.filter = id;
                button.setAttribute('role', 'radio');
                button.textContent = name;
                button.onclick = () => {
                    filter = filter === id ? 'all' : id;
                    foldTags(true);
                    update();
                };
                return button;
            }));
        }
        for (const button of tagList.children) {
            button.setAttribute('aria-checked', String(button.dataset.filter === filter));
        }
        sieve.classList.toggle('stqa_h_picked', filter !== 'all');
        return choices.find(([id]) => id === filter)[1];
    }

    /** A character (its chats to pick from, where that is on) or a group opened. */
    async function openItem(item, group) {
        const context = ctx();
        if (group) {
            // (As a tap on the group in ST's own list)
            const groupChats = await import('../../../group-chats.js');
            await groupChats.openGroupById(item.id);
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
    }

    // The favourites in a row, the ones talked to last first
    let favsDrawn = null;
    function drawFavs(hidden) {
        const list = ctx().characters.filter(isFav).sort((a, b) => Number(b.date_last_chat || 0) - Number(a.date_last_chat || 0));
        favs.hidden = hidden || !list.length;
        const drawing = JSON.stringify(list.map(item => [item.avatar, item.name, pictureVersion(item.avatar)]));
        if (drawing === favsDrawn) {
            return;
        }
        favsDrawn = drawing;
        favs.replaceChildren(...list.map((item) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.title = item.name;
            button.innerHTML = '<span class="stqa_h_pic"></span><span></span>';
            fillPicture(button.firstChild, item.avatar, item.name, true);
            button.children[1].textContent = item.name;
            button.onclick = () => openItem(item, false);
            return button;
        }));
    }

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
        fillPicture(frame, avatar, item.name, !view.list);
        // The picture is the card, the name under it; beside the name one small button that unfolds,
        // over the picture's corner, star, tag and edit (a list row shows the three as they are)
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
            if (picking) {
                if (uid) {
                    picked.has(uid) ? picked.delete(uid) : picked.add(uid);
                    tile.classList.toggle('stqa_h_ticked', picked.has(uid));
                    showPicked();
                }
                return;
            }
            await openItem(item, group);
        };
        tile.append(shot, foot);
        if (!group) {
            const star = iconButton('star', '즐겨찾기');
            star.className = 'stqa_h_star';
            // (A favourite card's star, before its name, pressed to take it off; the other is among the three)
            const mark = iconButton('star', '즐겨찾기');
            mark.className = 'stqa_h_mark';
            const showStar = () => [star, mark].forEach(button => button.setAttribute('aria-pressed', String(isFav(item))));
            showStar();
            star.onclick = mark.onclick = async () => {
                star.disabled = mark.disabled = true;
                await toggleFav(item);
                star.disabled = mark.disabled = false;
                showStar();
                // (This card shows the star now, not what the cards were drawn from)
                cardsShowing = '';
                if (filter === 'fav') {
                    update(true);
                    return;
                }
                // (The row of favourites come or gone above: the cards stay where they are)
                const before = cards.offsetTop;
                drawFavs(picking || Boolean(search.value.trim()));
                root.scrollTop += cards.offsetTop - before;
            };
            foot.prepend(mark);
            const edit = iconButton('tag', '태그');
            edit.className = 'stqa_h_tag';
            edit.onclick = async () => {
                await openTagPopup([item.avatar]);
                update(true);
            };
            const change = iconButton('pen', '캐릭터 편집');
            change.className = 'stqa_h_edit';
            change.onclick = () => editCharacterCard(item.avatar).catch((error) => {
                console.error('[st_quick_actions] Character edit failed', error);
                toastr.error('처리하지 못했습니다.', TITLE);
            });
            const tools = document.createElement('div');
            tools.className = 'stqa_h_tools';
            tools.append(star, edit, change);
            const more = iconButton('vdots', '즐겨찾기 · 태그 · 편집');
            more.className = 'stqa_h_more_button';
            more.onclick = () => {
                const open = tile.classList.contains('stqa_h_tooling');
                foldTools();
                tile.classList.toggle('stqa_h_tooling', !open);
            };
            shot.append(tools);
            foot.append(more);
        }
        return tile;
    }

    // (A touch anywhere else, or the list scrolled, folds a card's buttons back into its one)
    const foldTools = () => cards.querySelectorAll('.stqa_h_tooling').forEach(tile => tile.classList.remove('stqa_h_tooling'));
    const onTouchElsewhere = event => event.target.closest?.('.stqa_h_more_button, .stqa_h_tools, dialog') || foldTools();
    document.addEventListener('pointerdown', onTouchElsewhere, true);
    root.addEventListener('scroll', foldTools, { passive: true });

    function drawMore() {
        if (drawn >= entries.length) {
            return;
        }
        cards.append(...entries.slice(drawn, drawn + STEP).map(card));
        drawn += STEP;
        watchEnd();
    }
    const pager = new IntersectionObserver(found => found.some(entry => entry.isIntersecting) && drawMore(), { root, rootMargin: '400px' });
    pager.observe(end);
    // The heading takes a ground of its own only while it is held at the top with pictures passing under it
    const holder = new IntersectionObserver((found) => {
        for (const { target, boundingClientRect, rootBounds } of found) {
            const held = Boolean(rootBounds) && boundingClientRect.height > 0 && boundingClientRect.top < rootBounds.top;
            held && target.style.setProperty('--stqa_behind', groundBehind(root));
            target.classList.toggle('stqa_h_held', held);
        }
    }, { root, threshold: 1 });
    root.querySelectorAll('.stqa_h_line').forEach(one => holder.observe(one));
    /** The end looked at anew: still in sight after more came (a wide screen), nothing would tell of it again. */
    function watchEnd() {
        pager.unobserve(end);
        pager.observe(end);
    }

    let cardsShowing = '';
    let returning = null;
    /** The cards drawn anew. `keep`: as far down as they were, the list staying where it is. */
    function update(keep = false) {
        keep === true || (returning = null);
        const top = root.scrollTop;
        const shown = keep === true ? Math.max(drawn, STEP) : STEP;
        const { characters, groups = [], tagMap = {}, tags = [] } = ctx();
        const names = new Map(tags.map(one => [String(one.id), one.name]));
        const heading = drawSieve(tags);
        const tag = filter.startsWith('tag:') ? filter.slice(4) : '';
        const query = search.value.trim().toLowerCase();
        const group = filter === 'group';
        // Searching or picking: the characters alone (those in view staying where they are)
        const before = cards.offsetTop;
        go.hidden = Boolean(query) || picking || !go.children.length;
        drawFavs(Boolean(query) || picking);
        const moved = cards.offsetTop - before;
        entries = [];
        for (const item of group ? groups : characters) {
            if (filter === 'fav' && !isFav(item)) {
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
        line.querySelector('.stqa_h_title strong').textContent = heading;
        line.querySelector('.stqa_h_title small').textContent = entries.length;
        // (Characters gone meanwhile are no longer picked)
        for (const avatar of [...picked]) {
            characters.some(character => character.avatar === avatar) || picked.delete(avatar);
        }
        // What the cards show. Drawn anew for ST's own reasons (its list redrawn, a tag window
        // closed) with nothing of it changed: the cards stay, pictures and all
        const showing = JSON.stringify([view.list, picking, [...picked], isOn('hdAvatars'), entries.map(({ item, group: isGroup, labels, uid }) => [
            uid, item.name, labels, isGroup ? [item.members, pictureVersion(item.members?.[0])] : [isFav(item), pictureVersion(item.avatar)],
        ])]);
        if (keep !== true || showing !== cardsShowing || !entries.length) {
            cardsShowing = showing;
            drawn = 0;
            cards.replaceChildren();
            if (entries.length) {
                cards.append(...entries.slice(0, shown).map(card));
                drawn = shown;
            } else {
                cards.textContent = '없음';
            }
        }
        // (Sorted or filtered further down: from the first of them, not from the top of the page)
        root.scrollTop = keep === true ? top + moved : query ? 0 : Math.min(top, Math.max(0, cards.offsetTop - line.offsetHeight));
        watchEnd();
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
            reopenRecent = true;
            atStartScreen() && await screen.openWelcomeScreen({ force: true, expand: true });
        } catch (error) {
            console.warn('[st_quick_actions] Start screen not drawn anew', error);
            toastr.info('새로고침하면 최근 채팅 표시 개수가 바뀝니다.', TITLE);
        } finally {
            // (The home is made anew a moment after ST's screen is)
            setTimeout(() => (reopenRecent = false), 1500);
        }
    };

    /** What ST's row says of a chat. */
    function readRow(row) {
        const { avatar, group, file } = row.dataset;
        const members = group ? ctx().groups?.find(one => String(one.id) === group)?.members : null;
        const [name, , chatName] = row.querySelector('.chatName')?.children ?? [];
        const date = row.querySelector('.chatDate');
        return {
            avatar: avatar || members?.[0],
            name: name?.textContent.trim() ?? '',
            chatName: chatName?.textContent.trim() ?? file ?? '',
            // (The server's own words for a chat with nothing said in it)
            message: (row.querySelector('.chatMessage')?.textContent.trim() ?? '').replace(/^\[The (chat|message) is empty\]$/, ''),
            ago: agoOf(date?.title, date?.textContent.trim() ?? ''),
            count: row.querySelector('.counterBlock')?.textContent.trim() ?? '',
            // (ST's row pressed, whichever stands for the chat by then)
            open: () => (row.isConnected ? row : [...chat.querySelectorAll('.welcomePanel .recentChat')]
                .find(one => one.dataset.file === file && one.dataset.avatar === avatar && one.dataset.group === group))?.click(),
        };
    }

    // The chats to go on with, passed sideways
    let goDrawn = null;
    let goTimer = 0;
    function drawGo(list) {
        const drawing = JSON.stringify(list.map(one => [one.avatar, one.name, one.chatName, one.ago, one.count, one.message.length]));
        if (drawing !== goDrawn) {
            goDrawn = drawing;
            clearTimeout(goTimer);
            const words = [];
            go.replaceChildren(...list.map((one) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.title = one.chatName;
                button.innerHTML = `<span class="stqa_h_pic"></span><span><strong></strong><em></em><small><span></span>${picture('right')}</small></span>`;
                fillPicture(button.firstChild, one.avatar, one.name, true);
                button.querySelector('strong').textContent = one.name;
                button.querySelector('small span').textContent = [one.ago, Number(one.count) > 0 && `${one.count}개`].filter(Boolean).join(' · ');
                button.onclick = one.open;
                words.push(() => (button.querySelector('em').textContent = lineOf(one.message) || one.chatName));
                return button;
            }));
            // (The words of the cards in sight now, the others' one after another: long messages take time)
            words.splice(0, 2).forEach(write => write());
            const next = () => {
                words.shift()?.();
                words.length && (goTimer = setTimeout(next, 30));
            };
            goTimer = setTimeout(next, 200);
        }
        go.hidden = !list.length || picking || Boolean(search.value.trim());
    }

    function drawRecent() {
        const list = [...chat.querySelectorAll('.welcomePanel .recentChat')].map(readRow);
        drawGo(list);
        comeBack();
        if (shownPane !== 'recent') {
            return;
        }
        chats.replaceChildren(...list.map((one) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'stqa_h_chat';
            button.innerHTML = '<span class="stqa_h_pic"></span><span><strong></strong><small></small><em></em></span><time></time>';
            fillPicture(button.firstChild, one.avatar, one.name, false);
            button.querySelector('strong').textContent = one.name;
            button.querySelector('small').textContent = one.chatName;
            button.querySelector('em').textContent = lineOf(one.message);
            button.querySelector('time').textContent = one.ago;
            button.onclick = one.open;
            return button;
        }));
        list.length || (chats.textContent = '없음');
    }

    showLayout();
    if (left) {
        search.value = left.query;
        filter = left.filter;
        drawn = left.drawn;
    }
    update(Boolean(left));
    showPane(reopenRecent ? 'recent' : 'chars');
    // Being put back where it was left, until the page is touched or moved on: what comes in above
    // the cards meanwhile (the recent chats) doesn't push them away
    returning = reopenRecent ? null : left;
    /** As far down as it was left (told from the cards on, once they had been reached). */
    function comeBack() {
        if (returning) {
            root.scrollTop = returning.below > 0 ? cards.offsetTop + returning.below : returning.top;
        }
    }
    const settled = () => (returning = null);
    const settling = setTimeout(settled, 2000);
    ['pointerdown', 'wheel', 'keydown'].forEach(type => root.addEventListener(type, settled, { passive: true }));
    /** How it is left. */
    function leave() {
        const top = shownPane === 'chars' ? root.scrollTop : 0;
        left = returning ?? { query: search.value, filter, ranks, drawn, top, below: top && top - cards.offsetTop };
    }
    const stop = () => {
        pager.disconnect();
        clearTimeout(goTimer);
        clearTimeout(settling);
        document.removeEventListener('pointerdown', onTouchElsewhere, true);
    };
    return { root, update, drawRecent, comeBack, leave, stop };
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
    let waiting = 0;
    const recents = new MutationObserver(() => {
        clearTimeout(waiting);
        waiting = setTimeout(() => home?.drawRecent(), 50);
    });
    const drop = () => {
        recents.disconnect();
        home?.leave();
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
        home.comeBack();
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
    // A chat renamed or deleted from here (the chat list window): ST's recent chats still name it
    // as it was, and one pressed would be made anew under the old name. Its start screen drawn anew
    let stale = 0;
    const redrawRecent = () => {
        clearTimeout(stale);
        stale = setTimeout(async () => {
            if (home && atStartScreen()) {
                const screen = await import('../../../welcome-screen.js');
                await screen.openWelcomeScreen?.({ force: true, expand: true });
            }
        }, 300);
    };
    const chatEvents = [eventTypes.CHAT_RENAMED, eventTypes.CHAT_DELETED].filter(Boolean);
    chatEvents.forEach(event => eventSource.on(event, redrawRecent));
    sync();
    cleanup = () => {
        clearTimeout(stale);
        chatEvents.forEach(event => eventSource.removeListener(event, redrawRecent));
        observer.disconnect();
        events.forEach(event => eventSource.removeListener(event, refresh));
        eventSource.removeListener(eventTypes.CHAT_CHANGED, sync);
        drop();
        cleanup = null;
    };
}
