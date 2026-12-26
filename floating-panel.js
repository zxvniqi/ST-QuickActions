// Chat shortcuts behind one small button: tap it to open the shortcuts, tap again to fold them.
// In the input bar (the shortcuts open as a row above the input, in the page flow, so they
// cover nothing) or floating (a small button stuck to a screen edge; long-press to move it).
// The floating position is kept as a share of the window, so it stays put after a rotation.
import { MODULE, getSettings, isOn, paintPalette } from './settings.js';
import { isGenerating, atStartScreen } from './util.js';
import { getStoredName, setOverride, setOverrideEnabled, setStatusRealName, setNameSwap } from './name-override.js';
import { openVisibility } from './visibility.js';
import { openShared, switchInShortcuts } from './prompt-switch.js';
import { findMenuItem, listItems } from './layout-manager.js';
import { dressIcon, matchPaper } from './shortcut-icons.js';
import { settingsOnPage, openExtensionLink, letterOf, iconFor, pickIcon, applyExtensionLinks, tabSelectFor, savePinnedTabs } from './extension-links.js';
// Whole modules, not names: one ST renames leaves the rest of this extension loading
import * as script from '../../../../script.js';
import * as utils from '../../../utils.js';

const PANEL_ID = 'stqa_floating_panel';
const INPUT_TOGGLE_ID = 'stqa_shortcuts_toggle';
const LONG_PRESS_MS = 400;
const MOVE_TOLERANCE = 8; // px a finger may wobble before a press counts as a scroll attempt
// Holding 한 메시지 위로 / 아래로 scrolls the chat slowly, this many px a second, until let go
const CREEP_PX_PER_SECOND = 220;
const EDGE = 4;
const TITLE = '편의성 모음';

/** The buttons, in panel order; each can be switched off in the settings. */
const FLOATING_BUTTONS = Object.freeze([
    { key: 'deleteLast', icon: 'fa-trash-can', label: '마지막 메시지 삭제' },
    { key: 'top', icon: 'fa-angles-up', label: '맨 위로' },
    { key: 'up', icon: 'fa-angle-up', label: '한 메시지 위로' },
    { key: 'jump', icon: 'fa-hashtag', label: '번호로 이동' },
    { key: 'down', icon: 'fa-angle-down', label: '한 메시지 아래로' },
    { key: 'bottom', icon: 'fa-angles-down', label: '맨 아래로' },
    { key: 'hideRange', icon: 'fa-comment-slash', label: '메시지 숨기기·삭제' },
    { key: 'names', icon: 'fa-id-badge', label: '이름 바꾸기' },
    { key: 'sharedPrompts', icon: 'stqa_icon_cards', label: '프롬프트 스위치' },
]);

// Buttons that belong to a feature with a switch of its own: there only while that feature puts them there
const FEATURE_BUTTONS = Object.freeze({ sharedPrompts: switchInShortcuts });

/**
 * The buttons in the order set in the settings (long-press a chip there to move it). Buttons
 * that order doesn't know yet (added in later versions) go right after the button they follow
 * in the default order.
 */
export function orderedFloatingButtons() {
    const buttons = [...FLOATING_BUTTONS, ...extraButtons()];
    const keys = buttons.map(button => button.key);
    const order = (getSettings().floatingOrder ?? []).filter(key => keys.includes(key));
    keys.forEach((key, index) => {
        if (!order.includes(key)) {
            const previous = keys.slice(0, index).findLast(other => order.includes(other));
            order.splice(previous ? order.indexOf(previous) + 1 : 0, 0, key);
        }
    });
    return order.map(key => buttons.find(button => button.key === key));
}

/** Where menu items can be taken from for the shortcuts. */
const MENU_SOURCES = Object.freeze([
    { title: '확장 메뉴 (마법봉)', selectors: ['#extensionsMenu'] },
    { title: '옵션 메뉴 (☰)', selectors: ['#options .options-content'] },
    { title: '입력창 버튼', selectors: ['#leftSendForm', '#rightSendForm'] },
]);
const FALLBACK_ICON = 'fa-solid fa-puzzle-piece';
// Extensions' settings (the Extensions drawer opened at them) stand in the list as this "selector"
const EXTENSION_SETTINGS = 'extensions';
// Size classes a menu icon may carry (fa-lg in the Options menu): the shortcuts size their icons themselves
const iconWithoutSize = icon => icon.split(/\s+/).filter(name => name && !/^fa-(lg|xl|2xl|xs|sm|2xs|fw|\d+x)$/.test(name)).join(' ');
const extraKey = (selector, key) => `menu:${selector}|${key}`;

/** Menu items added to the shortcuts (settings: { selector, key, label, icon }). */
function extraButtons() {
    return (getSettings().floatingExtras ?? []).map((item) => {
        // An extension's settings: the icon picked for it (확장 설정 바로가기), else its own, else
        // the first letter of its name
        const icon = item.selector === EXTENSION_SETTINGS ? iconFor(item.key, item.icon) : item.icon;
        return {
            key: extraKey(item.selector, item.key),
            icon: iconWithoutSize(icon || '') || FALLBACK_ICON,
            letter: item.selector === EXTENSION_SETTINGS && !icon ? letterOf(item.label) : '',
            label: item.label,
            menuItem: item,
        };
    });
}

/** Taps the menu item a shortcut stands for, where the page has it (the menu needn't be open). */
function runMenuItem(key) {
    const item = (getSettings().floatingExtras ?? []).find(entry => extraKey(entry.selector, entry.key) === key);
    if (item?.selector === EXTENSION_SETTINGS) {
        return openExtensionLink(item.key, item.label);
    }
    const element = item && findMenuItem(item.selector, item.key);
    if (!element) {
        toastr.warning(`"${item?.label ?? '?'}" 항목을 찾지 못했습니다. 그 확장이 꺼져 있거나 이름이 바뀌었을 수 있습니다.`, TITLE);
        return;
    }
    element.click();
}

/**
 * Picks menu items to add to the shortcuts: the wand menu, the Options menu and the input bar
 * buttons, each with its icon and name; the ones added already come ticked.
 * @returns {Promise<boolean>} whether the list was changed
 */
export async function pickMenuItems() {
    const { Popup, POPUP_TYPE, POPUP_RESULT } = SillyTavern.getContext();
    const settings = getSettings();
    const chosen = new Set((settings.floatingExtras ?? []).map(item => extraKey(item.selector, item.key)));
    const entries = new Map();
    const root = document.createElement('div');
    root.className = 'stqa_panel stqa_menu_pick';
    // (Opened from the settings window: in its colours)
    paintPalette(root);
    root.innerHTML = '<h3>바로가기에 메뉴 항목 추가</h3><div class="stqa_hint">선택한 메뉴를 바로가기에서 실행할 수 있습니다.</div>';
    // Extensions' settings (hidden ones in 메뉴 정리 too: reached through the shortcut)
    const extensionSettings = settingsOnPage().map(entry => ({ key: entry.key, label: entry.label, icon: entry.icon, selector: EXTENSION_SETTINGS, entry }));
    // The tab each opens on (as in 확장 설정 바로가기), saved with the list
    const tabSelects = [];
    // Their icons can be picked here too (the same ones 확장 설정 바로가기 picks), saved with the list
    const icons = { ...(settings.extensionIcons ?? {}) };
    const iconsBefore = JSON.stringify(icons);
    for (const { title, selectors } of [...MENU_SOURCES, { title: '확장 설정', selectors: [] }]) {
        // The shortcuts' own ··· isn't one to add
        const items = (selectors.length ? selectors.flatMap(selector => listItems(selector, { natural: true }).map(item => ({ ...item, selector }))) : extensionSettings)
            .filter(item => item.key !== INPUT_TOGGLE_ID);
        if (!items.length) {
            continue;
        }
        const group = document.createElement('div');
        group.className = 'stqa_menu_pick_group';
        group.innerHTML = '<div class="stqa_layout_group_title"></div>';
        group.firstElementChild.textContent = title;
        for (const item of items) {
            const key = extraKey(item.selector, item.key);
            entries.set(key, { selector: item.selector, key: item.key, label: item.label, icon: item.icon });
            const row = document.createElement('label');
            row.className = 'stqa_menu_pick_row';
            row.innerHTML = '<input type="checkbox"><i></i><span></span>';
            row.querySelector('input').dataset.key = key;
            row.querySelector('input').checked = chosen.has(key);
            row.querySelector('span').textContent = item.label;
            if (item.selector === EXTENSION_SETTINGS) {
                const iconButton = row.querySelector('i');
                const draw = () => {
                    const icon = icons[item.key] || item.icon;
                    iconButton.className = `stqa_menu_pick_icon ${icon || 'stqa_link_letter'}`;
                    iconButton.textContent = icon ? '' : letterOf(item.label);
                };
                draw();
                iconButton.title = '아이콘 고르기';
                iconButton.addEventListener('click', async (event) => {
                    // (Not a tick of the row)
                    event.preventDefault();
                    event.stopPropagation();
                    const icon = await pickIcon(item.label);
                    if (icon === null) {
                        return;
                    }
                    icon ? (icons[item.key] = icon) : delete icons[item.key];
                    draw();
                });
            } else {
                row.querySelector('i').className = item.icon || FALLBACK_ICON;
            }
            const tabSelect = item.selector === EXTENSION_SETTINGS ? tabSelectFor(item.entry) : null;
            if (tabSelect) {
                // Inside its row's box, under the name (a tap on it ticks nothing)
                tabSelect.classList.add('stqa_menu_pick_tab');
                tabSelects.push(tabSelect);
                row.classList.add('stqa_menu_pick_with_tab');
                row.append(tabSelect);
            }
            group.append(row);
        }
        root.append(group);
    }
    const result = await new Popup(root, POPUP_TYPE.CONFIRM, '', { okButton: '저장', cancelButton: '취소', leftAlign: true, allowVerticalScrolling: true }).show();
    if (result !== POPUP_RESULT.AFFIRMATIVE) {
        return false;
    }
    const ticked = [...root.querySelectorAll('input:checked')].map(input => input.dataset.key);
    // Items added before that aren't on the page right now (an extension switched off) stay
    const kept = (settings.floatingExtras ?? []).filter(item => !entries.has(extraKey(item.selector, item.key)));
    settings.floatingExtras = [...kept, ...ticked.map(key => entries.get(key))];
    const iconsChanged = JSON.stringify(icons) !== iconsBefore;
    iconsChanged && (settings.extensionIcons = icons);
    tabSelects.length && savePinnedTabs(Object.fromEntries(tabSelects.map(select => [select.dataset.key, select.value])));
    SillyTavern.getContext().saveSettingsDebounced();
    applyFloatingSettings();
    iconsChanged && applyExtensionLinks();
    return true;
}

export const FLOATING_LAYOUTS = Object.freeze([
    { value: 'input', label: '입력창 위에 펼치기 (⋯ 버튼)' },
    { value: 'fixed', label: '입력창 위에 항상 보이기' },
    { value: 'vertical', label: '떠 있는 버튼 (세로로 펼치기)' },
    { value: 'horizontal', label: '떠 있는 버튼 (가로로 펼치기)' },
]);

let panel = null;
let inputToggle = null;
let open = false;

/**
 * Draws the older messages down to this one if they aren't drawn yet. Scrolling is left to the
 * caller: /chat-jump also starts a smooth scroll of its own, which on phones kept going against
 * the settling (and the finger) and could throw the chat to another message seconds later.
 */
async function jumpTo(messageId) {
    const first = Number(document.querySelector('#chat > .mes[mesid]')?.getAttribute('mesid'));
    if (Number.isInteger(first) && messageId < first) {
        await script.showMoreMessages(first - messageId);
    }
}

/**
 * Moves the chat to a spot and keeps it there while messages and pictures are still being
 * drawn (a smooth scroll stops halfway when the chat grows under it). `target` gives the
 * scroll position wanted, asked again each frame as things move.
 */
// The settling in progress: a new one (a second tap) takes over from it
let settling = 0;

/**
 * Whether the chat was scrolled by hand since `spot` ({ top, height } taken right after our own
 * scroll). A finger on a status panel or HTML card (an iframe) sends no touch event to the page,
 * so the scroll itself is what tells: it moved while the chat's height stayed the same (a
 * message growing above moves it too, but changes the height).
 */
const scrolledByHand = (chat, spot) => Math.abs(chat.scrollTop - spot.top) > 4 && chat.scrollHeight === spot.height;
const spotOf = chat => ({ top: chat.scrollTop, height: chat.scrollHeight });

// The longest a move waits for the pictures where it lands
const PICTURE_WAIT_MS = 300;

/**
 * Loads and decodes the pictures of the messages a move lands on, before moving. Performance
 * Optimizer and the like make chat pictures load only when they come near and decode later;
 * landing on them in one go showed blank boxes that then popped in and pushed the text (a stutter).
 */
function preparePictures(messages) {
    const pictures = messages.filter(Boolean).flatMap(message => [...message.querySelectorAll('.mes_text img')]);
    if (!pictures.length) {
        return Promise.resolve();
    }
    for (const picture of pictures) {
        picture.loading === 'lazy' && (picture.loading = 'eager');
    }
    const decoded = Promise.all(pictures.map(picture => picture.decode().catch(() => {})));
    return Promise.race([decoded, new Promise(resolve => setTimeout(resolve, PICTURE_WAIT_MS))]);
}

function settle(chat, target) {
    const run = ++settling;
    let frame = 0;
    let steady = 0;
    let last = null;
    let height = null;
    let spot = null;
    // The user scrolling by hand takes over
    const stopNow = () => (frame = Infinity);
    chat.addEventListener('touchstart', stopNow, { once: true, passive: true });
    chat.addEventListener('wheel', stopNow, { once: true, passive: true });
    const step = () => {
        if (run !== settling || (spot && scrolledByHand(chat, spot))) {
            frame = Infinity;
        }
        if (frame === Infinity) {
            chat.removeEventListener('touchstart', stopNow);
            chat.removeEventListener('wheel', stopNow);
            return;
        }
        chat.scrollTo({ top: target(), behavior: 'instant' });
        spot = spotOf(chat);
        steady = chat.scrollTop === last && chat.scrollHeight === height ? steady + 1 : 0;
        last = chat.scrollTop;
        height = chat.scrollHeight;
        // Until nothing has moved for a while (about half a second), at most about 3 seconds
        if (steady < 30 && ++frame < 180) {
            requestAnimationFrame(step);
        } else {
            chat.removeEventListener('touchstart', stopNow);
            chat.removeEventListener('wheel', stopNow);
        }
    };
    step();
}

/** The chat's top or bottom end. */
function settleAtEnd(top) {
    const chat = document.getElementById('chat');
    chat && settle(chat, () => (top ? 0 : chat.scrollHeight));
}

/** The message's top edge at the top of the chat. */
async function settleAtMessage(messageId) {
    const chat = document.getElementById('chat');
    const message = chat?.querySelector(`.mes[mesid="${messageId}"]`);
    if (!message) {
        return;
    }
    showForReal([message.previousElementSibling, message, message.nextElementSibling]);
    await preparePictures([message, message.nextElementSibling]);
    settle(chat, () => chat.scrollTop + message.getBoundingClientRect().top - chat.getBoundingClientRect().top);
}

async function scrollToTop() {
    // Older messages that aren't drawn yet are loaded first
    await jumpTo(0);
    settleAtEnd(true);
}

function scrollToBottom() {
    settleAtEnd(false);
}

/**
 * The message being read: the one at the top edge of the chat (the first one that reaches
 * below it), and whether its top is scrolled out of sight.
 */
function messageInView(chat) {
    const top = chat.getBoundingClientRect().top;
    const messages = [...chat.querySelectorAll(':scope > .mes[mesid]')].filter(element => element.offsetParent);
    // Some room either way: themes let messages overlap by a pixel or two, and the one just
    // passed must not count as the one being read
    const index = messages.findIndex(element => element.getBoundingClientRect().bottom > top + 12);
    return index === -1 ? null : { messages, index, cut: messages[index].getBoundingClientRect().top < top - 12 };
}

// Messages drawn in full for a moment (see showForReal), and when to let them go again
const forced = new Set();
let releaseTimer = null;

/**
 * Chat virtualizers (Performance Optimizer and the like) skip drawing messages out of sight
 * (`content-visibility: auto`), giving them a made-up height until they come near. Measured
 * then, they are in the wrong place, so a jump lands somewhere else. These messages are drawn
 * in full for a moment before measuring; let go afterwards, they keep their real size.
 */
export function showForReal(elements) {
    for (const element of elements) {
        if (element && !forced.has(element) && getComputedStyle(element).contentVisibility === 'auto') {
            element.style.contentVisibility = 'visible';
            forced.add(element);
        }
    }
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(() => {
        forced.forEach(element => element.style.removeProperty('content-visibility'));
        forced.clear();
    }, 3000);
}

/**
 * Puts a drawn message's top edge at the top of the chat in one go, once its pictures are in.
 * Messages that change size after it (chat virtualizers shrink the ones out of sight) are left to
 * the browser's scroll anchoring, which keeps the message in place without a visible jump;
 * aligning again every frame would fight it. One check a moment later puts it right if it still
 * drifted.
 */
async function alignMessage(chat, message) {
    const run = ++settling;
    const start = spotOf(chat);
    await preparePictures([message, message.nextElementSibling]);
    // A newer move, or the user scrolling meanwhile, takes over
    if (run !== settling || scrolledByHand(chat, start)) {
        return;
    }
    const align = () => chat.scrollTo({ top: chat.scrollTop + message.getBoundingClientRect().top - chat.getBoundingClientRect().top, behavior: 'instant' });
    align();
    const spot = spotOf(chat);
    setTimeout(() => {
        // Not after the user started scrolling: that would pull the chat back
        if (run === settling && !scrolledByHand(chat, spot) && Math.abs(message.getBoundingClientRect().top - chat.getBoundingClientRect().top) > 2) {
            align();
        }
    }, 250);
}

/**
 * One message up or down from the one being read, its top edge at the top of the chat. Up from
 * the middle of a long message goes to that message's own start first. Up from the first one
 * drawn loads the older ones (like 번호로 이동).
 */
async function stepMessage(direction) {
    const chat = document.getElementById('chat');
    const first = chat && messageInView(chat);
    if (!first) {
        toastr.info('메시지가 없습니다.', TITLE);
        return;
    }
    // The messages around the spot drawn for real, then the spot found again on real sizes
    showForReal(first.messages.slice(Math.max(0, first.index - 2), first.index + 3));
    const now = messageInView(chat);
    if (!now) {
        return;
    }
    const { messages, index, cut } = now;
    if (direction < 0) {
        if (cut) {
            alignMessage(chat, messages[index]);
            return;
        }
        if (index > 0) {
            alignMessage(chat, messages[index - 1]);
            return;
        }
        const id = Number(messages[0].getAttribute('mesid'));
        if (id > 0) {
            await jumpTo(id - 1);
            settleAtMessage(id - 1);
        }
        return;
    }
    if (index < messages.length - 1) {
        alignMessage(chat, messages[index + 1]);
    } else {
        scrollToBottom();
    }
}

// (Asked once at a time: a second press while asked does nothing)
let askingDelete = false;

async function deleteLastMessage() {
    if (askingDelete) {
        return;
    }
    askingDelete = true;
    try {
        await askAndDeleteLast();
    } finally {
        askingDelete = false;
    }
}

async function askAndDeleteLast() {
    const context = SillyTavern.getContext();
    if (!context.chat.length) {
        toastr.info('메시지가 없습니다.', TITLE);
        return;
    }
    if (isGenerating()) {
        toastr.info('답변 생성 중에는 지울 수 없습니다.', TITLE);
        return;
    }
    // The very message asked about: the question may stay up while another chat opens or a reply comes
    const chatId = context.getCurrentChatId();
    const last = context.chat.at(-1);
    // With swipes: the one on show alone, or the whole message
    const swipe = Array.isArray(last.swipes) && last.swipes.length > 1 && typeof context.deleteMessage === 'function'
        ? Math.min(Math.max(0, last.swipe_id ?? 0), last.swipes.length - 1)
        : null;
    let choice;
    if (swipe === null) {
        choice = await context.Popup.show.confirm('최근 메시지 삭제', '되돌릴 수 없습니다.') ? 'message' : null;
    } else {
        const result = await new context.Popup(`<h3>최근 메시지 삭제</h3><div>스와이프 ${swipe + 1}/${last.swipes.length}</div>`, context.POPUP_TYPE.CONFIRM, '', {
            okButton: '현재 답변만 삭제',
            cancelButton: '취소',
            customButtons: ['메시지 전체 삭제'],
        }).show();
        choice = result === context.POPUP_RESULT.AFFIRMATIVE ? 'swipe' : result === 2 ? 'message' : null;
    }
    const now = SillyTavern.getContext();
    // (The swipe on show must still be the one asked about)
    if (!choice || now.getCurrentChatId() !== chatId || now.chat.at(-1) !== last || (choice === 'swipe' && (last.swipe_id ?? 0) !== swipe) || isGenerating()) {
        choice && toastr.info('그사이 채팅이 바뀌어 지우지 않았습니다.', TITLE);
        return;
    }
    // ST's own deletion (it keeps the last-message marks, swipe arrows and the chat's state right)
    if (choice === 'swipe') {
        await now.deleteMessage(now.chat.length - 1, swipe, false);
    } else {
        typeof now.deleteMessage === 'function'
            ? await now.deleteMessage(now.chat.length - 1, undefined, false)
            : await now.deleteLastMessage();
    }
    await now.saveChat();
}

async function askAndJump() {
    const context = SillyTavern.getContext();
    const last = context.chat.length - 1;
    if (last < 0) {
        toastr.info('메시지가 없습니다.', TITLE);
        return;
    }
    const popup = new context.Popup('<h3>이동할 메시지 번호</h3>', context.POPUP_TYPE.INPUT, '', { okButton: '확인', cancelButton: '취소' });
    // The numbers there are, on one line with the box
    const line = document.createElement('div');
    line.className = 'stqa_jump_line';
    popup.mainInput.before(line);
    line.append(`0 ~ ${last}`, popup.mainInput);
    const answer = await popup.show();
    if (typeof answer !== 'string' || answer.trim() === '') {
        return;
    }
    const number = Number(String(answer).trim().replace(/^#/, ''));
    if (!Number.isInteger(number) || number < 0 || number > last) {
        await context.Popup.show.text('해당 번호의 메시지가 없습니다.', `#0 ~ #${last}`);
        return;
    }
    await jumpTo(number);
    // Held in place while messages above are still growing
    settleAtMessage(number);
    // The message flashes as with /chat-jump, to find it at a glance
    const message = document.querySelector(`#chat .mes[mesid="${number}"]`);
    message && utils.flashHighlight?.($(message), 2000);
}

// Fields in the order the user reads them
const NAME_ORDER = Object.freeze(['char', 'user']);

/** Name replacement and the {{char}} ⇄ {{user}} swap in one window. */
async function editNames() {
    const context = SillyTavern.getContext();
    const settings = getSettings();
    const content = document.createElement('div');
    content.className = 'stqa_names_form';
    content.innerHTML = `
        <h3>이름 바꾸기</h3>
        <label class="checkbox_label"><input type="checkbox" data-name="on"><span>별칭 사용</span></label>
        <div class="stqa_name_grid">
            ${NAME_ORDER.map(kind => `
                <label class="stqa_name_label" for="stqa_name_${kind}">{{${kind}}}</label>
                <input class="text_pole" type="text" id="stqa_name_${kind}" data-kind="${kind}">`).join('')}
        </div>
        <div class="stqa_hint">비워 두면 원래 이름을 씁니다.</div>
        <label class="stqa_swap_row">
            <input type="checkbox" data-name="swap">
            <span>{{char}} ⇄ {{user}} 서로 바꾸기</span>
            <b class="stqa_swap_state"></b>
        </label>
        <label class="checkbox_label"><input type="checkbox" data-name="status"><span>상태창에는 원래 이름 쓰기</span></label>`;
    const on = content.querySelector('[data-name="on"]');
    const swap = content.querySelector('[data-name="swap"]');
    const status = content.querySelector('[data-name="status"]');
    on.checked = settings.nameOverride;
    swap.checked = settings.nameSwap === true;
    status.checked = settings.statusRealName;
    // While swapping, the row says so plainly
    const showSwap = () => {
        content.querySelector('.stqa_swap_row').classList.toggle('stqa_on', swap.checked);
        content.querySelector('.stqa_swap_state').textContent = swap.checked ? '켜짐' : '꺼짐';
    };
    swap.addEventListener('change', showSwap);
    showSwap();
    for (const input of content.querySelectorAll('[data-kind]')) {
        input.value = getStoredName(input.dataset.kind);
        input.placeholder = (input.dataset.kind === 'char' ? context.name2 : context.name1) || '';
    }
    if (!await new context.Popup(content, context.POPUP_TYPE.CONFIRM, '', { okButton: '저장', cancelButton: '취소' }).show()) {
        return;
    }
    content.querySelectorAll('[data-kind]').forEach(input => setOverride(input.dataset.kind, input.value));
    setOverrideEnabled(on.checked);
    setNameSwap(swap.checked);
    setStatusRealName(status.checked);
    syncNamesButton();
}

/** While {{char}} and {{user}} are swapped, the names button carries a ⇄ mark. */
function syncNamesButton() {
    panel?.querySelector('[data-key="names"]')?.classList.toggle('stqa_swapping', getSettings().nameSwap === true);
}

const ACTIONS = {
    deleteLast: deleteLastMessage,
    names: editNames,
    top: scrollToTop,
    up: () => stepMessage(-1),
    jump: askAndJump,
    down: () => stepMessage(1),
    bottom: scrollToBottom,
    hideRange: openVisibility,
    sharedPrompts: () => openShared(document.querySelector('[data-key="sharedPrompts"]')),
};

// Shortcuts that delete or hide messages: ST's start messages are not a chat to do that to
const CHAT_ONLY = Object.freeze(['deleteLast', 'hideRange']);

function runAction(key) {
    if (CHAT_ONLY.includes(key) && atStartScreen()) {
        toastr.info('열린 채팅이 없습니다.', TITLE);
        return;
    }
    Promise.resolve()
        .then(() => (key.startsWith('menu:') ? runMenuItem(key) : ACTIONS[key]?.()))
        .catch(error => console.error(`[${MODULE}] Shortcut failed`, error));
}

// Input bar layouts: a row in the page flow right above the input
const IN_FLOW = Object.freeze(['input', 'fixed']);
const inInputBar = () => panel?.classList.contains('stqa_in_flow');

function place(x, y) {
    const box = panel.getBoundingClientRect();
    // (Wider or taller than the window: from its near edge, not off it)
    const left = Math.max(EDGE, Math.min(x, window.innerWidth - box.width - EDGE));
    const top = Math.max(EDGE, Math.min(y, window.innerHeight - box.height - EDGE));
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
    return { left, top };
}

const toggleOf = () => panel.querySelector('.stqa_floating_toggle');

/** Where ··· sits on screen (saved; default: right edge, above the input bar). */
function anchorSpot() {
    const saved = getSettings().floatingPosition;
    if (saved) {
        return { x: saved.x * window.innerWidth, y: saved.y * window.innerHeight };
    }
    const size = toggleOf().getBoundingClientRect();
    const inputTop = document.getElementById('send_form')?.getBoundingClientRect().top ?? window.innerHeight;
    return { x: window.innerWidth - size.width - EDGE * 4, y: inputTop - size.height - EDGE * 6 };
}

/**
 * Floating: ··· stays where it is and the buttons open out from it, toward the side with more
 * room (left / up near the right / bottom, so ··· ends up last), so a second tap on the same
 * spot folds it again. In the input bar the row sits in the page flow and needs no position.
 */
function restorePosition() {
    if (inInputBar()) {
        return;
    }
    const { x, y } = anchorSpot();
    const vertical = panel.classList.contains('stqa_layout_vertical');
    const back = open && (vertical ? y > window.innerHeight / 2 : x > window.innerWidth / 2);
    panel.classList.toggle('stqa_grow_back', back);
    // A row longer than the window scrolls; it starts at the ··· end, the buttons nearest to it in sight
    panel.scrollLeft = back && !vertical ? panel.scrollWidth : 0;
    panel.scrollTop = back && vertical ? panel.scrollHeight : 0;
    const box = panel.getBoundingClientRect();
    const toggle = toggleOf().getBoundingClientRect();
    place(x - (toggle.left - box.left), y - (toggle.top - box.top));
}

/** Remembers where ··· is now (after a move), as a share of the window. */
function saveAnchor() {
    const toggle = toggleOf().getBoundingClientRect();
    getSettings().floatingPosition = { x: toggle.left / window.innerWidth, y: toggle.top / window.innerHeight };
    SillyTavern.getContext().saveSettingsDebounced();
}

/** The buttons look like ST's own input bar buttons (color, dimming) in whatever theme is on. */
function matchTheme() {
    const reference = document.getElementById('options_button');
    if (!reference) {
        return;
    }
    const { color, opacity } = getComputedStyle(reference);
    matchPaper(color);
    panel.style.setProperty('--stqa_shortcut_color', color);
    panel.style.setProperty('--stqa_shortcut_opacity', opacity);
}

function setOpen(value) {
    open = value;
    matchTheme();
    panel.classList.toggle('stqa_open', open);
    inputToggle?.classList.toggle('stqa_open', open);
    if (inInputBar()) {
        panel.hidden = !open || shownButtons() === 0;
    }
    if (!panel.hidden) {
        restorePosition();
    }
}

/**
 * Pointer handling: a short tap runs the button under the finger (or opens / folds the panel);
 * holding for a moment picks the floating panel up, and it follows the finger until released.
 */
/** Scrolls the chat slowly one way (-1 up, 1 down) until `stop` is called. */
function creep(direction) {
    const chat = document.getElementById('chat');
    if (!chat) {
        return () => {};
    }
    let last = performance.now();
    // Kept as a fraction, so a slow speed doesn't round away to nothing on a fast screen
    let position = chat.scrollTop;
    // A plain timer (about 60 steps a second): it keeps going where screen frames are held back
    const timer = setInterval(() => {
        const now = performance.now();
        // The chat scrolled by something else meanwhile (older messages drawn in): go on from there
        Math.abs(chat.scrollTop - position) > 2 && (position = chat.scrollTop);
        position = Math.min(chat.scrollHeight - chat.clientHeight, Math.max(0, position + direction * CREEP_PX_PER_SECOND * (now - last) / 1000));
        last = now;
        chat.scrollTop = position;
    }, 16);
    return () => clearInterval(timer);
}

function enableMoving() {
    let press = null;

    const end = (event) => {
        if (!press) {
            return;
        }
        clearTimeout(press.timer);
        press.stopCreeping?.();
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', end);
        document.removeEventListener('pointercancel', end);
        const { dragging, moved, button, stopCreeping } = press;
        press = null;
        panel.classList.remove('stqa_floating_dragging');
        if (dragging) {
            // Let go: it stays where it was dropped (kept inside the window)
            const box = panel.getBoundingClientRect();
            place(box.left, box.top);
            saveAnchor();
            // Open, it may now have to open out the other way from ···
            open && restorePosition();
        } else if (!moved && !stopCreeping && button && event.type === 'pointerup') {
            button.dataset.key === 'toggle' ? setOpen(!open) : runAction(button.dataset.key);
        }
    };

    const onMove = (event) => {
        if (!press) {
            return;
        }
        const dx = event.clientX - press.x;
        const dy = event.clientY - press.y;
        if (press.dragging) {
            event.preventDefault();
            place(press.left + dx, press.top + dy);
        } else if (Math.hypot(dx, dy) > MOVE_TOLERANCE) {
            // Moved before the hold finished: not a tap, not a drag
            press.moved = true;
            clearTimeout(press.timer);
        }
    };

    panel.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) {
            return;
        }
        // A second finger (or a press whose end was lost): the earlier one is over first, so
        // nothing (a slow scroll above all) is left running
        press && end(new Event('pointercancel'));
        const box = panel.getBoundingClientRect();
        press = {
            x: event.clientX, y: event.clientY, left: box.left, top: box.top,
            button: event.target.closest('[data-key]'), dragging: false, moved: false,
        };
        // Only ··· picks the panel up: the buttons' row can be scrolled when it is long. Held,
        // 한 메시지 위로 / 아래로 scroll the chat slowly instead of moving one message
        press.timer = setTimeout(() => {
            if (!press || press.moved) {
                return;
            }
            const key = press.button?.dataset.key;
            if (key === 'toggle' && !inInputBar()) {
                press.dragging = true;
                panel.classList.add('stqa_floating_dragging');
                navigator.vibrate?.(15);
            } else if (key === 'up' || key === 'down') {
                press.stopCreeping = creep(key === 'up' ? -1 : 1);
                navigator.vibrate?.(10);
            }
        }, LONG_PRESS_MS);
        document.addEventListener('pointermove', onMove, { passive: false });
        document.addEventListener('pointerup', end);
        document.addEventListener('pointercancel', end);
    });
    // Holding must not open the phone's context menu or start a text selection
    panel.addEventListener('contextmenu', event => event.preventDefault());
    // The page put away mid-press (another app, a notice pulled down): the end may never come
    const lost = () => press && end(new Event('pointercancel'));
    window.addEventListener('blur', lost);
    document.addEventListener('visibilitychange', () => document.hidden && lost());
}

/** A shortcut button (a menu item's icon may be in any Font Awesome style, so its classes go as they are). */
function createButton(key, icon, label, letter = '') {
    const button = document.createElement('div');
    if (letter) {
        // No icon of its own (an extension's settings): the first letter of its name
        button.className = 'stqa_floating_button stqa_link_letter';
        button.textContent = letter;
    } else {
        button.className = `stqa_floating_button ${/\bfa-(solid|regular|brands|light|thin|duotone)\b|\bfa[srb]\b/.test(icon) ? icon : `fa-solid ${icon}`}`;
    }
    button.dataset.key = key;
    // How it looks, to make it again when that changes (another icon picked)
    button.dataset.look = `${icon}|${letter ?? ''}`;
    button.title = label;
    return button;
}

function build() {
    panel = document.createElement('div');
    panel.id = PANEL_ID;
    const toggle = document.createElement('div');
    toggle.className = 'stqa_floating_button stqa_floating_toggle fa-solid fa-ellipsis';
    toggle.dataset.key = 'toggle';
    toggle.title = '바로가기 펼치기/접기 (꾹 누른 채 끌면 위치 이동)';
    const names = document.createElement('button');
    names.type = 'button';
    names.className = 'stqa_floating_button stqa_show_names';
    names.textContent = '가';
    names.title = '바로가기 이름 보기';
    names.setAttribute('aria-pressed', 'false');
    names.onclick = () => {
        const visible = panel.classList.toggle('stqa_named');
        names.setAttribute('aria-pressed', String(visible));
        names.title = visible ? '바로가기 이름 숨기기' : '바로가기 이름 보기';
        restorePosition();
    };
    panel.append(toggle, names);
    document.body.append(panel);
    enableMoving();
    // Open stays open (scrolling the chat doesn't fold it) until ⋯ is tapped again
    window.addEventListener('resize', () => panel.isConnected && !panel.hidden && restorePosition());
}

/** The input bar button that opens the shortcuts (input bar layout only). */
function syncInputToggle(wanted) {
    if (!wanted) {
        inputToggle?.remove();
        inputToggle = null;
        return;
    }
    if (!inputToggle) {
        inputToggle = document.createElement('div');
        inputToggle.id = INPUT_TOGGLE_ID;
        inputToggle.className = 'fa-solid fa-ellipsis interactable';
        inputToggle.title = '바로가기';
        inputToggle.tabIndex = 0;
        inputToggle.addEventListener('click', () => setOpen(!open));
    }
    if (!inputToggle.isConnected) {
        document.getElementById('leftSendForm')?.append(inputToggle);
    }
    dressIcon(inputToggle, 'toggle');
}

const shownButtons = () => [...panel.querySelectorAll('[data-key]:not([data-key="toggle"])')].filter(button => !button.hidden).length;

/** Shows the buttons switched on (the panel shrinks to fit), in the chosen layout, or hides it all. */
export function applyFloatingSettings() {
    const settings = getSettings();
    if (!panel) {
        build();
    }
    matchTheme();
    const ordered = orderedFloatingButtons();
    // Menu items taken off the list go, and a button whose look changed is made anew (the hiding
    // window switched on or off: its button's icon and name)
    for (const button of panel.querySelectorAll(':scope > [data-key]:not([data-key="toggle"])')) {
        const now = ordered.find(({ key }) => key === button.dataset.key);
        const gone = button.dataset.key.startsWith('menu:') ? !now : false;
        (gone || (now && button.dataset.look !== `${now.icon}|${now.letter ?? ''}`)) && button.remove();
    }
    for (const { key, icon, label, letter } of ordered) {
        const button = [...panel.children].find(child => child.dataset.key === key) ?? createButton(key, icon, label, letter);
        // Buttons added in later versions start switched on
        button.hidden = settings.floatingButtons?.[key] === false || (key in FEATURE_BUTTONS && !FEATURE_BUTTONS[key]());
        button.dataset.caption = label;
        let caption = button.querySelector('.stqa_shortcut_caption');
        if (!caption) {
            caption = document.createElement('span');
            caption.className = 'stqa_shortcut_caption';
            button.append(caption);
        }
        if (caption.textContent !== label) caption.textContent = label;
        button.setAttribute('aria-label', label);
        panel.append(button);
        key.startsWith('menu:') || dressIcon(button, key);
    }
    dressIcon(toggleOf(), 'toggle');
    const layout = FLOATING_LAYOUTS.some(({ value }) => value === settings.floatingLayout) ? settings.floatingLayout : 'input';
    // Leaving "always shown" starts the new layout folded
    if (panel.classList.contains('stqa_layout_fixed') && layout !== 'fixed') {
        open = false;
    }
    for (const { value } of FLOATING_LAYOUTS) {
        panel.classList.toggle(`stqa_layout_${value}`, value === layout);
    }
    // In the input bar the row goes in the flow, under the Quick Reply bar and right above the
    // input (Quick Reply puts a redrawn bar first in the form, so it stays above); floating, on the page
    const inFlow = IN_FLOW.includes(layout);
    panel.classList.toggle('stqa_in_flow', inFlow);
    const form = document.getElementById('send_form');
    if (inFlow && form) {
        const qrBar = form.querySelector(':scope > #qr--bar');
        if (qrBar) {
            qrBar.nextElementSibling !== panel && qrBar.after(panel);
        } else if (panel.parentElement !== form) {
            form.prepend(panel);
        }
        panel.style.left = panel.style.top = '';
    } else if (panel.parentElement !== document.body) {
        document.body.append(panel);
    }
    const enabled = isOn('floatingPanel') && shownButtons() > 0;
    // Always shown: open for good, with no ⋯ to fold it
    if (layout === 'fixed') {
        open = true;
    }
    syncNamesButton();
    syncInputToggle(enabled && layout === 'input');
    panel.hidden = !enabled || (inFlow && !open);
    setOpen(enabled && open);
}

export function initFloatingPanel() {
    applyFloatingSettings();
    // Other features' own buttons for a shortcut (range delete / hide shows 한 메시지 위·아래)
    document.addEventListener('stqa-shortcut', event => typeof event.detail === 'string' && runAction(event.detail));
    // The theme may still be loading when this extension starts
    const { eventSource, eventTypes } = SillyTavern.getContext();
    eventSource.on(eventTypes.APP_READY, matchTheme);
}
