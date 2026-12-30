// Hide and reorder items in the menus, the top bar, the chat input bar, the extensions panel
// and the per-message buttons. Items are never moved in the DOM (other extensions may rely on
// their position): everything is done by one generated stylesheet (CSS `order` on flex
// containers, `display: none` for hidden items). Rules match items by id (or, for items
// without one, by a key attribute set once), so they keep applying when the page or another
// extension redraws an item, rewrites its classes or translates its text.
//  - Single containers (menus, bars, panel): rebuilt when items are added or removed.
//  - Message buttons exist once per message, keyed by each button's class, so the same rules
//    cover every current and future message at no cost.
import { MODULE, getSettings, isOn } from './settings.js';

const KEY_ATTR = 'data-stqa-key';
const STYLE_ID = 'stqa_layout_style';
const RECENT_MESSAGES = 4;
// The message menu is one list: the feature-button box (번역·복사 등) inside the edit/delete
// row is unpacked into it. Themes that show the box inline get it flattened into one row.
const MESSAGE_ROW = '.mes_buttons';
const NESTED_BOX = 'extraMesButtons';
const LEGACY_NESTED_SELECTOR = '.extraMesButtons';
// Classes shared by many buttons, so they can't identify one
const GENERIC_CLASS = /^(mes_button|fa-|fa$|interactable|displayNone|menu_button|list-group-item)/;
// Buttons that take turns in one spot count as one item: Stop replaces Send while a reply is
// generated (script controls appear right before it), Unhide replaces Hide
const SAME_SPOT = Object.freeze({
    mes_stop: 'send_but',
    stscript_continue: 'send_but',
    stscript_pause: 'send_but',
    stscript_stop: 'send_but',
    mes_unhide: 'mes_hide',
});

const sameSpotKey = key => SAME_SPOT[key] ?? key;
const unique = list => [...new Set(list)];
/** A spot's key and the keys of the buttons that share it. */
const spotMembers = key => [key, ...Object.keys(SAME_SPOT).filter(other => SAME_SPOT[other] === key)];

/** Containers that can be arranged, grouped the way they appear in the settings window. */
export const LAYOUT_AREAS = Object.freeze([
    {
        title: '확장 메뉴',
        containers: [{ selector: '#extensionsMenu', label: '' }],

        // Hiding this would lock the user out of these settings
        locked: [`${MODULE}_menu`],
    },
    {
        title: '옵션 메뉴',
        containers: [{ selector: '#options .options-content', label: '' }],
        locked: [],
    },
    {
        title: '상단 바',
        fillRow: true,
        containers: [{ selector: '#top-settings-holder', label: '' }],
        locked: [],
    },
    {
        title: '입력창',
        // Items can go from one side to the other (see applyCrossArea)
        crossMove: true,
        containers: [
            { selector: '#leftSendForm', label: '왼쪽' },
            { selector: '#rightSendForm', label: '오른쪽' },
        ],
        // Menus and sending must stay reachable (stop / script controls only appear while
        // running, so they never show up in the list)
        locked: ['options_button', 'extensionsMenuButton', 'send_but'],
    },
    {
        title: '메시지 메뉴',
        containers: [{ selector: MESSAGE_ROW, label: '', perMessage: true }],
        // The "…" toggle (in themes that have it) and the edit button keep every action reachable
        locked: ['extraMesButtonsHint', 'mes_edit'],
    },
    {
        title: '확장 설정',
        // Panels can go to the other column (moved there for real, see moveBetweenColumns)
        domMove: true,
        containers: [
            { selector: '#extensions_settings', label: '왼쪽 열' },
            { selector: '#extensions_settings2', label: '오른쪽 열' },
        ],
        locked: [],
    },
]);

const CONTAINERS = LAYOUT_AREAS.flatMap(area => area.containers);
const lockedKeys = new Set(LAYOUT_AREAS.flatMap(area => area.locked));

// Built-in buttons that have only icons, so give them readable names
const KNOWN_LABELS = Object.freeze({
    options_button: '옵션 메뉴 (≡)',
    extensionsMenuButton: '마법봉 메뉴 버튼',
    send_but: '보내기 / 요청 중단',
    mes_hide: '메시지 숨기기 / 다시 보이기',
    mes_impersonate: '대신 써주기 (Impersonate)',
    mes_continue: '이어쓰기 (Continue)',
    extraMesButtonsHint: '… (메뉴 펼치기)',
    mes_edit: '수정',
    mes_bookmark: '체크포인트 표시 (깃발)',
    stqa_mes_delete: '삭제 (편의성 모음)',
    // Top bar drawers have only icons
    'ai-config-button': '프롬프트 · AI 응답 설정',
    'sys-settings-button': 'API 연결',
    'advanced-formatting-button': '고급 서식 (프롬프트 템플릿)',
    'WI-SP-button': '월드인포 / 로어북',
    'user-settings-button': '사용자 설정 (테마 등)',
    'backgrounds-button': '배경',
    'extensions-settings-button': '확장 프로그램',
    'persona-management-button': '페르소나',
    rightNavHolder: '캐릭터 목록',
});

function findContainer(selector) {
    return CONTAINERS.find(container => container.selector === selector);
}

function findArea(selector) {
    return LAYOUT_AREAS.find(area => area.containers.some(container => container.selector === selector));
}

// Switched off, the page's changes are not followed (measuring them costs, for rules not in use):
// noted here, so everything is arranged anew once it is switched on again
let missedWhileOff = false;
const switchedOff = () => !isOn('layoutManager') && (missedWhileOff = true);

/** Re-applies (or, switched off, removes) every arrangement. */
export function applyLayoutSettings() {
    if (isOn('layoutManager')) {
        if (missedWhileOff) {
            missedWhileOff = false;
            reapplyAll();
        } else {
            applyMessageStyles();
        }
        // (Not read while it was off)
        fileCheckedAt || loadLayoutFile();
    }
    writeStyles();
    // Panels moved to the other column of the extension settings go back (or are moved again)
    if (isOn('layoutManager')) {
        LAYOUT_AREAS.filter(area => area.domMove).forEach(area => moveBetweenColumns(area));
    } else {
        putBackMoved();
    }
}

/** Every panel moved to the other column back to its own. */
function putBackMoved() {
    for (const [key, selector] of movedFrom) {
        const home = document.querySelector(selector);
        const element = LAYOUT_AREAS.filter(area => area.domMove)
            .flatMap(area => area.containers.flatMap(({ selector: own }) => [...document.querySelector(own)?.children ?? []]))
            .find(child => keyOf(child, false) === key);
        element && home && element.parentElement !== home && home.append(element);
    }
    movedFrom.clear();
}

/** For per-message buttons: the first class that names this button specifically. */
function buttonClassOf(element) {
    return [...element.classList].find(cls => !GENERIC_CLASS.test(cls)) ?? null;
}

/**
 * An item's key: its class (message buttons) or id. Items without an id get a key from their
 * text the first time they're seen, kept on the element, so later text changes (translation,
 * counters) don't make them a different item. Things that aren't items (separators) get a key
 * by their place, so they keep it.
 */
function keyOf(element, perMessage) {
    if (perMessage) {
        const key = buttonClassOf(element);
        if (!key) {
            return null;
        }
        // Several buttons of one extension under one class: the second is "class~2" and so on,
        // so hiding one leaves the others
        let place = 1;
        for (let before = element.previousElementSibling; before; before = before.previousElementSibling) {
            place += before.classList.contains(key) ? 1 : 0;
        }
        return place > 1 ? `${key}~${place}` : sameSpotKey(key);
    }
    if (element.id) {
        return sameSpotKey(element.id);
    }
    if (!element.hasAttribute(KEY_ATTR)) {
        const siblings = [...element.parentElement?.children ?? []];
        const key = isMeaningful(element)
            ? `text:${labelOf(element)}`
            : `slot:${element.tagName.toLowerCase()}:${siblings.filter(other => other.tagName === element.tagName).indexOf(element)}`;
        element.setAttribute(KEY_ATTR, key);
    }
    return element.getAttribute(KEY_ATTR);
}

/**
 * The element of a container's item with a key (the one shown, when there are copies), or null.
 * For a wrapper an extension puts around its menu entry, the entry inside it, which is what
 * takes the tap.
 */
export function findMenuItem(selector, key) {
    // A side of the input bar also has the loose items beside it, right in the bar
    const container = document.querySelector(selector);
    const area = findArea(selector);
    const pool = [...itemsOf(container), ...(area?.crossMove && container?.parentElement ? [...container.parentElement.children] : [])];
    const children = pool.filter(element => element !== container && keyOf(element, false) === key);
    const element = children.find(child => withoutOwnRules(() => isDisplayed(child))) ?? children[0];
    if (!element) {
        return null;
    }
    return element.matches('.list-group-item') ? element : element.querySelector('.list-group-item') ?? element;
}

/** The key and readable name of a menu item, for other features that list menu items (folders). */
export function describeItem(element) {
    const key = keyOf(element, false);
    return { key, label: labelOf(element, key), icon: iconOf(element) };
}

/* ---------- entries put inside another's box ----------
 * ST's own wand menu entries sit in boxes, and character scripts often put theirs into the first
 * box they find (데이터 뱅크's). Such a guest is an item of its own: listed, placed and hidden
 * apart from the box it is in. The ids here are the boxes' own entries. */
const OWN_ENTRIES = Object.freeze({
    data_bank_wand_container: /^manageAttachments$/,
    attach_file_wand_container: /^attachFile$/,
    caption_wand_container: /^send_picture$/,
    gallery_wand_container: /gallery/i,
    token_counter_wand_container: /^token_counter/,
    translate_wand_container: /translat/i,
    sd_wand_container: /^sd_/,
    tts_wand_container: /^tts/i,
});

function guestsOf(box) {
    const own = Object.hasOwn(OWN_ENTRIES, box.id) && OWN_ENTRIES[box.id];
    return own ? [...box.children].filter(entry => entry.matches('.list-group-item') && !own.test(entry.id)) : [];
}

/** A container's items in page order: its children, each guest right after the box it is in. */
function itemsOf(container) {
    return [...container?.children ?? []].flatMap((child) => {
        const guests = guestsOf(child);
        // (A box with nothing of its own is no item)
        return guests.length === 0 ? [child] : guests.length === child.children.length ? guests : [child, ...guests];
    });
}

/** CSS selectors, inside a container, for the guest with a key (as strong as the box's own rules). */
function guestSelectors(container, key) {
    return [...container.children].filter(box => guestsOf(box).some(guest => keyOf(guest, false) === key))
        .map(box => `#${CSS.escape(box.id)}#${CSS.escape(box.id)} > ${itemSelector(key)}`);
}

/** CSS selector for the item with a key, as a direct child of a container. */
function itemSelector(key) {
    return /^(text|slot):/.test(key) ? `[${KEY_ATTR}="${CSS.escape(key)}"]` : `#${CSS.escape(key)}`;
}

/** CSS selector for the message button with a key: only that one of the buttons sharing its class. */
function buttonSelector(key) {
    const [, name, place] = key.match(/^(.+?)(?:~(\d+))?$/);
    const nth = count => Array(count).fill(`.${CSS.escape(name)}`).join(' ~ ');
    const at = Number(place) || 1;
    return `${at > 1 ? `:is(${nth(at)})` : nth(1)}:not(${nth(at + 1)})`;
}

/** A readable name for an item: a known name, its heading/title/text, or the id. */
function labelOf(element, key = element.id) {
    if (KNOWN_LABELS[key]) {
        return KNOWN_LABELS[key];
    }
    const heading = element.querySelector('.inline-drawer-header b, .inline-drawer-header');
    const text = (heading?.textContent || element.getAttribute('title') || element.textContent || '').trim().split('\n')[0].trim();
    return (text || key || '(이름 없음)').slice(0, 40);
}

/** Font Awesome classes of the item's own icon (the button itself, or its menu icon). */
function iconOf(element) {
    // (Font Awesome's classes, and this extension's own drawn icons)
    const iconClasses = node => [...node.classList].filter(cls => cls.startsWith('fa') || cls.startsWith('stqa_icon_')).join(' ');
    if ([...element.classList].some(cls => cls.startsWith('fa-'))) {
        return iconClasses(element);
    }
    const icon = element.querySelector('.extensionsMenuExtensionButton, [class*="fa-"]:not(.inline-drawer-icon)');
    return icon ? iconClasses(icon) : '';
}

/** Empty placeholder containers (built-in extensions that aren't loaded) are skipped. */
function isMeaningful(element) {
    return element.children.length > 0 || element.textContent.trim() !== '' || element.matches('[class*="fa-"]');
}

/** A container's saved arrangement, with buttons sharing a spot folded into one key. */
function getLayout(selector) {
    const saved = getSettings().layout[selector];
    return {
        order: unique((saved?.order ?? []).map(sameSpotKey)),
        hidden: unique((saved?.hidden ?? []).map(sameSpotKey)),
    };
}

/* ---------- the message menu's "…", as chosen here ----------
 * '' as the theme has it | 'fold' behind "…", but for the buttons in `out` | 'open' all of them shown.
 * Chosen, it goes before the theme: the box is flattened into the row, "…" opens the row by a class
 * of this extension's (not ST's or the theme's), and buttons only the theme hides are shown. */
const UNFOLDED_CLASS = 'stqa_mes_unfolded';
export const HINT_KEY = 'extraMesButtonsHint';

/** Which way it is, and (folded) the buttons left out in the row: to start with, those ST has there. */
export function messageFolding() {
    const saved = getSettings().layout[MESSAGE_ROW];
    return {
        fold: ['fold', 'open'].includes(saved?.fold) ? saved.fold : '',
        out: Array.isArray(saved?.out) ? unique(saved.out.map(sameSpotKey)) : naturalOut(),
    };
}

function naturalOut() {
    const row = recentRows(1)[0] ?? document.querySelector(`#message_template ${MESSAGE_ROW}`);
    return unique([...row?.children ?? []].map(element => keyOf(element, true)).filter(key => key && key !== NESTED_BOX && key !== HINT_KEY));
}

// When ST itself shows its buttons (what hides one then is the theme): [the page, the message]
const SHOWN_WHEN = Object.freeze({
    mes_translate: ['body.translate', ''],
    sd_message_gen: ['body.sd', ''],
    mes_narrate: ['body.tts', ':not([is_system="true"])'],
    mes_hide: ['', ':not([is_system="true"])'],
    mes_unhide: ['', '[is_system="true"]'],
    mes_create_bookmark: ['', '[bookmark_link=""]'],
    mes_create_branch: ['', ''],
    mes_embed: ['', ''],
    mes_copy: ['', ''],
    mes_edit: ['', ''],
});

/** Rules showing the buttons only the theme (or a reading mode with a "…" of its own) hides. */
function shownRules(hidden) {
    const rules = new Set();
    const show = (page, message, name) => rules.add([``, `.${NESTED_BOX} > `]
        .map(box => `${page} #chat#chat .mes:not(.translation-editing)${message} ${MESSAGE_ROW} > ${box}${name}`).join(', ') + ' { display: block !important; }');
    const buttons = recentRows(RECENT_MESSAGES).flatMap(row => rowButtons(row)).filter((element) => {
        const key = keyOf(element, true);
        return key && key !== HINT_KEY && !hidden.includes(key);
    });
    withoutOwnRules(() => {
        const unseen = buttons.filter(element => !isDisplayed(element));
        const others = [];
        for (const element of unseen) {
            const name = buttonClassOf(element);
            const when = SHOWN_WHEN[name];
            if (!when) {
                others.push(element);
            } else if ((!when[0] || document.body.matches(when[0])) && element.closest(`.mes${when[1]}`)) {
                show(...when, `.${name}`);
            }
        }
        // Another extension's button: hidden by the menu being folded, or for a reason of its own?
        const root = document.documentElement;
        const boxes = unique(others.map(element => element.closest(`.${NESTED_BOX}`))).filter(box => box && !box.classList.contains('visible'));
        const reading = root.classList.contains('qn-actions-fold');
        if (others.length && (reading || boxes.length)) {
            reading && root.classList.remove('qn-actions-fold');
            boxes.forEach(box => box.classList.add('visible'));
            others.filter(isDisplayed).forEach(element => show('', '', `${buttonSelector(keyOf(element, true))}:not([style*="display: none"])`));
            boxes.forEach(box => box.classList.remove('visible'));
            reading && root.classList.add('qn-actions-fold');
        }
    });
    return [...rules];
}

function foldingRules(fold, out, hidden) {
    const row = `#chat#chat .mes ${MESSAGE_ROW}`;
    const rules = [
        `${row} > .${NESTED_BOX} { display: contents !important; }`,
        `${row} > .${HINT_KEY} { display: ${fold === 'fold' ? 'block' : 'none'} !important; visibility: visible !important; }`,
        ...shownRules(hidden),
    ];
    // (Many buttons in the row: on to a second line, not out of the message)
    rules.push(`${row}${fold === 'fold' ? `.${UNFOLDED_CLASS}` : ''} { flex-wrap: wrap !important; height: auto !important; max-height: none !important; overflow: visible !important; }`);
    if (fold === 'fold') {
        const stay = [NESTED_BOX, HINT_KEY, ...out.flatMap(spotMembers)].map(buttonSelector).join(', ');
        const folded = `#chat#chat#chat .mes ${MESSAGE_ROW}:not(.${UNFOLDED_CLASS})`;
        rules.push(`${folded} > :not(${stay}), ${folded} > .${NESTED_BOX} > :not(${stay}) { display: none !important; }`);
        // (Open: "…" has done its part; a tap beside the buttons closes the row)
        rules.push(`${row}.${UNFOLDED_CLASS} > .${HINT_KEY} { display: none !important; }`);
    }
    return rules;
}

/** "…" tapped: its row opens; a tap anywhere but on a button of it closes it. (Before ST and the theme hear of it.) */
function watchFoldTaps() {
    window.addEventListener('click', (event) => {
        if (!isOn('layoutManager') || messageFolding().fold !== 'fold') {
            return;
        }
        const hint = event.target.closest?.(`#chat .${HINT_KEY}`);
        const row = event.target.closest?.(`#chat ${MESSAGE_ROW}`);
        const blank = event.target.matches?.(`${MESSAGE_ROW}, .${NESTED_BOX}`);
        document.querySelectorAll(`#chat .${UNFOLDED_CLASS}`).forEach(open => (open !== row || blank) && open.classList.remove(UNFOLDED_CLASS));
        if (hint && row) {
            event.stopPropagation();
            event.preventDefault();
            row.classList.add(UNFOLDED_CLASS);
        }
    }, true);
}

/**
 * Full arrangement of a container: the saved items fill the slots that saved items naturally
 * occupy, so items that weren't in the list (invisible ones, the "…" box, items added later)
 * keep their natural place instead of moving to the end.
 */
function arrange(order, naturalKeys) {
    const placed = new Set(order);
    const queue = order.filter(key => naturalKeys.includes(key));
    const result = naturalKeys.map(key => (placed.has(key) ? queue.shift() : key));
    return [...result, ...order.filter(key => !result.includes(key))];
}

// Generated rules per single container, and for the message buttons; joined into one stylesheet
const containerRules = new Map();
let messageRules = '';

function writeStyles() {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
        style = document.createElement('style');
        style.id = STYLE_ID;
        document.head.append(style);
    }
    // Switched off: the page's own layout
    const text = isOn('layoutManager') ? [messageRules, ...containerRules.values()].filter(Boolean).join('\n') : '';
    if (style.textContent !== text) {
        withoutTransitions(() => {
            style.textContent = text;
        });
    }
}

/**
 * Keys of a container's children in page order (separators included, so they keep their
 * place). When several children share a key (a hidden copy of a menu item), the one shown
 * decides the place.
 */
function childKeys(container) {
    const children = itemsOf(container);
    const keys = children.map(element => keyOf(element, false));
    const shown = withoutOwnRules(() => children.map(isDisplayed));
    const place = new Map();
    keys.forEach((key, index) => {
        if (!place.has(key) || (shown[index] && !shown[place.get(key)])) {
            place.set(key, index);
        }
    });
    return [...place.keys()].sort((a, b) => place.get(a) - place.get(b));
}

/**
 * A side of the input bar as it looks when nothing is arranged: ST gives some of its buttons a CSS
 * order (☰ and the wand come after a button without one), so this is not the order they are in.
 */
function shownKeys(container) {
    const keys = childKeys(container);
    const children = [...container?.children ?? []];
    const place = withoutOwnRules(() => new Map(children.map(child => [keyOf(child, false), Number(getComputedStyle(child).order) || 0])));
    return keys.map((key, index) => ({ key, index })).sort((a, b) => place.get(a.key) - place.get(b.key) || a.index - b.index).map(entry => entry.key);
}

/**
 * Rules for one container. Block containers (the panel columns, the ≡ menu) become a column
 * flexbox only while reordered. `> *` on each item also reaches the real items inside the
 * `display: contents` wrappers extensions use (their own children keep their order among
 * themselves, since they all get the same value). Buttons sharing a spot get the same value
 * and so stay together in page order (script controls come right before Send / Stop).
 */
// Panels moved to the other column, by key: the column each came from
const movedFrom = new Map();

/**
 * Extension settings columns stack on their own (no shared row to lay items out in), so a panel
 * put in the other column is moved there for real. Extensions find their settings by their own
 * ids, which a move doesn't change. The column a panel came from is remembered, so one taken off
 * the other column's list (or "처음 상태로") goes back where its extension put it.
 */
function moveBetweenColumns(area) {
    const columns = area.containers.map(({ selector }) => document.querySelector(selector));
    if (!isOn('layoutManager') || columns.some(column => !column)) {
        return;
    }
    const layouts = area.containers.map(({ selector }) => getLayout(selector));
    const findChild = key => columns.flatMap(column => [...column.children]).find(child => keyOf(child, false) === key);
    // (Two panels of one name, one in each column: each column keeps its own, none is passed back and forth)
    const claimed = new Set();
    columns.forEach((column, index) => {
        for (const key of layouts[index].order) {
            if (claimed.has(key) || [...column.children].some(child => keyOf(child, false) === key)) {
                claimed.add(key);
                continue;
            }
            claimed.add(key);
            const element = findChild(key);
            if (element && element.parentElement !== column) {
                movedFrom.has(key) || movedFrom.set(key, area.containers[columns.indexOf(element.parentElement)].selector);
                column.append(element);
            }
        }
    });
    // Moved before, listed on neither side now: back to its own column
    for (const [key, selector] of movedFrom) {
        if (layouts.some(layout => layout.order.includes(key))) {
            continue;
        }
        const element = findChild(key);
        const home = document.querySelector(selector);
        if (element && home && element.parentElement !== home) {
            home.append(element);
        }
        movedFrom.delete(key);
    }
}

function applyContainer(selector) {
    const area = findArea(selector);
    if (area?.domMove) {
        moveBetweenColumns(area);
        area.containers.forEach(({ selector: own }) => applyOneContainer(own));
        return;
    }
    if (!area?.crossMove) {
        applyOneContainer(selector);
        return;
    }
    if (!applyCrossArea(area)) {
        area.containers.forEach(({ selector: own }) => applyOneContainer(own));
    }
}

// The input box the two sides of the input bar sit around
const BAR_INPUT_ID = 'send_textarea';

/**
 * Items some extensions put right in the input bar, beside the input box, instead of in one
 * of its sides: each counts as an item of the side it shows on (before the input: the left
 * one, after it: the right one), at its place there.
 * @returns {{ element: HTMLElement, key: string, side: number, after: boolean }[]}
 */
function looseItems(parent, containers) {
    const sequence = withoutOwnRules(() => [...parent.children]
        .map((child, index) => ({ child, index, order: Number(getComputedStyle(child).order) || 0 }))
        .sort((a, b) => a.order - b.order || a.index - b.index)
        .map(entry => entry.child));
    const input = sequence.findIndex(child => child.id === BAR_INPUT_ID);
    if (input === -1) {
        return [];
    }
    const at = containers.map(container => sequence.indexOf(container));
    return sequence
        .map((child, index) => ({ child, index }))
        .filter(({ child, index }) => index !== input && !containers.includes(child) && isMeaningful(child) && !child.matches('script, style, template'))
        .map(({ child, index }) => {
            const side = index < input ? 0 : 1;
            return { element: child, key: keyOf(child, false), side, after: index > at[side] };
        });
}

/**
 * Where each item of an area whose items can change sides goes: the side whose saved order
 * lists it, else the side it is on in the page. Null when every item stays where the page has
 * it (then each side is arranged on its own, as any container), unless `always`.
 */
function crossState(area, { always = false } = {}) {
    if (!area?.crossMove) {
        return null;
    }
    const selectors = area.containers.map(container => container.selector);
    const containers = selectors.map(selector => document.querySelector(selector));
    const parent = containers[0]?.parentElement;
    if (!parent?.id || containers.some(container => container?.parentElement !== parent)) {
        return null;
    }
    // (Measured as the page has it, in one go: each part would switch the rules off and on by itself)
    return withoutOwnRules(() => {
    const layouts = selectors.map(getLayout);
    const loose = looseItems(parent, containers);
    // Each side's items as the page has them, the loose ones at their places beside it
    const natural = containers.map((container, side) => [
        ...loose.filter(item => item.side === side && !item.after).map(item => item.key),
        ...childKeys(container),
        ...loose.filter(item => item.side === side && item.after).map(item => item.key),
    ]);
    // The same, in the order they show in while a side is not arranged
    const shown = containers.map((container, side) => {
        const own = shownKeys(container);
        return natural[side].map(key => (own.includes(key) ? null : key)).reduce((list, key) => [...list, key ?? own.shift()], []);
    });
    const homeOf = (key) => {
        const saved = layouts.findIndex(layout => layout.order.includes(key));
        return saved === -1 ? natural.findIndex(keys => keys.includes(key)) : saved;
    };
    const ownKeys = containers.map(childKeys);
    // An item on the other side now, or a loose one the user arranged (its place or hiding)
    const moved = ownKeys.some((keys, index) => keys.some(key => homeOf(key) !== index))
        || loose.some(item => layouts.some(layout => layout.order.includes(item.key) || layout.hidden.includes(item.key)));
    return moved || always ? { selectors, containers, parent, layouts, natural, shown, homeOf, loose } : null;
    });
}

/** A side's items in their arranged order: its saved order first, then the rest as on the page. */
function crossOrder(state, index) {
    const { layouts, natural, homeOf } = state;
    const own = natural.flat().filter((key, at, all) => all.indexOf(key) === at && homeOf(key) === index);
    const order = layouts[index].order.filter(key => own.includes(key));
    return [...order, ...own.filter(key => !order.includes(key))];
}

/**
 * Items that changed sides. Nothing is moved in the page: both sides become `display: contents`,
 * so their buttons are laid out right in the bar around the input, and CSS `order` puts each
 * one in its side's block (the input keeps its place between them). The bar's spacing between
 * the sides and the input, and the sides' button alignment, are kept as the theme had them.
 */
function applyCrossArea(area) {
    const state = crossState(area);
    if (!state) {
        return false;
    }
    const { selectors, containers, parent } = state;
    yieldOwnOrder(parent, ...containers);
    const parentSelector = `#${CSS.escape(parent.id)}`;
    // Items are in a side or (loose ones) right in the bar
    const scope = `:is(${selectors.join(', ')}, ${parentSelector})`;
    const looseElements = state.loose.map(item => item.element);
    const measured = withoutOwnRules(() => {
        const style = getComputedStyle(parent);
        const children = [...parent.children].map((child, index) => ({ child, index, order: Number(getComputedStyle(child).order) || 0 }));
        return {
            gap: parseFloat(style.columnGap) || 0,
            sideGap: parseFloat(getComputedStyle(containers[0]).columnGap) || 0,
            align: getComputedStyle(containers[0]).alignItems,
            sequence: children.sort((a, b) => a.order - b.order || a.index - b.index),
            margins: new Map(children.map(({ child }) => [child, [parseFloat(getComputedStyle(child).marginLeft) || 0, parseFloat(getComputedStyle(child).marginRight) || 0]])),
            // A side's padding and margin together (the room it leaves at its edges)
            paddings: new Map([parent, ...containers].map((element) => {
                const style = getComputedStyle(element);
                const edge = side => (parseFloat(style[`padding${side}`]) || 0) + (element === parent ? 0 : parseFloat(style[`margin${side}`]) || 0);
                return [element, [edge('Left'), edge('Right')]];
            })),
            wrappers: new Set(containers.flatMap(container => [...container.children]).filter(child => getComputedStyle(child).display === 'contents')),
        };
    });
    // The buttons keep the sides' spacing (the bar takes the sides' gap); the sides' padding and
    // margin are kept at the bar's ends, and the input's distance to the sides as it was
    const padding = (element, end) => (containers.includes(element) ? measured.paddings.get(element)[end] : 0);
    const sequence = measured.sequence.map(entry => entry.child);
    const [barLeft, barRight] = measured.paddings.get(parent);
    // Margins of the bar's own children (the input): a first guess from the spacing rules, then
    // corrected by measuring (themes space the buttons in their own ways)
    const extra = new Map(measured.sequence.map(({ child }, at) => [child, [
        at > 0 ? measured.gap + padding(sequence[at - 1], 1) - measured.sideGap : 0,
        at < sequence.length - 1 ? measured.gap + padding(sequence[at + 1], 0) - measured.sideGap : 0,
    ]]));
    const write = () => {
        const rules = [
            `${selectors.join(', ')} { display: contents !important; }`,
            // The sides are at the bar's ends now (loose items have joined them)
            `${parentSelector} { column-gap: ${measured.sideGap}px !important; padding-left: ${barLeft + padding(containers[0], 0)}px !important; padding-right: ${barRight + padding(containers.at(-1), 1)}px !important; }`,
        ];
        if (measured.align && measured.align !== 'normal') {
            rules.push(`${scope} > * { align-self: ${measured.align}; }`);
        }
        let next = 0;
        measured.sequence.forEach(({ child, index }) => {
            const side = containers.indexOf(child);
            // Loose items take their order in their side's block
            if (looseElements.includes(child)) {
                return;
            }
            if (side === -1) {
                const [left, right] = measured.margins.get(child);
                const [before, after] = extra.get(child);
                rules.push(`${parentSelector} > :nth-child(${index + 1}) { order: ${next} !important; margin-left: ${left + before}px !important; margin-right: ${right + after}px !important; }`);
                next += 1;
                return;
            }
            const keys = crossOrder(state, side);
            // Items not in the list (shown only now and then) stay at the end of their own side
            rules.push(`${selectors[side]} > * { order: ${next + keys.length} !important; }`);
            keys.forEach((key, at) => {
                const members = spotMembers(key).map(member => `${scope} > ${itemSelector(member)}`);
                const inner = members.filter(item => [...measured.wrappers].some(wrapper => wrapper.matches(item))).map(item => `${item} > *`);
                rules.push(`${[...members, ...inner].join(', ')} { order: ${next + at} !important; }`);
            });
            next += keys.length + 1;
        });
        for (const layout of state.layouts) {
            for (const key of layout.hidden) {
                if (!lockedKeys.has(key)) {
                    rules.push(`${spotMembers(key).map(member => `${scope} > ${itemSelector(member)}`).join(', ')} { display: none !important; }`);
                }
            }
        }
        selectors.forEach((selector, index) => containerRules.set(selector, index === 0 ? rules.join('\n') : ''));
        writeStyles();
    };
    withoutTransitions(() => {
        const before = withoutOwnRules(() => sequence.map(child => distancesToButtons(child, containers, looseElements)));
        write();
        const after = sequence.map(child => distancesToButtons(child, containers, looseElements));
        let corrected = false;
        sequence.forEach((child, at) => {
            if (containers.includes(child) || looseElements.includes(child)) {
                return;
            }
            const margins = extra.get(child);
            [0, 1].forEach((end) => {
                // Small corrections only: a big difference means the bar is laid out differently
                // (buttons wrapped into rows before), not spaced differently
                const difference = before[at][end] !== null && after[at][end] !== null ? before[at][end] - after[at][end] : 0;
                if (Math.abs(difference) > 0.5 && Math.abs(difference) < 20) {
                    margins[end] += difference;
                    corrected = true;
                }
            });
        });
        if (corrected) {
            write();
        }
    });
    return true;
}

/**
 * Runs `measure` with every transition off (themes animate everything, sizes and margins too,
 * some with !important on classes: the doubled id outweighs them).
 */
function withoutTransitions(measure) {
    const style = document.createElement('style');
    // Only where it measures (the input bar): the whole page restyled would be slow on a long chat
    style.textContent = '#send_form#send_form, #send_form#send_form * { transition: none !important; }';
    document.head.append(style);
    try {
        return measure();
    } finally {
        // (What was changed takes hold while they are off: else it would be animated after all, and
        // read half way by the next measuring)
        document.querySelectorAll('#leftSendForm, #rightSendForm, #leftSendForm > *, #rightSendForm > *, #nonQRFormItems > *').forEach(element => getComputedStyle(element).order);
        style.remove();
    }
}

/**
 * How far an element of the bar (the input) is from the nearest button shown on its left and
 * on its right (null where there is none). Buttons are the sides' items (and loose ones in the
 * bar), and the items inside wrappers without a box of their own.
 */
function distancesToButtons(element, containers, loose = []) {
    const box = element.getBoundingClientRect();
    const buttons = [...containers.flatMap(container => [...container.children]), ...loose]
        .flatMap(child => (getComputedStyle(child).display === 'contents' ? [...child.children] : [child]))
        .map(button => button.getBoundingClientRect())
        .filter(rect => rect.width > 0 && rect.bottom > box.top && rect.top < box.bottom);
    const left = buttons.filter(rect => rect.right <= box.left + 1).map(rect => rect.right);
    const right = buttons.filter(rect => rect.left >= box.right - 1).map(rect => rect.left);
    return [left.length ? box.left - Math.max(...left) : null, right.length ? Math.min(...right) - box.right : null];
}

/**
 * An order a script wrote on an item itself as one nothing may outweigh: kept as its order, without
 * that claim, so the arrangement made here stands over it too.
 */
function yieldOwnOrder(...parents) {
    for (const child of parents.flatMap(parent => [...(parent?.children ?? [])])) {
        if (child.style?.getPropertyPriority('order') === 'important') {
            child.style.setProperty('order', child.style.getPropertyValue('order'));
        }
    }
}

function applyOneContainer(selector) {
    const container = document.querySelector(selector);
    if (!container) {
        return;
    }
    yieldOwnOrder(container);
    const { order, hidden } = getLayout(selector);
    const rules = [];
    // (The own rules off once for all of it: each time costs a restyle of the page)
    withoutOwnRules(() => {
        const keys = childKeys(container);
        if (order.length > 0) {
            const isBlock = getComputedStyle(container).display === 'block';
            if (isBlock) {
                rules.push(`${selector} { display: flex !important; flex-direction: column; }`);
            }
            const full = arrange(order, keys);
            // A wrapper without a box of its own (display: contents) lays its children out in the
            // container: they take its place. Others keep their insides as they are (an icon
            // given an order would move past a name that is plain text).
            const wrappers = new Set([...container.children]
                .filter(child => getComputedStyle(child).display === 'contents'));
            rules.push(`${selector} > * { order: ${full.length} !important; }`);
            full.forEach((key, index) => {
                const members = [...spotMembers(key).map(itemSelector), ...guestSelectors(container, key)].map(item => `${selector} > ${item}`);
                const inner = members.filter(item => [...wrappers].some(wrapper => wrapper.matches(item))).map(item => `${item} > *`);
                rules.push(`${[...members, ...inner].join(', ')} { order: ${index} !important; }`);
            });
        }
        for (const key of hidden) {
            if (!lockedKeys.has(key)) {
                const items = [...spotMembers(key).map(itemSelector), ...guestSelectors(container, key)];
                // A box with guests: only its own entries go
                const box = [...container.children].find(child => child.id === key);
                const guests = box ? guestsOf(box).map(guest => itemSelector(keyOf(guest, false))) : [];
                rules.push(guests.length > 0
                    ? `${selector} > ${itemSelector(key)} > :not(${guests.join(', ')}) { display: none !important; }`
                    : `${items.map(item => `${selector} > ${item}`).join(', ')} { display: none !important; }`);
            }
        }
        for (const key of idleSeparators(container, order.length > 0 ? arrange(order, keys) : keys, hidden)) {
            rules.push(`${selector} > ${itemSelector(key)} { display: none !important; }`);
        }
    });
    // A row of buttons that fills the screen width (Top Bar on phones): the ones left share the
    // room, so hiding some leaves no gap at one end
    if (hidden.length > 0 && findArea(selector)?.fillRow) {
        rules.push(`@media (max-width: 1000px) { ${selector} > * { flex: 1 1 0 !important; } }`);
    }
    containerRules.set(selector, rules.join('\n'));
    writeStyles();
}

/**
 * Separator lines (<hr>) left with nothing to separate once items are hidden here: two lines in
 * a row, or a line at either end of the menu. Only when something is hidden here, so a menu left
 * alone stays exactly as the page draws it.
 * @param {string[]} sequence the container's keys in the order shown
 */
function idleSeparators(container, sequence, hidden) {
    if (!hidden.length) {
        return [];
    }
    const children = itemsOf(container);
    const shownKeys = new Set(withoutOwnRules(() => children.filter(isDisplayed).map(child => keyOf(child, false))));
    const isLine = key => children.some(child => child.tagName === 'HR' && keyOf(child, false) === key);
    const idle = [];
    // Lines kept so far wait for an item after them; one with no item since the last kept line goes
    let itemSinceLine = false;
    let lastLine = null;
    for (const key of sequence) {
        if (!shownKeys.has(key) || hidden.includes(key)) {
            continue;
        }
        if (isLine(key)) {
            if (itemSinceLine) {
                lastLine = key;
            } else {
                idle.push(key);
            }
            itemSinceLine = false;
        } else {
            itemSinceLine = true;
        }
    }
    // A line with nothing after it
    if (lastLine && !itemSinceLine) {
        idle.push(lastLine);
    }
    return idle;
}

/** Whether the page / theme displays the element (call inside `withoutOwnRules`). */
function isDisplayed(element) {
    return getComputedStyle(element).display !== 'none';
}

/** A message's buttons in page order, with the feature-button box unpacked in its place. */
function rowButtons(row) {
    return [...row?.children ?? []].flatMap(element => (element.classList.contains(NESTED_BOX) ? [...element.children] : [element]));
}

function rowKeys(row) {
    return unique(rowButtons(row).map(element => keyOf(element, true)).filter(Boolean));
}

/** Runs `measure` with this extension's layout rules (messages' and containers') switched off. */
function withoutOwnRules(measure) {
    const style = document.getElementById(STYLE_ID);
    // (Already off, or no rules: nothing changes, so nothing to put back)
    if (!style || style.disabled || !style.textContent) {
        return measure();
    }
    return withoutTransitions(() => {
        style.disabled = true;
        try {
            return measure();
        } finally {
            style.disabled = false;
        }
    });
}

/**
 * Buttons the current theme actually shows on messages, collected from the last few rendered
 * messages (user and AI messages can differ). Falls back to the message template when no chat is open.
 */
/** The button rows of the last `count` messages, from the end of the chat (not the whole chat). */
function recentRows(count) {
    const rows = [];
    for (let element = document.getElementById('chat')?.lastElementChild; element && rows.length < count; element = element.previousElementSibling) {
        const row = element.classList.contains('mes') ? element.querySelector(MESSAGE_ROW) : null;
        row && rows.unshift(row);
    }
    return rows;
}

function messageButtons() {
    const rendered = recentRows(RECENT_MESSAGES);
    const template = document.querySelector(`#message_template ${MESSAGE_ROW}`);
    const buttons = new Map();
    const add = (element, mustShow) => {
        const key = keyOf(element, true);
        const own = buttonClassOf(element) === key;
        // A spot shared by several buttons is shown with its main button when possible
        if (key && (!buttons.has(key) || (own && !buttons.get(key).own)) && (!mustShow || isDisplayed(element))) {
            buttons.set(key, { element, own });
        }
    };
    // Measured without this extension's rules, so buttons hidden here still count as available.
    // Drawn messages give what this theme shows; the template adds ST's buttons that show only
    // now and then (Jump to swipe history with several replies, Unhide on hidden messages...).
    withoutOwnRules(() => {
        rendered.flatMap(rowButtons).forEach(element => add(element, true));
        rowButtons(template).forEach(element => buttons.has(keyOf(element, true)) || add(element, false));
    });
    return [...buttons.entries()].map(([key, { element }]) => ({ key, element }));
}

/**
 * Button keys of the message menu in page order. A rendered message comes first, since other
 * extensions add buttons to rendered messages only (often at the start); buttons that only the
 * template has go after their template neighbour.
 */
function naturalMessageKeys() {
    const keys = rowKeys(recentRows(1)[0]);
    const templateKeys = rowKeys(document.querySelector(`#message_template ${MESSAGE_ROW}`));
    templateKeys.forEach((key, index) => {
        if (!keys.includes(key)) {
            const previous = templateKeys.slice(0, index).findLast(other => keys.includes(other));
            keys.splice(previous ? keys.indexOf(previous) + 1 : 0, 0, key);
        }
    });
    return unique(keys);
}

// Whether the theme shows the feature-button box inline (no "…" menu); kept while no chat is open
let nestedBoxInline = false;

const expandedActions = () => document.body.classList.contains('expandMessageActions');

/**
 * The "…" menu folded or not changes with the theme and ST's "expand message actions": the
 * buttons are arranged again (measured anew) when either changes, not left as first measured.
 */
function watchFolding() {
    let expanded = expandedActions();
    new MutationObserver(() => {
        if (expandedActions() !== expanded) {
            expanded = expandedActions();
            switchedOff() || applyMessageStyles({ force: true });
        }
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    // (The theme's stylesheet is put in after the choice: measured once it is; the input bar's
    // spacing, kept in pixels where items changed sides, is the theme's too)
    $('#themes').on('change', () => setTimeout(() => switchedOff() || reapplyAll(), 400));
}

function detectInlineBox() {
    const row = recentRows(1)[0];
    const box = row?.querySelector(`:scope > .${NESTED_BOX}`);
    if (!box) {
        return;
    }
    if (messageFolding().fold) {
        nestedBoxInline = true;
        return;
    }
    withoutOwnRules(() => {
        const hint = row.querySelector(`:scope > .${HINT_KEY}`);
        nestedBoxInline = getComputedStyle(box).display !== 'none' && (!hint || getComputedStyle(hint).display === 'none');
    });
}

/**
 * Rewrites the one stylesheet that arranges the buttons of every message, so it covers every
 * current and future message. Buttons that aren't known yet (added later by other extensions)
 * go after the arranged ones. Order values are shared by the row and the feature-button box:
 * themes that show the box inline get it flattened into the row, so the whole menu is one line;
 * with a "…" menu each button keeps its place relative to the others in its own box.
 */
// Message rules already worked out, by the buttons messages have and the arrangement: a new
// message with the same buttons (nearly always) costs no measuring of the page
const messageRuleCache = new Map();

function applyMessageStyles({ force = false } = {}) {
    const { order, hidden } = getLayout(MESSAGE_ROW);
    if (force) {
        messageRuleCache.clear();
    }
    const natural = naturalMessageKeys();
    const { fold, out } = messageFolding();
    // The theme, and ST's "expand message actions", decide whether the "…" box shows inline
    const signature = JSON.stringify([natural, order, hidden, fold, fold && out, document.getElementById('themes')?.value, expandedActions(),
        // (What hides single buttons: a reading mode, and this extension's own switches)
        fold && [document.documentElement.classList.contains('qn-actions-fold'), isOn('redrawButton'), isOn('deleteButton')]]);
    if (messageRuleCache.has(signature)) {
        const cached = messageRuleCache.get(signature);
        if (cached !== messageRules) {
            messageRules = cached;
            writeStyles();
        }
        return;
    }
    const rules = [];
    const scopes = [`#chat .mes ${MESSAGE_ROW} >`, `#chat .mes ${MESSAGE_ROW} > .${NESTED_BOX} >`];
    const selectorFor = key => scopes.flatMap(scope => spotMembers(key).map(member => `${scope} ${buttonSelector(member)}`)).join(', ');
    if (order.length > 0) {
        // Measuring the theme's "…" box costs a restyle of the whole page: only with an arrangement
        detectInlineBox();
        if (nestedBoxInline) {
            rules.push(`#chat .mes ${MESSAGE_ROW} > .${NESTED_BOX} { display: contents !important; }`);
        }
        const full = arrange(order, natural);
        // (Places two apart: the odd ones between are for buttons that are yet to come, see below)
        rules.push(`${scopes.map(scope => `${scope} *`).join(', ')} { order: ${full.length * 2} !important; }`);
        // Arranged buttons not on the page yet (other extensions add theirs a moment after a
        // message is drawn): each has the place right before the arranged button that follows
        // it, which is where it ends up. So one coming in lands in its place at once, instead of
        // at the row's end until the rules are worked out again (buttons seen jumping about)
        const onPage = new Set(natural);
        const early = new Map();
        let next = full.length * 2;
        for (const key of [...order].reverse()) {
            onPage.has(key) ? (next = full.indexOf(key) * 2 - 1) : early.set(key, next);
        }
        full.forEach((key, index) => rules.push(`${selectorFor(key)} { order: ${early.get(key) ?? index * 2} !important; }`));
        // Folded behind "…": the box stays where "…" is (not after the edit button)
        const hintAt = full.indexOf(HINT_KEY);
        if (!nestedBoxInline && hintAt !== -1) {
            rules.push(`#chat .mes ${MESSAGE_ROW} > .${NESTED_BOX} { order: ${hintAt * 2} !important; }`);
        }
    }
    for (const key of hidden) {
        if (!lockedKeys.has(key)) {
            rules.push(`${selectorFor(key)} { display: none !important; }`);
        }
    }
    fold && rules.push(...foldingRules(fold, out, hidden));
    messageRules = rules.join('\n');
    // A chat opened later may first be drawn without its "…" box: it is measured again then
    if (document.querySelector(`#chat .mes ${MESSAGE_ROW} > .${NESTED_BOX}`)) {
        messageRuleCache.set(signature, messageRules);
    }
    writeStyles();
}

/**
 * Rebuilds the message button rules when buttons are added to drawn messages: other extensions
 * add theirs to rendered messages at their own time, so they aren't in the template.
 */
function watchRenderedMessages() {
    const chat = document.getElementById('chat');
    if (!chat) {
        return;
    }
    const containers = `${MESSAGE_ROW}, .${NESTED_BOX}`;
    let scheduled = false;
    new MutationObserver((records) => {
        if (scheduled || switchedOff()) {
            return;
        }
        // New messages, or buttons added to a message's button rows
        if (!records.some(record => record.addedNodes.length > 0 && (record.target === chat || record.target.matches?.(containers)))) {
            return;
        }
        scheduled = true;
        requestAnimationFrame(() => {
            scheduled = false;
            applyMessageStyles();
        });
    }).observe(chat, { childList: true, subtree: true });
}

/**
 * Items of a container for the settings window, in their displayed order, or in the page's
 * own order with `natural` (used for "reset").
 * @returns {{ key: string, label: string, icon: string, hidden: boolean, locked: boolean, out?: boolean }[]}
 */
export function listItems(selector, { natural = false } = {}) {
    const { hidden, order } = getLayout(selector);
    const perMessage = findContainer(selector)?.perMessage;
    const out = !perMessage ? null : natural ? naturalOut() : messageFolding().out;
    let entries;
    if (perMessage) {
        // The same order the stylesheet gives the messages (applyMessageStyles)
        const naturalKeys = naturalMessageKeys();
        const full = arrange(order, naturalKeys);
        const at = (list, key) => (list.includes(key) ? list.indexOf(key) : list.length);
        entries = messageButtons().map(({ key, element }) => ({
            key, element, sortIndex: natural ? at(naturalKeys, key) : at(full, key),
        }));
    } else if (crossState(findArea(selector), { always: true })) {
        // Sides of an area whose items can change sides: each lists the items it holds now
        // (loose items in the bar beside it included)
        const state = crossState(findArea(selector), { always: true });
        const side = state.selectors.indexOf(selector);
        const children = [...state.containers.flatMap(container => [...container.children]), ...state.loose.map(item => item.element)];
        const keys = children.map(element => keyOf(element, false));
        const shown = withoutOwnRules(() => children.map(child => isMeaningful(child) && isDisplayed(child)));
        const moved = crossState(findArea(selector));
        const full = natural ? state.shown[side] : moved ? crossOrder(state, side) : order.length ? arrange(order, state.natural[side]) : state.shown[side];
        entries = full.filter(key => keys.some((other, index) => other === key && shown[index])).map((key, index) => ({
            key,
            element: children.find((child, at) => keys[at] === key && child.id === key && shown[at]) ?? children.find((child, at) => keys[at] === key && shown[at]),
            sortIndex: index,
        }));
    } else {
        const area = findArea(selector);
        let children = itemsOf(document.querySelector(selector));
        // Columns panels move between: the page's own arrangement is each panel in the column
        // its extension put it in
        if (natural && area?.domMove) {
            children = area.containers.flatMap(container => [...document.querySelector(container.selector)?.children ?? []]
                .filter(child => (movedFrom.get(keyOf(child, false)) ?? container.selector) === selector));
        }
        const keys = children.map(element => keyOf(element, false));
        // Only what the page shows (e.g. the hidden input-bar copies of Impersonate / Continue
        // stay out); a shared spot counts when any of its buttons shows, e.g. Stop while generating.
        // Measured without this extension's rules, so items hidden here still count.
        const shown = withoutOwnRules(() => children.map(child => isMeaningful(child) && isDisplayed(child)));
        const allKeys = natural && area?.domMove ? unique(keys) : childKeys(document.querySelector(selector));
        const listed = allKeys.filter(key => keys.some((other, index) => other === key && shown[index]));
        // The same order the stylesheet gives the page (applyContainer)
        const full = arrange(order, allKeys);
        entries = listed.map((key, index) => {
            // The spot's own button names it (Send rather than Stop), else the copy that shows
            const element = children.find((child, at) => keys[at] === key && child.id === key && shown[at])
                ?? children.find((child, at) => keys[at] === key && shown[at]);
            return { key, element, sortIndex: natural ? index : full.indexOf(key) };
        });
    }
    return entries
        .sort((a, b) => a.sortIndex - b.sortIndex)
        .map(({ key, element }) => ({
            key,
            label: labelOf(element, key),
            icon: iconOf(element),
            hidden: !natural && hidden.includes(key),
            locked: lockedKeys.has(key),
            // (The message menu's: left out in the row when the others are folded behind "…")
            ...(out && key !== HINT_KEY && { out: out.includes(key) }),
        }));
}

/**
 * The items of every container of an area. The own rules are off once for all of it: each time they
 * go off and on the whole page is styled again, which is slow on a phone.
 */
export function listArea(area, options) {
    return withoutOwnRules(() => new Map(area.containers.map(({ selector }) => [selector, listItems(selector, options)])));
}

/**
 * Stores and applies a container's arrangement (locked items can never be hidden). An order
 * that matches the page's own isn't stored, so untouched containers stay as the page lays them out.
 */
/* ---------- the arrangement kept apart from the settings ----------
 * ST saves all its settings as one piece, so another device (or an old tab) saving its own older
 * copy puts an older arrangement back. The arrangement is also kept in a file of its own with the
 * time it was changed, and the newer of the two wins (on load, and when the page comes back). */
const LAYOUT_FILE = 'stqa-layout.json';
let fileTimer = null;

function uploadLayoutFile(savedAt, layout) {
    const bytes = new TextEncoder().encode(JSON.stringify({ savedAt, layout }));
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return fetch('/api/files/upload', {
        method: 'POST',
        headers: SillyTavern.getContext().getRequestHeaders(),
        body: JSON.stringify({ name: LAYOUT_FILE, data: btoa(binary) }),
    }).then((response) => {
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        return response;
    });
}

/** The arrangement just changed: noted with its time, and written to its file a moment later. */
function storeLayoutFile() {
    const settings = getSettings();
    settings.layoutSavedAt = Date.now();
    clearTimeout(fileTimer);
    fileTimer = setTimeout(() => {
        uploadLayoutFile(settings.layoutSavedAt, settings.layout)
            .catch(error => console.warn(`[${MODULE}] Layout file not saved`, error));
    }, 800);
}

/** Every container arranged again (after the arrangement was replaced as a whole). */
function reapplyAll() {
    applyMessageStyles({ force: true });
    for (const { selector, perMessage } of CONTAINERS) {
        perMessage || !document.querySelector(selector) || applyContainer(selector);
    }
}

let fileCheckedAt = 0;

/** The file's arrangement, when newer than the one in the settings, takes its place. */
async function loadLayoutFile() {
    // (Switched off: nothing is asked of the server; read when it is switched on)
    if (!isOn('layoutManager')) {
        return;
    }
    fileCheckedAt = Date.now();
    try {
        const response = await fetch(`/user/files/${LAYOUT_FILE}`, { cache: 'no-store' });
        const settings = getSettings();
        const ownAt = Number(settings.layoutSavedAt) || 0;
        // Not read (the server busy, the file broken): nothing is decided, and above all nothing
        // is written over it. Only a file that isn't there is made
        if (!response.ok && response.status !== 404) {
            return;
        }
        const data = response.ok ? await response.json().catch(() => null) : null;
        if (response.ok && (!data || typeof data.layout !== 'object')) {
            return;
        }
        const fileAt = Number(data?.savedAt) || 0;
        if (data?.layout && fileAt > ownAt) {
            settings.layout = data.layout;
            settings.layoutSavedAt = fileAt;
            SillyTavern.getContext().saveSettingsDebounced();
            reapplyAll();
        } else if (response.status === 404 ? ownAt || Object.keys(settings.layout ?? {}).length : ownAt > fileAt) {
            // No file yet (and something arranged), or the settings are the newer: the file
            // follows them (now, so not once more by a change still waiting to be written)
            clearTimeout(fileTimer);
            await uploadLayoutFile(ownAt, settings.layout);
        }
    } catch (error) {
        console.warn(`[${MODULE}] Layout file not read`, error);
    }
}

/** `fold` and `out`: the message menu's (see messageFolding). */
export function saveLayout(selector, { order, hidden, listed = order, fold = '', out = [] }) {
    // (A side of the input bar: its order is left out only when the markup's and the shown one are
    // the same, as either may be what an order left out comes to)
    const [natural, cross] = withoutOwnRules(() => [
        listItems(selector, { natural: true }).map(item => item.key),
        crossState(findArea(selector), { always: true }),
    ]);
    const side = cross?.selectors.indexOf(selector);
    const plain = !cross || cross.natural[side].join('\n') === cross.shown[side].join('\n');
    const unchanged = plain && order.length === natural.length && order.every((key, index) => key === natural[index]);
    // Items hidden before that weren't listed this time (not on the page right now) stay hidden.
    // `listed`: every item the window showed (for sides items can move between, both sides'),
    // so one that went to the other side is that side's to hide.
    const kept = getLayout(selector).hidden.filter(key => !listed.includes(key));
    // (Which stay out is kept with the theme's way chosen too, for when they are folded again)
    const picked = fold || getSettings().layout[selector]?.out;
    const outBefore = picked ? messageFolding().out.filter(key => !listed.includes(key)) : [];
    getSettings().layout[selector] = { order: unchanged ? [] : [...order], hidden: unique([...hidden, ...kept]).filter(key => !lockedKeys.has(key)) };
    if (picked) {
        // (Buttons not on the page now stay where they were put)
        Object.assign(getSettings().layout[selector], { fold, out: unique([...out, ...outBefore]) });
    }
    storeLayoutFile();
    findContainer(selector)?.perMessage ? applyMessageStyles({ force: true }) : applyContainer(selector);
}

/**
 * Older versions arranged the feature-button box as a list of its own: fold it into the message
 * menu in its place, so the arrangement the user made looks the same.
 */
function migrateNestedLayout() {
    const layout = getSettings().layout;
    const nested = layout[LEGACY_NESTED_SELECTOR];
    if (!nested) {
        return;
    }
    const row = layout[MESSAGE_ROW] ?? { order: [], hidden: [] };
    if (nested.order?.length || row.order?.length) {
        const template = document.querySelector(`#message_template ${MESSAGE_ROW}`);
        const classesOf = container => [...container?.children ?? []].map(buttonClassOf).filter(Boolean);
        const rowOrder = row.order?.length ? row.order : classesOf(template);
        const nestedOrder = nested.order?.length ? nested.order : classesOf(template?.querySelector(`.${NESTED_BOX}`));
        const at = rowOrder.indexOf(NESTED_BOX);
        row.order = at === -1 ? [...nestedOrder, ...rowOrder] : [...rowOrder.slice(0, at), ...nestedOrder, ...rowOrder.slice(at + 1)];
    }
    row.hidden = unique([...(row.hidden ?? []), ...(nested.hidden ?? [])]);
    layout[MESSAGE_ROW] = row;
    delete layout[LEGACY_NESTED_SELECTOR];
    SillyTavern.getContext().saveSettingsDebounced();
}

export function initLayoutManager() {
    // Options menu items come and go with the chat (Back to parent chat...): its lines are
    // checked again each time it opens
    const options = document.getElementById('options');
    if (options) {
        // (As it opens, once: ST fades it in, which rewrites its style on every frame)
        let shown = options.style.display !== 'none';
        new MutationObserver(() => {
            const now = options.style.display !== 'none';
            const opened = now && !shown;
            shown = now;
            opened && !switchedOff() && applyContainer('#options .options-content');
        })
            .observe(options, { attributes: true, attributeFilter: ['style'] });
    }
    migrateNestedLayout();
    applyMessageStyles();
    watchRenderedMessages();
    watchFolding();
    watchFoldTaps();
    // The arrangement another device (or this one, before) saved last
    loadLayoutFile();
    document.addEventListener('visibilitychange', () => {
        document.visibilityState === 'visible' && Date.now() - fileCheckedAt > 10000 && loadLayoutFile();
    });
    for (const { selector, perMessage } of CONTAINERS) {
        const container = perMessage ? null : document.querySelector(selector);
        if (!container) {
            continue;
        }
        // Other extensions add their items at different times; arrange them as they arrive
        let scheduled = false;
        const observer = new MutationObserver(() => {
            if (scheduled || switchedOff()) {
                return;
            }
            scheduled = true;
            requestAnimationFrame(() => {
                scheduled = false;
                applyContainer(selector);
            });
        });
        observer.observe(container, { childList: true });
        // (Guests come and go with the character's scripts)
        [...container.children].forEach(box => Object.hasOwn(OWN_ENTRIES, box.id) && observer.observe(box, { childList: true }));
        // Items can change sides: the bar the sides sit in is watched too (its own children are
        // placed by their position in it, which an item put right in the bar shifts)
        const area = findArea(selector);
        if (area?.crossMove && area.containers[0].selector === selector && container.parentElement) {
            observer.observe(container.parentElement, { childList: true });
        }
        applyContainer(selector);
    }
}
