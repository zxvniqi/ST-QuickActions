// Settings window for hiding / reordering wand menu items, input bar buttons and extension panels.
// Changes are kept as a draft and only applied when the user presses 저장 (save).
import { HINT_KEY, LAYOUT_AREAS, listArea, messageFolding, saveLayout } from './layout-manager.js';
import { paintPalette } from './settings.js';

const FALLBACK_ICON = 'fa-solid fa-puzzle-piece';
const AUTO_SCROLL_EDGE = 40;
const AUTO_SCROLL_STEP = 10;
// How far a finger may move on ≡ and it still counts as a tap (picking the row to move)
const TAP_SLOP = 8;
// The message menu's buttons: as the theme has them, behind "…" (but for the ones picked), or all shown
const FOLDINGS = Object.freeze([['', '테마 설정 따르기'], ['fold', '묶기'], ['open', '모두 펼치기']]);

/**
 * `fold` (the message menu's): folded, rows say whether they stay out; all shown, "…" has no row
 * (still in the list, unseen, so it keeps its place).
 */
function renderList(listElement, items, fold = '') {
    const fragment = document.createDocumentFragment();
    for (const item of items) {
        const row = document.createElement('div');
        row.className = 'stqa_layout_row';
        row.dataset.key = item.key;
        row.classList.toggle('stqa_layout_row_hidden', item.hidden);
        row.classList.toggle('stqa_layout_row_off', fold === 'open' && item.key === HINT_KEY);
        row.innerHTML = `
            <div class="stqa_layout_handle fa-solid fa-grip-lines" title="끌어서 순서 바꾸기"></div>
            <div class="stqa_layout_icon"></div>
            <span class="stqa_layout_label"></span>
            <div class="stqa_layout_eye"></div>`;
        row.querySelector('.stqa_layout_icon').className = `stqa_layout_icon ${item.icon || FALLBACK_ICON}`;
        row.querySelector('.stqa_layout_label').textContent = item.label;
        const eye = row.querySelector('.stqa_layout_eye');
        if (fold === 'fold' && !item.hidden && item.out !== undefined) {
            const side = document.createElement('div');
            side.className = `stqa_layout_side interactable${item.out ? ' stqa_active' : ''}`;
            side.tabIndex = 0;
            side.setAttribute('role', 'button');
            side.setAttribute('aria-pressed', String(item.out));
            side.textContent = item.out ? '항상 표시' : '···';
            side.title = item.out ? '밖에 보임 (눌러서 ··· 안으로)' : '··· 안에 있음 (눌러서 밖으로)';
            eye.before(side);
        }
        if (item.locked) {
            eye.className = 'stqa_layout_eye stqa_locked fa-solid fa-lock';
            eye.title = '숨길 수 없는 항목';
        } else {
            eye.className = `stqa_layout_eye fa-solid ${item.hidden ? 'fa-eye-slash' : 'fa-eye'}`;
            eye.title = item.hidden ? '숨김 (눌러서 보이기)' : '보임 (눌러서 숨기기)';
        }
        fragment.append(row);
    }
    if (items.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'stqa_hint';
        empty.textContent = '항목 없음';
        fragment.append(empty);
    }
    listElement.replaceChildren(fragment);
}

// The row picked by a tap on ≡, one for all lists: one picked in the left list goes to the right
// one by a tap there
let picked = null;
// The listener waiting for the tap that places it: one for all lists too (each list has its own,
// and a row picked in one list may be let go of by another)
let placing = null;

/**
 * Pointer-based drag (works with touch): the row follows the finger, others make room. With
 * `lists` (the lists a row may go to, this one among them) a row can be dragged into another.
 */
export function enableDragging(listElement, onReorder, lists = () => [listElement]) {
    const rowsOf = list => [...list.querySelectorAll(':scope > .stqa_layout_row')];
    const reorder = () => onReorder(rowsOf(listElement).map(child => child.dataset.key));

    // Tap ≡ (without moving) to pick a row, then tap where it goes: no holding and dragging
    // through a long list. Tapping ≡ again, or outside the lists, lets it go.
    const letGo = () => {
        picked?.classList.remove('stqa_move_picked');
        picked = null;
        document.removeEventListener('click', placing, true);
        placing = null;
    };
    /** The picked row put in `row`'s place (after it when coming from above), or at `target`'s end. */
    const place = (target, row, y = 0) => {
        if (row) {
            const rows = rowsOf(target);
            // (From another list: by the half of the row that is tapped)
            const box = row.getBoundingClientRect();
            const below = rows.includes(picked) ? rows.indexOf(picked) < rows.indexOf(row) : y > box.top + box.height / 2;
            below ? row.after(picked) : row.before(picked);
        } else {
            target.append(picked);
        }
        letGo();
        reorder();
    };
    const onPlace = (event) => {
        // (A tap on ≡ is handled where it is pressed)
        if (event.target.closest('.stqa_layout_handle')) {
            return;
        }
        if (!picked?.isConnected) {
            letGo();
            return;
        }
        const target = lists().find(list => list.contains(event.target));
        if (!target) {
            // (Elsewhere: nothing moves, and the tap does what it does)
            letGo();
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        const row = event.target.closest('.stqa_layout_row');
        if (row === picked) {
            letGo();
            return;
        }
        place(target, row && target.contains(row) ? row : null, event.clientY);
    };

    listElement.addEventListener('pointerdown', (event) => {
        const handle = event.target.closest('.stqa_layout_handle');
        // (The main button only: a right click is not a drag)
        if (!handle || event.button !== 0) {
            return;
        }
        event.preventDefault();
        const row = handle.closest('.stqa_layout_row');
        const scroller = listElement.closest('.popup-content') ?? listElement.parentElement;
        const startY = event.clientY;
        let dragging = false;

        const onMove = (moveEvent) => {
            const y = moveEvent.clientY;
            // A tap may move the finger a little: a drag starts only past that
            if (!dragging) {
                if (Math.abs(y - startY) < TAP_SLOP) {
                    return;
                }
                dragging = true;
                letGo();
                row.classList.add('stqa_dragging');
            }
            const box = scroller.getBoundingClientRect();
            if (y < box.top + AUTO_SCROLL_EDGE) {
                scroller.scrollTop -= AUTO_SCROLL_STEP;
            } else if (y > box.bottom - AUTO_SCROLL_EDGE) {
                scroller.scrollTop += AUTO_SCROLL_STEP;
            }
            // The list under the finger, or the nearest one
            const distance = (list) => {
                const rect = list.getBoundingClientRect();
                return y < rect.top ? rect.top - y : Math.max(0, y - rect.bottom);
            };
            const target = lists().reduce((best, list) => (distance(list) < distance(best) ? list : best));
            const next = rowsOf(target).find(other => other !== row && y < other.getBoundingClientRect().top + other.offsetHeight / 2);
            // (Only when its place changes: every move of the finger comes through here)
            if (next ? row.nextElementSibling !== next : target.lastElementChild !== row) {
                next ? target.insertBefore(row, next) : target.append(row);
            }
        };
        // Listen on the document (not pointer capture), so the drag keeps working wherever the
        // finger goes and with any input type
        const onEnd = (endEvent) => {
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', onEnd);
            document.removeEventListener('pointercancel', onEnd);
            if (dragging) {
                row.classList.remove('stqa_dragging');
                reorder();
                return;
            }
            // (A touch the system took away is no tap)
            if (endEvent.type === 'pointercancel') {
                return;
            }
            // A tap on ≡: picks this row (or lets it go). The click that follows the tap is the
            // one being handled now, so the next tap is listened for a moment later
            if (picked === row) {
                letGo();
                return;
            }
            // Another row picked already (in a list it may come from): it goes here
            if (picked?.isConnected && lists().some(list => list.contains(picked))) {
                const target = lists().find(list => list.contains(row));
                target && place(target, row, startY);
                return;
            }
            letGo();
            picked = row;
            row.classList.add('stqa_move_picked');
            setTimeout(() => {
                if (picked === row && !placing) {
                    placing = onPlace;
                    document.addEventListener('click', onPlace, true);
                }
            });
        };
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onEnd);
        document.addEventListener('pointercancel', onEnd);
    });
}

/**
 * One container's list. `area` given (its items can change sides): rows can be dragged into the
 * other side's list too, and both drafts are read back from the lists after a drag.
 */
function buildGroup(selector, label, drafts, area = null, folding = null) {
    const group = document.createElement('div');
    group.className = 'stqa_layout_group';
    group.dataset.selector = selector;
    group.innerHTML = `${label ? `<div class="stqa_layout_group_title">${label}</div>` : ''}<div class="stqa_layout_list"></div>`;
    const list = group.querySelector('.stqa_layout_list');
    const render = () => renderList(list, drafts.get(selector), folding?.fold);
    render();
    if (folding) {
        const choice = document.createElement('div');
        choice.className = 'stqa_tabs stqa_layout_fold';
        choice.append(...FOLDINGS.map(([fold, name]) => {
            const tab = document.createElement('div');
            tab.className = `stqa_tab interactable${fold === folding.fold ? ' stqa_tab_active' : ''}`;
            tab.tabIndex = 0;
            tab.setAttribute('role', 'button');
            tab.textContent = name;
            tab.addEventListener('click', () => {
                folding.fold = fold;
                [...choice.children].forEach(other => other.classList.toggle('stqa_tab_active', other === tab));
                render();
            });
            return tab;
        }));
        list.before(choice);
    }

    list.addEventListener('click', (event) => {
        const side = event.target.closest('.stqa_layout_side');
        if (side) {
            const item = drafts.get(selector).find(entry => entry.key === side.closest('.stqa_layout_row').dataset.key);
            item.out = !item.out;
            render();
            return;
        }
        const eye = event.target.closest('.stqa_layout_eye');
        if (!eye || eye.classList.contains('stqa_locked')) {
            return;
        }
        const item = drafts.get(selector).find(entry => entry.key === eye.closest('.stqa_layout_row').dataset.key);
        item.hidden = !item.hidden;
        render();
    });
    if (!area) {
        enableDragging(list, (keys) => {
            const byKey = new Map(drafts.get(selector).map(item => [item.key, item]));
            drafts.set(selector, keys.map(key => byKey.get(key)));
        });
        return group;
    }
    const groups = () => [...(group.parentElement?.querySelectorAll(':scope > .stqa_layout_group') ?? [group])];
    enableDragging(list, () => {
        const byKey = new Map(area.containers.flatMap(({ selector: own }) => drafts.get(own)).map(item => [item.key, item]));
        for (const other of groups()) {
            const keys = [...other.querySelectorAll('.stqa_layout_row')].map(row => row.dataset.key);
            drafts.set(other.dataset.selector, keys.map(key => byKey.get(key)));
            renderList(other.querySelector('.stqa_layout_list'), drafts.get(other.dataset.selector));
        }
    }, () => groups().map(other => other.querySelector('.stqa_layout_list')));
    return group;
}

export async function openLayoutEditor() {
    const { Popup, POPUP_TYPE, POPUP_RESULT } = SillyTavern.getContext();
    // Per container selector: its items in order, with their hidden flag. Read when a tab is first
    // shown (all of them at once kept the window from coming up for a while)
    const drafts = new Map();
    const folding = { fold: messageFolding().fold };
    const isMessages = selector => LAYOUT_AREAS.some(area => area.containers.some(container => container.selector === selector && container.perMessage));
    // How each list was when the window opened: only areas changed here are saved (the others
    // keep what is saved, which may be newer than what this page knows)
    const shapeOf = selector => JSON.stringify([isMessages(selector) && folding.fold, drafts.get(selector).map(item => [item.key, Boolean(item.hidden), item.out])]);
    const opened = new Map();
    const load = (area) => {
        if (area.containers.every(({ selector }) => drafts.has(selector))) {
            return;
        }
        listArea(area).forEach((items, selector) => {
            drafts.set(selector, items);
            opened.set(selector, shapeOf(selector));
        });
    };

    const root = document.createElement('div');
    root.className = 'stqa_panel stqa_layout_editor';
    // In the settings window's colours
    paintPalette(root);
    root.innerHTML = `
        <h3>메뉴 정리</h3>
        <div class="stqa_hint">≡를 끌거나, ≡를 누른 뒤 옮길 위치를 누르세요.<br>숨기기: 눈 아이콘(🔒는 숨길 수 없음). 저장해야 적용됩니다.</div>
        <div class="stqa_tabs"></div>
        <div class="stqa_layout_actions">
            <div class="menu_button stqa_panel_button stqa_layout_preview"><i class="fa-solid fa-eye"></i> 미리 보기</div>
            <div class="menu_button stqa_panel_button stqa_layout_reset"><i class="fa-solid fa-rotate-left"></i> 이 탭 초기화</div>
        </div>
        <div class="stqa_tab_body"></div>`;
    const tabs = root.querySelector('.stqa_tabs');
    const body = root.querySelector('.stqa_tab_body');
    let activeArea = LAYOUT_AREAS[0];

    const showArea = (area) => {
        activeArea = area;
        load(area);
        for (const tab of tabs.children) {
            tab.classList.toggle('stqa_tab_active', tab.dataset.title === area.title);
        }
        const sides = area.crossMove || area.domMove;
        body.replaceChildren(...area.containers.map(({ selector, label }) => buildGroup(selector, label, drafts, sides ? area : null, isMessages(selector) ? folding : null)));
        if (sides) {
            const hint = document.createElement('div');
            hint.className = 'stqa_hint';
            hint.textContent = area.domMove
                ? '≡ 를 끌거나 눌러서 왼쪽 열과 오른쪽 열 사이로도 옮길 수 있습니다. (폰에서는 왼쪽 열이 위, 오른쪽 열이 아래에 보입니다)'
                : '≡ 를 끌거나 눌러서 왼쪽과 오른쪽 사이로도 옮길 수 있습니다.';
            body.prepend(hint);
        }
    };
    for (const area of LAYOUT_AREAS) {
        const tab = document.createElement('div');
        tab.className = 'stqa_tab';
        tab.dataset.title = area.title;
        tab.textContent = area.title;
        tab.addEventListener('click', () => showArea(area));
        tabs.append(tab);
    }
    root.querySelector('.stqa_layout_preview').onclick = async () => {
        const view = document.createElement('div');
        view.className = 'stqa_review';
        view.innerHTML = '<h3></h3>';
        view.firstChild.textContent = `${activeArea.title} 미리 보기`;
        for (const { selector, label } of activeArea.containers) {
            const rows = drafts.get(selector);
            const heading = document.createElement('strong');
            heading.textContent = label || '표시할 항목';
            const items = document.createElement('div');
            items.className = 'stqa_menu_sample';
            for (const item of rows.filter(row => !row.hidden && !(row.key === HINT_KEY && folding.fold === 'open'))) {
                const entry = document.createElement('span');
                const icon = document.createElement('i');
                icon.className = item.icon || FALLBACK_ICON;
                entry.append(icon, document.createTextNode(item.label));
                items.append(entry);
            }
            if (!items.childElementCount) items.textContent = '표시할 항목이 없습니다.';
            view.append(heading, items);
            const hidden = rows.filter(row => row.hidden);
            if (hidden.length) {
                const hint = document.createElement('small');
                hint.textContent = `숨김 · ${hidden.map(row => row.label).join(', ')}`;
                view.append(hint);
            }
        }
        const shortcuts = [...document.querySelectorAll('#stqa_floating_panel [data-caption]:not([hidden])')].map(el => el.dataset.caption);
        if (shortcuts.length) {
            const note = document.createElement('div');
            note.textContent = `바로가기는 그대로 유지됩니다.\n${shortcuts.join(' · ')}`;
            view.append(note);
        }
        await new Popup(view, POPUP_TYPE.TEXT, '', { okButton: '편집으로 돌아가기' }).show();
    };
    root.querySelector('.stqa_layout_reset').addEventListener('click', () => {
        listArea(activeArea, { natural: true }).forEach((items, selector) => {
            drafts.set(selector, items);
            isMessages(selector) && (folding.fold = '');
        });
        showArea(activeArea);
    });
    showArea(activeArea);

    const result = await new Popup(root, POPUP_TYPE.CONFIRM, '', {
        okButton: '저장',
        cancelButton: '취소',
        leftAlign: true,
        allowVerticalScrolling: true,
    }).show();
    if (result !== POPUP_RESULT.AFFIRMATIVE) {
        return;
    }
    for (const [selector, items] of drafts) {
        const area = LAYOUT_AREAS.find(entry => entry.containers.some(container => container.selector === selector));
        // (Sides items move between are one area: changed if either side is)
        if (area.containers.every(container => shapeOf(container.selector) === opened.get(container.selector))) {
            continue;
        }
        saveLayout(selector, {
            order: items.map(item => item.key),
            hidden: items.filter(item => item.hidden).map(item => item.key),
            listed: area.crossMove || area.domMove ? area.containers.flatMap(container => drafts.get(container.selector).map(item => item.key)) : items.map(item => item.key),
            ...(isMessages(selector) && { fold: folding.fold, out: items.filter(item => item.out).map(item => item.key) }),
        });
    }
    SillyTavern.getContext().saveSettingsDebounced();
    toastr.success('메뉴 정리를 저장했습니다.', '편의성 모음');
}
