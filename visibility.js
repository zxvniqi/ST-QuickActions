// The shortcut button's window for hiding messages, showing them again and deleting them. To start
// with: two rows, each with its own numbers from … to …: one to hide or show, one to delete (asked
// about first). Their buttons are icons. A button at the top right turns the window into a list of
// the messages (and back): 전체 / 숨김 / 보임 with their counts to see some of them, the eye on a
// row flipping that message at once, the bin beside it deleting it, a tap on its text showing it in full.
// The tick button beside it: several messages ticked (a tap on a row), then hidden, shown or deleted together.
// Hidden: ST keeps the message in the chat but leaves it out of the prompt.
// (The Options menu's "메시지 범위 숨기기" is another thing: picking in the chat itself.)
import { MODULE } from './settings.js';
import { atStartScreen, isGenerating, screenText, escapeHtml } from './util.js';
import { showFullText } from './message-trash.js';

const TITLE = '편의성 모음';
// Rows drawn at a time: earlier ones come as the top of the list scrolls into view
const STEP = 60;
const FILTERS = Object.freeze([['all', '전체'], ['hidden', '숨김'], ['shown', '보임']]);

export async function openVisibility() {
    const context = SillyTavern.getContext();
    const { chat, Popup, POPUP_TYPE } = context;
    if (!chat.length || atStartScreen()) {
        toastr.info('메시지가 없습니다.', TITLE);
        return;
    }
    const chatId = context.getCurrentChatId();
    const owner = c => c.groupId ?? c.characters?.[c.characterId]?.avatar ?? c.characterId;
    const originalOwner = owner(context);
    const last = () => chat.length - 1;
    const root = document.createElement('div');
    root.className = 'stqa_vis';
    root.innerHTML = `
        <div class="stqa_vis_head">
            <div class="stqa_vis_count"><i class="fa-solid fa-eye-slash"></i><b></b><span></span></div>
            <div class="stqa_vis_filter" hidden>${FILTERS.map(([id, name]) => `<div data-filter="${id}">${name}<b></b></div>`).join('')}</div>
            <div class="menu_button stqa_vis_pick" title="여러 개 고르기" hidden><i class="fa-solid fa-circle-check"></i></div>
            <div class="menu_button menu_button_icon stqa_vis_turn"><i class="fa-solid"></i><span></span></div>
        </div>
        <div class="stqa_vis_range">
            <input class="text_pole" type="number" inputmode="numeric" min="0" placeholder="0" data-end="from">
            <span>~</span>
            <input class="text_pole" type="number" inputmode="numeric" min="0" data-end="to">
            <div class="stqa_vis_do">
                <div class="menu_button" data-act="hide" title="숨기기"><i class="fa-solid fa-eye-slash"></i></div>
                <div class="menu_button" data-act="show" title="보이기"><i class="fa-solid fa-eye"></i></div>
            </div>
        </div>
        <div class="stqa_vis_range">
            <input class="text_pole" type="number" inputmode="numeric" min="0" placeholder="0" data-end="from">
            <span>~</span>
            <input class="text_pole" type="number" inputmode="numeric" min="0" data-end="to">
            <div class="stqa_vis_do">
                <div class="menu_button" data-act="delete" title="삭제"><i class="fa-solid fa-trash-can"></i></div>
            </div>
        </div>
        <div class="stqa_vis_list" hidden><div class="stqa_vis_more"></div></div>
        <div class="stqa_vis_many" hidden>
            <div class="stqa_vis_whole" data-many="all" title="전체 고르기"><div class="stqa_vis_dot"></div>전체</div>
            <b></b>
            <div class="stqa_vis_deed" data-many="hide" title="숨기기"><i class="fa-solid fa-eye-slash"></i></div>
            <div class="stqa_vis_deed" data-many="show" title="보이기"><i class="fa-solid fa-eye"></i></div>
            <div class="stqa_vis_deed" data-many="delete" title="삭제"><i class="fa-solid fa-trash-can"></i></div>
        </div>`;
    const list = root.querySelector('.stqa_vis_list');
    const more = root.querySelector('.stqa_vis_more');
    let listing = false;
    let filter = 'all';
    let ids = [];
    let drawn = 0;
    let busy = false;
    // Ticking several messages of the list, and the ones ticked
    let picking = false;
    const ticked = new Set();
    const showMany = () => {
        const on = picking && listing;
        root.classList.toggle('stqa_vis_picking', on);
        root.querySelector('.stqa_vis_pick').hidden = !listing;
        // (While ticking, the button is the way out of it, alone in the corner)
        root.querySelector('.stqa_vis_pick').title = on ? '선택 모드 종료' : '여러 개 고르기';
        root.querySelector('.stqa_vis_pick i').className = `fa-solid ${on ? 'fa-xmark' : 'fa-circle-check'}`;
        root.querySelector('.stqa_vis_turn').hidden = on;
        const many = root.querySelector('.stqa_vis_many');
        many.hidden = !on;
        many.classList.toggle('stqa_vis_none', !ticked.size);
        many.querySelector('b').textContent = ticked.size ? `${ticked.size}개` : '';
        many.querySelector('.stqa_vis_whole').classList.toggle('stqa_vis_ticked', ids.length > 0 && ids.every(id => ticked.has(id)));
    };

    const same = () => owner(SillyTavern.getContext()) === originalOwner && SillyTavern.getContext().getCurrentChatId() === chatId && SillyTavern.getContext().chat === chat;
    const showCount = () => {
        const hidden = chat.filter(message => message.is_system).length;
        root.querySelector('.stqa_vis_count b').textContent = hidden;
        root.querySelector('.stqa_vis_count span').textContent = `/ ${chat.length}`;
        // (The numbers that can be written: fewer after a deletion)
        for (const input of root.querySelectorAll('.stqa_vis_range input')) {
            input.max = String(Math.max(0, last()));
            input.dataset.end === 'to' && (input.placeholder = input.max);
        }
        const counts = { all: chat.length, hidden, shown: chat.length - hidden };
        for (const button of root.querySelectorAll('[data-filter]')) {
            button.querySelector('b').textContent = counts[button.dataset.filter];
            button.classList.toggle('stqa_vis_on', button.dataset.filter === filter);
        }
    };

    function rowOf(id) {
        const message = chat[id];
        const row = document.createElement('div');
        row.className = 'stqa_vis_row';
        row.dataset.id = id;
        row.innerHTML = '<b></b><div><span></span><p></p></div><div class="stqa_vis_eye"><i class="fa-solid"></i></div><div class="stqa_vis_bin" title="삭제"><i class="fa-solid fa-trash-can"></i></div><div class="stqa_vis_tick"><div class="stqa_vis_dot"></div></div>';
        row.querySelector('b').textContent = `#${id}`;
        row.querySelector('span').textContent = message.name ?? '';
        row.querySelector('p').textContent = screenText(message.extra?.display_text ?? message.mes, message.is_user, true).replace(/\s+/g, ' ').slice(0, 160) || '(빈 메시지)';
        paint(row);
        return row;
    }

    function paint(row) {
        const hidden = Boolean(chat[Number(row.dataset.id)]?.is_system);
        row.classList.toggle('stqa_vis_hidden', hidden);
        row.querySelector('.stqa_vis_eye i').className = `fa-solid ${hidden ? 'fa-eye-slash' : 'fa-eye'}`;
        const on = ticked.has(Number(row.dataset.id));
        row.classList.toggle('stqa_vis_ticked', on);
    }

    /** Earlier rows added above those drawn (the list stays where it is). */
    function drawMore() {
        if (drawn >= ids.length) {
            return;
        }
        const end = ids.length - drawn;
        const rows = ids.slice(Math.max(0, end - STEP), end).map(rowOf);
        const before = list.scrollHeight;
        more.after(...rows);
        drawn += rows.length;
        list.scrollTop += list.scrollHeight - before;
    }

    function redraw() {
        ids = chat.map((_, id) => id).filter(id => filter === 'all' || Boolean(chat[id].is_system) === (filter === 'hidden'));
        drawn = 0;
        list.replaceChildren(more);
        if (!ids.length) {
            list.append(filter === 'hidden' ? '숨긴 메시지가 없습니다.' : '메시지가 없습니다.');
        }
        drawMore();
        list.scrollTop = list.scrollHeight;
        showCount();
        showMany();
    }

    /** The ticked messages hidden, shown or deleted: each run of numbers in a row with one command. */
    async function runMany(act) {
        const numbers = [...ticked].filter(id => id >= 0 && id <= last()).sort((a, b) => a - b);
        if (!numbers.length) {
            toastr.info('고른 메시지가 없습니다.', TITLE);
            return;
        }
        const runs = [];
        for (const id of numbers) {
            runs.length && runs.at(-1)[1] === id - 1 ? (runs.at(-1)[1] = id) : runs.push([id, id]);
        }
        if (act === 'delete' && !await Popup.show.confirm(`메시지 ${numbers.length}개 삭제`, escapeHtml(runs.map(([start, end]) => (start === end ? `#${start}` : `#${start} ~ #${end}`)).join(', ').slice(0, 200)))) {
            return;
        }
        // (Deleting from the end: the numbers before a deleted run stay what they were)
        const command = act === 'delete' ? 'cut' : act === 'hide' ? 'hide' : 'unhide';
        let done = 0;
        for (const [start, end] of act === 'delete' ? runs.reverse() : runs) {
            if (!await run(command, start, end, true)) {
                break;
            }
            done += end - start + 1;
            root.querySelector('.stqa_vis_many b').textContent = `${done} / ${numbers.length}`;

        }
        ticked.clear();
        redraw();
        done && toastr.info(`${done}개를 ${act === 'delete' ? '지웠습니다' : act === 'hide' ? '숨겼습니다' : '다시 보이게 했습니다'}.`, TITLE);
    }

    /** The window as numbers, or as the list of messages. */
    function showView() {
        root.classList.toggle('stqa_vis_listing', listing);
        root.querySelector('.stqa_vis_count').hidden = listing;
        root.querySelector('.stqa_vis_filter').hidden = !listing;
        root.querySelectorAll('.stqa_vis_range').forEach(line => (line.hidden = listing));
        list.hidden = !listing;
        ticked.clear();
        showMany();
        const turn = root.querySelector('.stqa_vis_turn');
        turn.querySelector('i').className = `fa-solid ${listing ? 'fa-hashtag' : 'fa-list'}`;
        turn.querySelector('span').textContent = listing ? '번호 입력' : '목록 보기';
        if (listing) {
            redraw();
            // (Laid out by now: the list starts at the latest messages)
            requestAnimationFrame(() => (list.scrollTop = list.scrollHeight));
        }
    }

    /** Messages from one number to another hidden, shown or deleted (ST's own commands, which save the chat). */
    const setHidden = (start, end, hidden) => run(hidden ? 'hide' : 'unhide', start, end);
    /** Deleted after being asked about, with what it is: nothing goes by a slip of the finger. */
    async function remove(start, end) {
        const asked = start === end ? `#${start} 삭제` : `#${start} ~ #${end} 삭제`;
        const what = start === end ? screenText(chat[start]?.extra?.display_text ?? chat[start]?.mes ?? '', chat[start]?.is_user, true).replace(/\s+/g, ' ').slice(0, 80) : `메시지 ${end - start + 1}개 · ${brief(start)} … ${brief(end)}`;
        if (!await Popup.show.confirm(asked, escapeHtml(what)) || !await run('cut', start, end)) {
            return false;
        }
        toastr.info(start === end ? `#${start} 메시지를 지웠습니다.` : `#${start} ~ #${end} 메시지를 지웠습니다.`, TITLE);
        return true;
    }
    async function run(command, start, end, batch = false) {
        if (busy) {
            return false;
        }
        if (!same()) {
            toastr.info('채팅이 바뀌었습니다.', TITLE);
            return false;
        }
        if (isGenerating()) {
            toastr.info('답변 생성 중에는 할 수 없습니다.', TITLE);
            return false;
        }
        busy = true;
        const count = chat.length;
        try {
            await SillyTavern.getContext().executeSlashCommandsWithOptions(`/${command} ${start}-${end}`);
            // (ST's command says nothing when it deletes nothing: told by the messages still being there)
            if (command === 'cut' && chat.length !== count - (end - start + 1)) {
                toastr.error('삭제 결과를 확인하지 못했습니다. 남은 메시지를 확인하세요.', TITLE);
                return false;
            }
            return true;
        } catch (error) {
            console.error(`[${MODULE}] Hiding messages failed`, error);
            toastr.error('바꾸지 못했습니다.', TITLE);
            return false;
        } finally {
            busy = false;
            // (Deleted: the numbers after them are other messages now, so the list is made again)
            if (!batch) {
                if (listing && (command === 'cut' || filter !== 'all')) {
                    redraw();
                } else {
                    list.querySelectorAll('.stqa_vis_row').forEach(paint);
                    showCount();
                }
                preview();
            }
        }
    }

    const info = document.createElement('div');
    info.className = 'stqa_summary';
    info.setAttribute('aria-live', 'polite');
    list.before(info);
    const ranges = [...root.querySelectorAll('.stqa_vis_range')];
    let active = ranges[0];
    function bounds(row) {
        const inputs = [...row.querySelectorAll('input')];
        const nums = inputs.map((el, i) => el.value === '' ? (i ? last() : 0) : Number(el.value));
        return chat.length && inputs.every(el => el.validity.valid) && nums[0] <= nums[1] ? nums : null;
    }
    const brief = id => `#${id}  ${screenText(chat[id]?.extra?.display_text ?? chat[id]?.mes ?? '', chat[id]?.is_user, true).replace(/\s+/g, ' ').slice(0, 54)}`;
    function preview() {
        info.hidden = listing;
        if (listing) return;
        const values = bounds(active);
        const deleting = active === ranges[1];
        const action = deleting ? '삭제' : '숨기기·보이기';
        info.classList.toggle('stqa_invalid', !values);
        if (!values) {
            info.textContent = chat.length ? `${action} · 0부터 ${last()}까지 시작 번호와 끝 번호를 순서대로 입력하세요.` : '메시지가 없습니다.';
            return;
        }
        const [a, b] = values;
        const n = b - a + 1;
        const heading = document.createElement('strong');
        heading.textContent = `${action} · ${n === chat.length ? '전체 ' : ''}${n}개`;
        const ends = document.createElement('span');
        ends.textContent = a === b ? brief(a) : `${brief(a)}\n${brief(b)}`;
        info.replaceChildren(heading, ends);
        if (!deleting) {
            let hidden = 0;
            for (let i = a; i <= b; i++) if (chat[i].is_system) hidden++;
            const note = document.createElement('small');
            note.textContent = `새로 숨길 메시지 ${n - hidden}개 · 숨긴 메시지 ${hidden}개\n숨기면 채팅에는 남고 AI에게 보내지 않습니다.`;
            info.append(note);
        }
    }
    for (const row of ranges) {
        for (const input of row.querySelectorAll('input')) {
            input.setAttribute('aria-label', (row === ranges[1] ? '삭제' : '숨기기·보이기') + (input.dataset.end === 'from' ? ' 시작 번호' : ' 끝 번호'));
            for (const type of ['focus', 'input']) input.addEventListener(type, () => { active = row; preview(); });
        }
    }
    root.addEventListener('click', async (event) => {
        if (busy) return;
        const chosen = event.target.closest('[data-filter]')?.dataset.filter;
        const act = event.target.closest('[data-act]')?.dataset.act;
        const row = event.target.closest('.stqa_vis_row');
        const many = event.target.closest('[data-many]')?.dataset.many;
        if (event.target.closest('.stqa_vis_turn')) {
            listing = !listing;
            preview();
            showView();
        } else if (event.target.closest('.stqa_vis_pick')) {
            // (The rows change height: the lowest one in view stays at the same place)
            const floor = () => list.getBoundingClientRect().bottom;
            const lowest = [...list.querySelectorAll('.stqa_vis_row')].findLast(line => line.getBoundingClientRect().bottom <= floor() + 4);
            const gap = lowest ? floor() - lowest.getBoundingClientRect().bottom : 0;
            picking = !picking;
            ticked.clear();
            list.querySelectorAll('.stqa_vis_row').forEach(paint);
            showMany();
            lowest && (list.scrollTop += lowest.getBoundingClientRect().bottom - floor() + gap);
        } else if (many === 'all') {
            // Every message of the list as it is filtered; all ticked already: none
            const all = ids.every(id => ticked.has(id));
            ticked.clear();
            all || ids.forEach(id => ticked.add(id));
            list.querySelectorAll('.stqa_vis_row').forEach(paint);
            showMany();
        } else if (many) {
            await runMany(many);
        } else if (chosen) {
            filter = chosen;
            ticked.clear();
            redraw();
        } else if (row && picking) {
            const id = Number(row.dataset.id);
            ticked.has(id) ? ticked.delete(id) : ticked.add(id);
            paint(row);
            showMany();
        } else if (act) {
            // The numbers of the row the button is on
            active = event.target.closest('.stqa_vis_range');
            preview();
            const [from, to] = active.querySelectorAll('input');
            const numbers = bounds(active);
            if (!numbers) return;
            const [start, end] = numbers;
            if (act === 'delete') {
                if (await remove(start, end)) {
                    from.value = to.value = '';
                    preview();
                }
            } else if (await setHidden(start, end, act === 'hide')) {
                toastr.info(`#${start} ~ #${end} 메시지를 ${act === 'hide' ? '숨겼습니다' : '다시 보이게 했습니다'}.`, TITLE);
            }
        } else if (row) {
            // The eye flips the message; its text opens it in full
            const id = Number(row.dataset.id);
            const message = chat[id];
            if (!message) return redraw();
            if (event.target.closest('.stqa_vis_eye')) {
                await setHidden(id, id, !message.is_system);
            } else if (event.target.closest('.stqa_vis_bin')) {
                await remove(id, id);
            } else {
                const translation = message.extra?.display_text || null;
                showFullText(`#${id} ${message.name ?? ''}`, message.mes, message, { translation, translated: Boolean(translation) });
            }
        }
    });
    new IntersectionObserver(found => found.some(entry => entry.isIntersecting) && drawMore(), { root: list, rootMargin: '200px' }).observe(more);
    showView();
    showCount();
    preview();
    await new Popup(root, POPUP_TYPE.TEXT, '', { okButton: '닫기', allowVerticalScrolling: false }).show();
}
