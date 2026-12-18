import { isOn } from './settings.js';
import { atStartScreen } from './util.js';
import { isFav, toggleFav, openTagPopup } from './char-list-tools.js';
import { openChatPicker } from './chat-picker.js';

const ctx = () => SillyTavern.getContext();
const pageSize = 24;
let cleanup;

function action(icon, label, text = '') {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    const glyph = document.createElement('i');
    glyph.className = 'fa-solid ' + icon;
    button.append(glyph, text);
    return button;
}

function openNative(id) {
    const target = document.getElementById(id);
    if (!target) return toastr.info('이 버전에서 사용할 수 없는 기능입니다.', '편의성 모음');
    if (id !== 'external_import_button') {
        const panel = document.getElementById('right-nav-panel');
        if (!panel?.classList.contains('openDrawer')) document.getElementById('rightNavDrawerIcon')?.click();
        document.getElementById('rm_button_characters')?.click();
    }
    if (id !== 'rm_button_characters' && !(id === 'bulkEditButton' && document.querySelector('#rm_print_characters_block.bulk_edit_mode'))) target.click();
}

function gallery(chat) {
    const root = document.createElement('section');
    root.id = 'stqa_home';
    root.innerHTML = `
        <div class="stqa_h_head"><strong>캐릭터 <small></small></strong>
            <button type="button" class="stqa_h_import"><i class="fa-solid fa-file-import"></i> 봇 불러오기</button>
        </div>
        <div class="stqa_h_more" hidden></div>
        <div class="stqa_h_search">
            <label><i class="fa-solid fa-magnifying-glass"></i><input type="search" placeholder="이름, 태그 검색" aria-label="이름, 태그 검색"></label>
            <select aria-label="캐릭터 정렬"><option value="recent">최근순</option><option value="name">이름순</option><option value="new">최신순</option><option value="size">대화량순</option><option value="random">무작위</option></select>
        </div>
        <div class="stqa_h_filters"></div>
        <div class="stqa_h_recent"></div>
        <div class="stqa_h_cards"></div>
        <div class="stqa_h_pages"></div>`;
    const find = s => root.querySelector(s);
    const search = find('input');
    const order = find('select');
    const cards = find('.stqa_h_cards');
    const filters = find('.stqa_h_filters');
    const recent = find('.stqa_h_recent');
    const more = find('.stqa_h_more');
    const pages = find('.stqa_h_pages');
    const extra = action('fa-ellipsis', '캐릭터 관리 더보기');
    find('.stqa_h_head').append(extra);
    extra.onclick = () => {
        more.hidden = !more.hidden;
        extra.setAttribute('aria-expanded', String(!more.hidden));
    };
    for (const [id, icon, label] of [
        ['rm_button_create', 'fa-user-plus', '캐릭터 생성'],
        ['external_import_button', 'fa-link', 'URL 가져오기'],
        ['rm_button_group_chats', 'fa-users', '그룹 만들기'],
        ['bulkEditButton', 'fa-pen-to-square', '일괄 편집'],
        ['rm_button_characters', 'fa-address-card', '전체 관리'],
    ]) {
        if (!document.getElementById(id)) continue;
        const b = action(icon, label, label);
        b.onclick = () => { extra.click(); openNative(id); };
        more.append(b);
    }
    find('.stqa_h_import').onclick = () => document.getElementById('character_import_button')?.click();
    const layout = action('fa-list', '목록 보기');
    find('.stqa_h_search').append(layout);
    let page = 0;
    let mode = '전체';
    let tag = '';
    const ranks = new Map();
    const tabs = ['전체', '즐겨찾기', '그룹'].map((name, i) => {
        const b = action(['fa-border-all', 'fa-star', 'fa-user-group'][i], name, name);
        b.onclick = () => { mode = name; tag = ''; update(); };
        filters.append(b);
        return b;
    });
    const tagMenu = document.createElement('select');
    tagMenu.setAttribute('aria-label', '태그 필터');
    filters.append(tagMenu);
    tagMenu.onchange = () => { tag = tagMenu.value; update(); };
    layout.onclick = () => {
        const compact = cards.classList.toggle('stqa_h_list');
        layout.firstChild.className = 'fa-solid ' + (compact ? 'fa-table-cells-large' : 'fa-list');
        layout.title = compact ? '카드 보기' : '목록 보기';
        layout.setAttribute('aria-label', layout.title);
    };
    function update() {
        page = 0;
        render();
        root.scrollTop = 0;
    }
    search.oninput = order.onchange = update;

    function drawRecent() {
        const all = action('fa-clock-rotate-left', '최근 채팅 전체 보기', '최근 채팅');
        all.onclick = () => {
            const visible = root.classList.toggle('stqa_h_history');
            all.lastChild.textContent = visible ? '캐릭터로 돌아가기' : '최근 채팅';
            all.setAttribute('aria-label', all.lastChild.textContent);
            root.scrollTop = 0;
        };
        recent.replaceChildren(all);
        for (const row of [...chat.querySelectorAll('.welcomePanel .recentChat')].slice(0, 6)) {
            const img = row.querySelector('.avatar img');
            if (!img) continue;
            const b = document.createElement('button');
            b.type = 'button';
            b.title = row.querySelector('.chatName')?.textContent.trim() || '최근 채팅';
            const copy = new Image();
            copy.src = img.src;
            copy.alt = b.title;
            b.append(copy);
            b.onclick = () => row.isConnected && row.click();
            recent.append(b);
        }
    }

    function card(entry) {
        const { item, group, labels } = entry;
        const tile = document.createElement('article');
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'stqa_h_open';
        open.innerHTML = '<strong></strong><small></small>';
        open.querySelector('strong').textContent = item.name;
        open.querySelector('small').textContent = group ? item.members.length + '명' : labels.join(' · ');
        open.title = item.name;
        const avatar = group ? item.members[0] : item.avatar;
        if (avatar) {
            const img = new Image();
            img.loading = 'lazy';
            img.alt = '';
            img.src = ctx().getThumbnailUrl('avatar', avatar);
            img.onerror = () => img.remove();
            open.prepend(img);
        }
        open.onclick = async () => {
            const context = ctx();
            if (group) return context.openGroupChat(item.id);
            const id = context.characters.findIndex(c => c.avatar === item.avatar);
            if (id < 0) return update();
            if (isOn('chatPicker')) await openChatPicker(id);
            else await context.selectCharacterById(id);
        };
        tile.append(open);
        if (!group) {
            const star = action('fa-star', '즐겨찾기 · ' + item.name);
            star.className = 'stqa_h_star';
            star.setAttribute('aria-pressed', String(isFav(item)));
            star.onclick = async () => {
                star.disabled = true;
                await toggleFav(item);
                render();
            };
            const edit = action('fa-tag', '태그 편집 · ' + item.name);
            edit.className = 'stqa_h_tag';
            edit.onclick = async () => {
                await openTagPopup([item.avatar]);
                render();
            };
            tile.append(star, edit);
        }
        return tile;
    }

    function render() {
        const { characters, groups = [], tagMap = {}, tags = [] } = ctx();
        const names = new Map(tags.map(t => [String(t.id), t.name]));
        tagMenu.replaceChildren(new Option('태그', ''), ...tags.map(t => new Option(t.name, t.id)));
        tagMenu.value = tag;
        const query = search.value.trim().toLowerCase();
        tabs.forEach(b => b.setAttribute('aria-pressed', String(b.textContent === mode)));
        const group = mode === '그룹';
        const entries = [];
        for (const item of group ? groups : characters) {
            if (mode === '즐겨찾기' && !isFav(item)) continue;
            const uid = group ? item.id : item.avatar;
            const ids = (tagMap[uid] ?? []).map(String);
            if (tag && !ids.includes(tag)) continue;
            const labels = ids.map(k => names.get(k)).filter(Boolean);
            if (query && ![item.name, ...labels].some(s => s.toLowerCase().includes(query))) continue;
            if (order.value === 'random' && !ranks.has(uid)) ranks.set(uid, Math.random());
            entries.push({ group, item, labels, uid });
        }
        entries.sort((a, b) => {
            if (order.value === 'name') return a.item.name.localeCompare(b.item.name, 'ko');
            if (order.value === 'random') return ranks.get(a.uid) - ranks.get(b.uid);
            if (order.value === 'new') return String(b.item.create_date ?? '').localeCompare(String(a.item.create_date ?? ''), 'en', { numeric: true });
            const field = order.value === 'size' ? 'chat_size' : 'date_last_chat';
            return Number(b.item[field] || 0) - Number(a.item[field] || 0);
        });
        const last = Math.max(0, Math.ceil(entries.length / pageSize) - 1);
        page = Math.min(page, last);
        find('strong small').textContent = entries.length;
        cards.replaceChildren(...entries.slice(page * pageSize, (page + 1) * pageSize).map(card));
        if (!entries.length) cards.textContent = '조건에 맞는 항목이 없습니다.';
        pages.replaceChildren();
        if (last) {
            const prev = action('fa-chevron-left', '이전 페이지');
            const next = action('fa-chevron-right', '다음 페이지');
            prev.disabled = page === 0;
            next.disabled = page === last;
            prev.onclick = () => { page--; render(); root.scrollTop = 0; };
            next.onclick = () => { page++; render(); root.scrollTop = 0; };
            pages.append(prev, (page + 1) + ' / ' + (last + 1), next);
        }
    }
    drawRecent();
    render();
    return { root, render, drawRecent };
}

export function applyCharacterHome() {
    if (cleanup && isOn('characterHome')) return;
    cleanup?.();
    const chat = document.getElementById('chat');
    if (!chat || !isOn('characterHome')) return;
    let view;
    let welcome;
    const sync = () => {
        const panel = chat.querySelector(':scope > .welcomePanel');
        if (!panel || !atStartScreen()) {
            view?.root.remove();
            view = welcome = null;
            return;
        }
        if (panel === welcome) return;
        welcome = panel;
        view?.root.remove();
        view = gallery(chat);
        chat.before(view.root);
    };
    const refresh = () => view?.render();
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
        view?.root.remove();
        cleanup = null;
    };
}
