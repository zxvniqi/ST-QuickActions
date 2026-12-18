import { atStartScreen, isGenerating } from './util.js';
import { isOn } from './settings.js';

const title = '편의성 모음';
export async function editVisibility() {
    const { chat, getCurrentChatId, Popup, POPUP_TYPE, POPUP_RESULT } = SillyTavern.getContext();
    if (!chat.length || atStartScreen()) return toastr.info('채팅을 먼저 열어 주세요.', title);
    const id = getCurrentChatId();
    const original = chat.map(message => ({ message, hidden: !!message.is_system }));
    const draft = original.map(item => item.hidden);
    const root = document.createElement('div');
    root.className = 'stqa_visibility';
    root.innerHTML = `<h3>AI에 보낼 메시지</h3>
        <div class="stqa_tools"><select class="text_pole" aria-label="표시할 메시지"></select>
        <button class="menu_button" aria-pressed="false">범위 선택</button></div>
        <div class="stqa_tools"><input type="number" class="text_pole" min="0" placeholder="시작" aria-label="시작 번호">–
        <input type="number" class="text_pole" min="0" placeholder="끝" aria-label="끝 번호">
        <button class="menu_button">숨기기</button><button class="menu_button">해제</button></div>
        <small aria-live="polite"></small><div class="stqa_vis_list"></div>
        <div class="stqa_tools"><button class="menu_button">이전</button><span></span><button class="menu_button">다음</button></div>`;
    const [mode, hide, show, prev, next] = root.querySelectorAll('button');
    const [from, to] = root.querySelectorAll('input');
    const filter = root.querySelector('select');
    const list = root.querySelector('.stqa_vis_list');
    const hint = root.querySelector('small');
    let page = Math.floor((chat.length - 1) / 40);
    let selecting = false;
    function draw() {
        const index = filter.selectedIndex < 0 ? 0 : filter.selectedIndex;
        const ids = draft.flatMap((hidden, i) => !index || hidden === (index === 1) ? [i] : []);
        const count = draft.filter(Boolean).length;
        filter.replaceChildren(...['전체 ' + draft.length, '숨김 ' + count, '포함 ' + (draft.length - count)].map(s => new Option(s)));
        filter.selectedIndex = index;
        const last = Math.max(0, Math.ceil(ids.length / 40) - 1);
        page = Math.min(page, last);
        prev.disabled = !page;
        next.disabled = page === last;
        root.querySelector('span').textContent = (page + 1) + ' / ' + (last + 1);
        hint.textContent = selecting ? '시작과 끝을 눌러 주세요. 범위 안의 모든 번호에 적용됩니다.' :
            '한 줄씩 눌러 변경 · ' + draft.filter((v, i) => v !== original[i].hidden).length + '개 변경 예정';
        const scroll = list.scrollTop;
        list.replaceChildren();
        if (!ids.length) list.textContent = '해당 메시지가 없습니다.';
        for (const i of ids.slice(page * 40, page * 40 + 40)) {
            const row = document.createElement('button');
            row.type = 'button';
            row.className = 'stqa_vis_row';
            const selected = from.value !== '' && i >= Math.min(+from.value, +(to.value || from.value)) && i <= Math.max(+from.value, +(to.value || from.value));
            row.classList.toggle('stqa_selected', selected);
            row.innerHTML = '<b></b><span></span><em></em>';
            row.firstChild.textContent = '#' + i;
            row.children[1].textContent = original[i].message.name + ' · ' + String(original[i].message.mes).slice(0, 95);
            row.lastChild.textContent = draft[i] ? '숨김' : '포함';
            row.onclick = () => {
                if (!selecting) draft[i] = !draft[i];
                else if (!from.value || to.value) {
                    from.value = i;
                    to.value = '';
                } else to.value = i;
                draw();
            };
            list.append(row);
        }
        list.scrollTop = scroll;
    }
    function setMode(value) {
        selecting = value;
        mode.setAttribute('aria-pressed', String(value));
        mode.textContent = value ? '하나씩 변경' : '범위 선택';
        from.value = to.value = '';
        draw();
    }
    function changeRange(value) {
        const ends = [from.valueAsNumber, to.valueAsNumber];
        if (!ends.every(n => Number.isInteger(n) && n >= 0 && n < draft.length)) {
            hint.textContent = '0 ~ ' + (draft.length - 1) + ' 사이의 두 번호를 입력하세요.';
            return;
        }
        draft.fill(value, Math.min(...ends), Math.max(...ends) + 1);
        setMode(false);
    }
    filter.onchange = () => { page = 0; draw(); };
    mode.onclick = () => setMode(!selecting);
    hide.onclick = () => changeRange(true);
    show.onclick = () => changeRange(false);
    prev.onclick = () => { page--; draw(); list.scrollTop = 0; };
    next.onclick = () => { page++; draw(); list.scrollTop = 0; };
    draw();
    const popup = new Popup(root, POPUP_TYPE.CONFIRM, '', { okButton: '적용', cancelButton: '취소' });
    if (await popup.show() !== POPUP_RESULT.AFFIRMATIVE || !isOn('visibilityEditor')) return;
    const changed = original.flatMap((o, i) => o.hidden !== draft[i] ? [i] : []);
    if (!changed.length) return;
    async function commit(revert) {
        const ctx = SillyTavern.getContext();
        if (!isOn('visibilityEditor') || isGenerating() || ctx.getCurrentChatId() !== id || ctx.chat.length !== original.length ||
            original.some((o, i) => ctx.chat[i] !== o.message || !!o.message.is_system !== (revert ? draft[i] : o.hidden))) {
            toastr.warning('채팅 상태가 바뀌었습니다. 다시 열어 주세요.', title);
            return;
        }
        // Match ST hideChatMessageRange but save mixed, non-contiguous changes only once.
        for (const i of changed) {
            const hidden = revert ? original[i].hidden : draft[i];
            ctx.chat[i].is_system = hidden;
            document.querySelector('#chat .mes[mesid="' + i + '"]')?.setAttribute('is_system', String(hidden));
        }
        ctx.swipe?.refresh?.();
        await ctx.saveChat();
        if (!revert && SillyTavern.getContext().getCurrentChatId() === id) toastr.info(changed.length + '개 변경 · 누르면 되돌립니다.', title, { onclick: () => commit(true) });
    }
    await commit(false);
}
