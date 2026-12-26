// "메시지 범위 삭제" and "메시지 범위 숨기기" in the Options menu. Works like ST's own "Delete
// messages": check boxes on the messages and the Delete / Cancel bar in place of the input. Tap
// the first and the last message of a range; only the messages between them are picked (ST's own
// takes everything below the picked message). ST's own bar is reused, so it looks the way the
// theme draws it; for hiding, its button says 숨기기 while picking.
import { MODULE, isOn } from './settings.js';
import { atStartScreen, isGenerating, screenText } from './util.js';

const MODE_CLASS = 'stqa_range_mode';
// ST's own mark for messages picked to be deleted
const PICKED_CLASS = 'selected';
const TITLE = '편의성 모음';

const MODES = Object.freeze({
    delete: { setting: 'rangeDelete', option: 'stqa_option_range_delete', icon: 'fa-eraser', label: '메시지 범위 삭제', command: 'cut' },
    hide: { setting: 'rangeHide', option: 'stqa_option_range_hide', icon: 'fa-eye-slash', label: '메시지 범위 숨기기', command: 'hide', button: '숨기기' },
});

let selectionOwner = null;
let active = null;
let first = null;
let range = null;
let formDisplay = '';
// The bar button's own label, put back after hiding
let okLabel = null;

function messageIdOf(element) {
    const id = Number(element?.closest('#chat .mes')?.getAttribute('mesid'));
    return Number.isInteger(id) ? id : null;
}

function mark(from, to) {
    for (const element of document.querySelectorAll('#chat .mes')) {
        const id = messageIdOf(element);
        const picked = id !== null && id >= from && id <= to;
        element.classList.toggle(PICKED_CLASS, picked);
        const box = element.querySelector(':scope > .del_checkbox');
        if (box) {
            box.checked = picked;
        }
    }
}

// While picking (here, or in ST's own "Delete messages"): the shortcuts' move buttons (those
// switched on), on buttons of their own (the shortcut panel sits by the input bar, which is hidden)
const STEPS_ID = 'stqa_range_steps';
const STEP_BUTTONS = Object.freeze([
    { key: 'top', icon: 'fa-angles-up', title: '맨 위로', side: 0 },
    { key: 'up', icon: 'fa-angle-up', title: '한 메시지 위로', side: 0 },
    { key: 'down', icon: 'fa-angle-down', title: '한 메시지 아래로', side: 1 },
    { key: 'bottom', icon: 'fa-angles-down', title: '맨 아래로', side: 1 },
]);

function showSteps() {
    document.getElementById(STEPS_ID)?.cleanup?.();
    document.getElementById(STEPS_ID)?.remove();
    // A switch of their own (not the shortcuts')
    const shown = isOn('rangeStepButtons') ? STEP_BUTTONS : [];
    if (!shown.length) {
        return;
    }
    const steps = document.createElement('div');
    steps.id = STEPS_ID;
    // Upward ones at the left edge, downward ones at the right
    const sides = [document.createElement('div'), document.createElement('div')];
    sides.forEach(side => side.className = 'stqa_range_steps_side');
    for (const { key, icon, title, side } of shown) {
        const button = document.createElement('div');
        button.className = `stqa_range_step fa-solid ${icon}`;
        button.title = title;
        button.addEventListener('click', (event) => {
            event.stopPropagation();
            document.dispatchEvent(new CustomEvent('stqa-shortcut', { detail: key }));
        });
        sides[side].append(button);
    }
    const chat = document.getElementById('chat');
    if (chat) {
        const update = () => {
            const top = chat.scrollTop <= 1 && Number(chat.querySelector('.mes[mesid]')?.getAttribute('mesid')) === 0;
            const bottom = chat.scrollHeight - chat.clientHeight - chat.scrollTop <= 1;
            sides.forEach((side, i) => {
                side.inert = i ? bottom : top;
                side.style.opacity = side.inert ? '.35' : '';
            });
        };
        chat.addEventListener('scroll', update, { passive: true });
        steps.cleanup = () => chat.removeEventListener('scroll', update);
        requestAnimationFrame(update);
    }
    steps.append(...sides);
    // A row of its own right above the bar standing in for the input, as the shortcuts are above
    // the input: part of the page, so the chat ends above it and nothing lies over the messages
    const bar = document.getElementById('dialogue_del_mes');
    bar ? bar.before(steps) : document.body.append(steps);
}

/**
 * The buttons as the delete bar and the settings are now: they come and go with the bar (ST's
 * delete mode and this one both show it). `again`: drawn anew where they are.
 */
function syncSteps(again = false) {
    const bar = document.getElementById('dialogue_del_mes');
    const shown = Boolean(bar) && getComputedStyle(bar).display !== 'none';
    const steps = document.getElementById(STEPS_ID);
    if (shown && (!steps || again)) {
        showSteps();
    } else if (!shown && steps) {
        steps.cleanup?.();
        steps.remove();
    }
}

function watchBar() {
    const bar = document.getElementById('dialogue_del_mes');
    if (!bar) {
        return;
    }
    new MutationObserver(() => syncSteps()).observe(bar, { attributes: true, attributeFilter: ['style', 'class'] });
}

function stop() {
    if (!active) {
        return;
    }
    active = null;
    document.getElementById('stqa_range_note')?.remove();
    first = range = null;
    mark(-1, -1);
    document.body.classList.remove(MODE_CLASS);
    document.getElementById('dialogue_del_mes')?.style.setProperty('display', 'none');
    const ok = document.getElementById('dialogue_del_mes_ok');
    if (ok && okLabel !== null) {
        ok.innerHTML = okLabel;
    }
    okLabel = null;
    const form = document.getElementById('send_form');
    if (form) {
        form.style.display = formDisplay;
    }
    document.removeEventListener('click', onClick, true);
}

async function apply() {
    const picked = range;
    const owner = selectionOwner;
    const { command } = MODES[active];
    stop();
    // (Not while a reply is being written: the last messages are still changing)
    // (The input bar is hidden in this mode, so the stop button is asked how it is set to show)
    const stopButton = document.getElementById('mes_stop');
    if (picked && stopButton && getComputedStyle(stopButton).display !== 'none') {
        toastr.info('답변 생성이 끝난 뒤 다시 시도해 주세요.', TITLE);
        return;
    }
    if (!picked) return;
    const same = () => {
        const context = SillyTavern.getContext();
        return context.chat === owner.chat && owner.id === context.getCurrentChatId() && owner.character === context.characterId && owner.group === context.groupId;
    };
    if (!same()) return;
    const [start, end] = picked;
    const selected = owner.chat.slice(start, end + 1);
    if (selected.length !== end - start + 1) return;
    if (command === 'cut') {
        const { Popup, POPUP_TYPE, POPUP_RESULT } = SillyTavern.getContext();
        const content = document.createElement('div');
        content.className = 'stqa_review';
        content.innerHTML = '<h3></h3><div></div>';
        content.firstChild.textContent = `메시지 ${selected.length}개를 삭제할까요?`;
        content.lastChild.textContent = [...new Set(picked)].map(id => {
            const m = owner.chat[id];
            return `#${id}  ${screenText(m.extra?.display_text ?? m.mes ?? '', m.is_user, true).slice(0, 72)}`;
        }).join('\n');
        const answer = await new Popup(content, POPUP_TYPE.CONFIRM, '', { okButton: '삭제', cancelButton: '취소' }).show();
        if (answer !== POPUP_RESULT.AFFIRMATIVE) return;
    }
    if (!same() || isGenerating() || selected.some((m, i) => m !== owner.chat[start + i])) {
        toastr.warning('대화가 바뀌었습니다. 범위를 다시 선택하세요.', TITLE);
        return;
    }
    await SillyTavern.getContext().executeSlashCommandsWithOptions(`/${command} ${start}-${end}`);
}

/** While picking, taps on messages and on the bar's buttons are ours, not ST's. */
function onClick(event) {
    if (event.target.closest('#dialogue_del_mes_ok')) {
        event.preventDefault();
        event.stopPropagation();
        // (Named now: applying ends the mode)
        const mode = active;
        apply().catch(error => console.error(`[${MODULE}] Range ${mode} failed`, error));
        return;
    }
    if (event.target.closest('#dialogue_del_mes_cancel')) {
        event.preventDefault();
        event.stopPropagation();
        stop();
        return;
    }
    const id = messageIdOf(event.target);
    if (id === null) {
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    // First tap: the start; second tap: the end; a tap after that starts over
    if (first === null) {
        first = id;
        range = [id, id];
    } else {
        range = [Math.min(first, id), Math.max(first, id)];
        first = null;
    }
    mark(...range);
    const note = document.getElementById('stqa_range_note');
    if (note) note.textContent = first === null ? `#${range[0]} ~ #${range[1]} · ${range[1] - range[0] + 1}개 선택` : `시작 #${first} · 끝 메시지를 선택하세요.`;
}

function start(mode) {
    // (ST's start messages are no chat)
    if (!SillyTavern.getContext().chat.length || atStartScreen()) {
        toastr.info('메시지가 없습니다.', TITLE);
        return;
    }
    stop();
    // ST's own delete mode open: close it first
    if (document.getElementById('dialogue_del_mes')?.style.display === 'block') {
        document.getElementById('dialogue_del_mes_cancel')?.click();
    }
    const form = document.getElementById('send_form');
    const bar = document.getElementById('dialogue_del_mes');
    if (!form || !bar) {
        return;
    }
    active = mode;
    const c = SillyTavern.getContext();
    selectionOwner = { chat: c.chat, id: c.getCurrentChatId(), character: c.characterId, group: c.groupId };
    const note = document.createElement('small');
    note.id = 'stqa_range_note';
    note.textContent = mode === 'hide' ? '시작 메시지를 선택하세요. 숨긴 글은 AI에게 보내지 않습니다.' : '삭제할 첫 메시지를 선택하세요.';
    bar.before(note);
    first = range = null;
    // Chat search standing in for the input: closed first (so the input bar comes back after)
    document.querySelector('#stqa_search_bar [data-step="close"]')?.click();
    formDisplay = form.style.display === 'none' ? '' : form.style.display;
    form.style.display = 'none';
    bar.style.display = 'block';
    const ok = document.getElementById('dialogue_del_mes_ok');
    if (ok && MODES[mode].button) {
        okLabel = ok.innerHTML;
        ok.textContent = MODES[mode].button;
    }
    document.body.classList.add(MODE_CLASS);
    // Added after the menu's own click, so the tap that opened this doesn't pick a message
    setTimeout(() => active && document.addEventListener('click', onClick, true));
}

export function applyRangeDelete() {
    for (const [mode, { setting, option }] of Object.entries(MODES)) {
        const item = document.getElementById(option);
        if (item) {
            item.hidden = !isOn(setting);
        }
        if (active === mode && !isOn(setting)) {
            stop();
        }
    }
    // (The floating buttons switched off or changed while the bar is up)
    syncSteps(true);
}

export function initRangeDelete() {
    watchBar();
    const menu = document.querySelector('#options .options-content');
    if (!menu) {
        return;
    }
    // Next to ST's own "Delete messages"
    let after = document.getElementById('option_delete_mes');
    for (const [mode, { option, icon, label }] of Object.entries(MODES)) {
        const item = document.createElement('a');
        item.id = option;
        item.innerHTML = `<i class="fa-lg fa-solid ${icon}"></i><span>${label}</span>`;
        item.addEventListener('click', () => {
            // Close the Options menu the way its own button does, so it is out of the way
            if (document.getElementById('options')?.style.display !== 'none') {
                document.getElementById('options_button')?.click();
            }
            Promise.resolve(start(mode)).catch(error => console.error(`[${MODULE}] Range ${mode} failed`, error));
        });
        after ? after.after(item) : menu.append(item);
        after = item;
    }
    applyRangeDelete();
    const { eventSource, eventTypes } = SillyTavern.getContext();
    eventSource.on(eventTypes.CHAT_CHANGED, stop);
}
