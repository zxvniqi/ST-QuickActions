// Hiding and showing messages, picked in the chat itself. While picking, a bar stands in for the
// input: range (tap the first and the last message, then 숨기기 or 보이기) or one by one (a tap
// flips that message at once). Hidden messages are dimmed and marked with an eye, and the bar
// counts them. Hidden: ST keeps the message in the chat but leaves it out of the prompt.
import { MODULE, isOn } from './settings.js';
import { atStartScreen, isGenerating } from './util.js';
import { showStepsAbove } from './range-delete.js';

const TITLE = '편의성 모음';
const MODE_CLASS = 'stqa_vis_mode';
const PICKED_CLASS = 'stqa_vis_picked';
const BAR_ID = 'stqa_vis_bar';

// While picking: { mode: 'range' | 'one', first, range, bar, form, formDisplay, chatId }
let picking = null;
let busy = false;
let watching = false;

const idOf = element => {
    const id = Number(element?.closest('#chat .mes')?.getAttribute('mesid'));
    return Number.isInteger(id) ? id : null;
};

function draw() {
    const { chat } = SillyTavern.getContext();
    const { mode, first, range, bar } = picking;
    for (const element of document.querySelectorAll('#chat .mes')) {
        const id = idOf(element);
        const picked = mode === 'range' && id !== null && (range ? id >= range[0] && id <= range[1] : id === first);
        element.classList.toggle(PICKED_CLASS, picked);
    }
    bar.dataset.mode = mode;
    for (const button of bar.querySelectorAll('[data-mode]')) {
        button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    }
    bar.querySelector('.stqa_vis_count span').textContent = `${chat.filter(message => message.is_system).length} / ${chat.length}`;
    const ready = mode === 'range' && first !== null;
    for (const button of bar.querySelectorAll('[data-act="hide"], [data-act="show"]')) {
        button.classList.toggle('disabled', !ready);
    }
}

function stop() {
    if (!picking) {
        return;
    }
    const { bar, form, formDisplay } = picking;
    picking = null;
    document.removeEventListener('click', onClick, true);
    document.body.classList.remove(MODE_CLASS);
    document.querySelectorAll(`#chat .${PICKED_CLASS}`).forEach(element => element.classList.remove(PICKED_CLASS));
    showStepsAbove(null);
    bar.remove();
    form.style.display = formDisplay;
}

/** Messages from one number to another hidden or shown (ST's own commands, which save the chat). */
async function setHidden(from, to, hidden) {
    const context = SillyTavern.getContext();
    if (isGenerating()) {
        toastr.info('답변 생성 중에는 할 수 없습니다.', TITLE);
        return false;
    }
    busy = true;
    try {
        await context.executeSlashCommandsWithOptions(`/${hidden ? 'hide' : 'unhide'} ${from}-${to}`);
        return true;
    } catch (error) {
        console.error(`[${MODULE}] Hiding messages failed`, error);
        toastr.error('바꾸지 못했습니다.', TITLE);
        return false;
    } finally {
        busy = false;
    }
}

async function onClick(event) {
    if (!picking || event.target.closest('#stqa_range_steps')) {
        return;
    }
    const act = event.target.closest(`#${BAR_ID} [data-act]`)?.dataset.act;
    const mode = event.target.closest(`#${BAR_ID} [data-mode]`)?.dataset.mode;
    const id = idOf(event.target);
    if (!act && !mode && id === null) {
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (busy) {
        return;
    }
    const { chat, getCurrentChatId } = SillyTavern.getContext();
    if (getCurrentChatId() !== picking.chatId) {
        stop();
        return;
    }
    if (act === 'close') {
        stop();
    } else if (mode) {
        Object.assign(picking, { mode, first: null, range: null });
        draw();
    } else if (act) {
        if (picking.first === null) {
            return;
        }
        const [from, to] = picking.range ?? [picking.first, picking.first];
        const hidden = act === 'hide';
        if (await setHidden(from, to, hidden) && picking) {
            Object.assign(picking, { first: null, range: null });
            draw();
            toastr.info(`${to - from + 1}개를 ${hidden ? '숨겼습니다' : '다시 보이게 했습니다'}.`, TITLE);
        }
    } else if (picking.mode === 'one') {
        await setHidden(id, id, !chat[id]?.is_system) && picking && draw();
    } else {
        // First tap: the start; second tap: the end; a tap after that starts over
        if (picking.first === null || picking.range) {
            Object.assign(picking, { first: id, range: null });
        } else {
            picking.range = [Math.min(picking.first, id), Math.max(picking.first, id)];
        }
        draw();
    }
}

/** Picking started (or, already picking, ended). */
export function editVisibility() {
    if (picking) {
        stop();
        return;
    }
    const context = SillyTavern.getContext();
    const form = document.getElementById('send_form');
    if (!context.chat.length || atStartScreen() || !form) {
        toastr.info('메시지가 없습니다.', TITLE);
        return;
    }
    // ST's delete mode, this extension's range mode or its search standing in for the input: closed first
    if (document.getElementById('dialogue_del_mes')?.style.display === 'block') {
        document.getElementById('dialogue_del_mes_cancel')?.click();
    }
    document.querySelector('#stqa_search_bar [data-step="close"]')?.click();
    const bar = document.createElement('div');
    bar.id = BAR_ID;
    bar.innerHTML = `
        <div class="stqa_vis_seg">
            <div class="fa-solid fa-arrows-up-down" data-mode="range" title="범위로 고르기"></div>
            <div class="fa-solid fa-hand-pointer" data-mode="one" title="하나씩 바꾸기"></div>
        </div>
        <div class="stqa_vis_count" title="숨긴 메시지 / 전체"><i class="fa-solid fa-eye-slash"></i> <span></span></div>
        <div class="menu_button" data-act="hide">숨기기</div>
        <div class="menu_button" data-act="show">보이기</div>
        <div class="menu_button fa-solid fa-xmark" data-act="close" title="닫기"></div>`;
    picking = {
        mode: 'range', first: null, range: null, bar, form,
        formDisplay: form.style.display === 'none' ? '' : form.style.display,
        chatId: context.getCurrentChatId(),
    };
    form.style.display = 'none';
    form.after(bar);
    document.body.classList.add(MODE_CLASS);
    draw();
    showStepsAbove(bar);
    // Added after the tap that opened this, so that tap doesn't pick a message
    setTimeout(() => picking && document.addEventListener('click', onClick, true));
    if (!watching) {
        watching = true;
        const { eventSource, eventTypes } = context;
        eventSource.on(eventTypes.CHAT_CHANGED, stop);
    }
}

/** Switched off while picking: picking ends. */
export function applyVisibility() {
    isOn('visibilityEditor') || stop();
}
