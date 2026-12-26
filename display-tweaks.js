// Small display options: sharp avatars (the full picture instead of the small thumbnail), no
// placeholder text in the input bar, the wand menu as a grid of icons, and a start screen that
// lists recent chats instead of the assistant.
import { isOn, getSettings } from './settings.js';

// Thumbnail address -> full picture address, per kind of picture
const FULL_PICTURE = { avatar: '/characters/', persona: '/User Avatars/' };
// Full pictures that couldn't be loaded: not asked for again (the thumbnail stays)
const failedPictures = new Set();
const AVATAR_SCOPES = '#chat, #rm_print_characters_block, #rm_group_members, #rm_group_add_members';

let listWatcher = null;

/**
 * The full picture's address. It ends in "?file=" and the thumbnail's own file value: ST reads
 * whose picture a chat avatar is from what follows the last "=" (tapping it to see it bigger).
 */
// Pictures changed since the page was loaded: { 'avatar:file': n }. The browser keeps a full
// picture under its address, so a changed one is asked for under a new one
const pictureVersions = new Map();

function fullPictureOf(src, versioned = true) {
    const match = src?.match(/^\/thumbnail\?type=(avatar|persona)&file=([^&]+)/);
    // (A "%" in the name that isn't an encoding: as it is)
    const decoded = (text) => {
        try {
            return decodeURIComponent(text);
        } catch {
            return text;
        }
    };
    // The file name encoded as a whole ("#" or "?" in it would end the path otherwise)
    const version = versioned && match && pictureVersions.get(`${match[1]}:${match[2]}`);
    const full = match ? `${encodeURI(FULL_PICTURE[match[1]])}${encodeURIComponent(decoded(match[2]))}?${version ? `v=${version}&` : ''}file=${match[2]}` : null;
    return full && !failedPictures.has(full) ? full : null;
}

function sharpen(img) {
    const full = fullPictureOf(img.getAttribute('src'));
    if (!full) {
        return;
    }
    // Keep the thumbnail if the full picture can't be loaded
    const thumbnail = img.getAttribute('src');
    img.addEventListener('error', () => {
        if (img.getAttribute('src') === full) {
            failedPictures.add(full);
            img.setAttribute('src', thumbnail);
        }
    }, { once: true });
    // Big card pictures are decoded off the main thread, so scrolling doesn't stall on them
    img.decoding = 'async';
    swapTo(img, full);
}

/** The full picture in place of the thumbnail, which is kept to give back when the option is off. */
function swapTo(img, full) {
    img.dataset.stqaThumb = img.getAttribute('src');
    img.setAttribute('src', full);
}

/** Option off: the thumbnails back where full pictures were put. */
function restoreThumbnails() {
    document.querySelectorAll('img[data-stqa-thumb]').forEach((img) => {
        const thumbnail = img.dataset.stqaThumb;
        delete img.dataset.stqaThumb;
        img.setAttribute('src', thumbnail);
    });
}

// List pictures waiting for their full picture, and how many are downloading
const listQueue = [];
let listLoads = 0;
const MAX_LIST_LOADS = 4;

/**
 * A list card keeps its thumbnail until the full picture has downloaded and decoded, so it
 * never goes blank; a few download at a time, the first to come into view first.
 */
function loadListPictures() {
    while (listLoads < MAX_LIST_LOADS && listQueue.length) {
        const img = listQueue.shift();
        const full = fullPictureOf(img.getAttribute('src'));
        if (!full || !img.isConnected) {
            continue;
        }
        listLoads++;
        const picture = new Image();
        picture.src = full;
        picture.decode()
            .then(() => {
                // Not redrawn with another picture meanwhile
                if (isOn('hdAvatars') && img.isConnected && fullPictureOf(img.getAttribute('src')) === full) {
                    img.decoding = 'async';
                    swapTo(img, full);
                }
            })
            .catch(() => failedPictures.add(full))
            .finally(() => {
                listLoads--;
                loadListPictures();
            });
    }
}

/**
 * Chat avatars are swapped right away. Character lists can be long, so a picture there is
 * swapped only once it scrolls into view.
 */
const dwell = new WeakMap();
function onImage(img) {
    if (!isOn('hdAvatars') || !fullPictureOf(img.getAttribute('src'))) {
        return;
    }
    if (img.closest('#chat')) {
        sharpen(img);
        return;
    }
    listWatcher ??= new IntersectionObserver((entries) => {
        for (const entry of entries) {
            const image = entry.target;
            clearTimeout(dwell.get(image));
            if (entry.isIntersecting) {
                dwell.set(image, setTimeout(() => {
                    listWatcher?.unobserve(image);
                    if (isOn('hdAvatars') && image.isConnected) {
                        listQueue.push(image);
                        loadListPictures();
                    }
                }, 110));
            }
        }
    });
    listWatcher.observe(img);
}

/**
 * ST loads a picture's thumbnail anew (past the browser's copy) when the picture was changed. The
 * full picture put in its place here is another address the browser still has the old picture
 * under: it is loaded anew too, and the pictures on the page are pointed at it.
 */
function watchChangedPictures() {
    const original = window.fetch;
    if (typeof original !== 'function' || original.stqaPictureWatch) {
        return;
    }
    const watched = function (input, init) {
        try {
            const url = typeof input === 'string' ? input : String(input?.url ?? '');
            if ((init?.cache ?? input?.cache) === 'reload' && url.includes('/thumbnail?')) {
                const match = url.slice(url.indexOf('/thumbnail?')).match(/^\/thumbnail\?type=(avatar|persona)&file=([^&]+)/);
                match && setTimeout(() => pictureChanged(match[1], match[2]), 300);
            }
        } catch {
            // The request goes on as it is
        }
        return original.apply(this, arguments);
    };
    watched.stqaPictureWatch = true;
    window.fetch = watched;
}

function pictureChanged(type, file) {
    const key = `${type}:${file}`;
    const thumbnail = `/thumbnail?type=${type}&file=${file}`;
    pictureVersions.set(key, Date.now());
    // (Switched off: no full picture is asked for; one switched on later goes by the version)
    if (!isOn('hdAvatars')) {
        return;
    }
    // The address without a version too: what the page asks for after its next loading
    const plain = fullPictureOf(thumbnail, false);
    plain && fetch(plain, { cache: 'reload' }).catch(() => {});
    // Pictures on the page showing the old one: back to their thumbnail, then made sharp again
    for (const img of document.querySelectorAll('img[data-stqa-thumb]')) {
        // (This file's own: another one's name may begin with it)
        if (img.dataset.stqaThumb === thumbnail || img.dataset.stqaThumb.startsWith(`${thumbnail}&`)) {
            delete img.dataset.stqaThumb;
            // (The thumbnail under a new address as well: the picture element may hold the old one)
            img.setAttribute('src', `${thumbnail}&t=${Date.now()}`);
        }
    }
    document.querySelectorAll(AVATAR_SCOPES).forEach(scan);
}

function scan(root) {
    if (root instanceof HTMLImageElement) {
        onImage(root);
    } else if (root.querySelectorAll) {
        root.querySelectorAll('img[src^="/thumbnail?"]').forEach(onImage);
    }
}

function watchAvatars() {
    const observer = new MutationObserver((mutations) => {
        // (Switched off: nothing to do; switching it on looks at the whole page)
        if (!isOn('hdAvatars')) {
            return;
        }
        for (const mutation of mutations) {
            // Message text never holds avatars, and streaming changes it all the time
            if (mutation.target.closest?.('.mes_text')) {
                continue;
            }
            if (mutation.type === 'attributes') {
                onImage(mutation.target);
            } else {
                mutation.addedNodes.forEach(scan);
            }
        }
    });
    for (const root of document.querySelectorAll(AVATAR_SCOPES)) {
        observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
        scan(root);
    }
}

/** What is done with the input bar's placeholder. */
export const PLACEHOLDER_MODES = Object.freeze([
    { value: 'hide', label: '숨기기' },
    { value: 'text', label: '바꾸기' },
]);

// The placeholder the page put in the input bar (given back when the option is off), and the one
// put in its place here (null: none)
let pagePlaceholder = '';
let ownPlaceholder = null;

/** Themes may colour the placeholder with !important, so the text itself is taken out (or changed). */
export function syncPlaceholder() {
    const input = document.getElementById('send_textarea');
    if (!input) {
        return;
    }
    if (!input.hasAttribute('aria-label') && !input.hasAttribute('aria-labelledby')) input.setAttribute('aria-label', '메시지 입력');
    const now = input.getAttribute('placeholder') ?? '';
    if (now !== ownPlaceholder) {
        pagePlaceholder = now;
    }
    const { inputPlaceholderMode, inputPlaceholderText } = getSettings();
    const own = !isOn('hideInputPlaceholder') ? null
        : inputPlaceholderMode === 'text' ? String(inputPlaceholderText ?? '').trim() || null : '';
    // (Noted first: setting it brings the page's watcher back here)
    ownPlaceholder = own;
    const next = own ?? pagePlaceholder;
    next !== now && input.setAttribute('placeholder', next);
}

// What ST puts in the chat on its start screen: the assistant's greeting and a row of buttons
const START_MESSAGES = Object.freeze(['assistant_message', 'welcome_prompt']);

/**
 * Marks the start screen (no chat open, nothing in it but ST's own start messages), so those
 * messages hide whether or not the recent chats panel made it onto the page: without the panel
 * (the chat list didn't load) they used to show, as if a chat with the assistant had started.
 */
function markStartScreen() {
    const context = SillyTavern.getContext();
    const messages = context.chat ?? [];
    const atStart = context.getCurrentChatId() === undefined && messages.length > 0
        && messages.every(message => START_MESSAGES.includes(message?.extra?.type));
    document.body.classList.toggle('stqa_at_start', atStart);
}

/** Start screen: the recent chats list opened in full (the assistant is hidden by CSS). */
const recentKey = row => JSON.stringify([row.dataset.file, row.dataset.avatar, row.dataset.group]);
let lastRecent = '';
function expandRecentChats() {
    markStartScreen();
    if (!isOn('welcomeRecent')) {
        document.querySelector('.stqa_recent_jump')?.remove();
        return;
    }
    const panel = document.querySelector('#chat > .welcomePanel');
    if (panel && !panel.dataset.stqaRemember) {
        panel.dataset.stqaRemember = '1';
        panel.addEventListener('click', event => {
            const row = event.target.closest('.recentChat');
            if (row && isOn('welcomeRecent')) lastRecent = recentKey(row);
        }, true);
    }
    const more = document.querySelector('#chat > .welcomePanel button.showMoreChats:not(.rotated)');
    more?.click();
    if (panel && lastRecent && !panel.querySelector('.stqa_recent_jump')) {
        const row = [...panel.querySelectorAll('.recentChat')].find(el => recentKey(el) === lastRecent);
        if (row && row.dataset.file) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'menu_button stqa_recent_jump';
            button.textContent = '마지막으로 연 채팅 위치로';
            button.onclick = () => row.scrollIntoView({ block: 'center' });
            panel.prepend(button);
        }
    }
}

const WAND_HOLD_MS = 450;
const WAND_TIP_MS = 600;

/**
 * A menu as icons (the wand menu, the Options menu): holding an icon shows its name in a small
 * label above it (phones show no tooltips), and that press doesn't run the item. A computer shows
 * the tooltip on hover.
 */
function enableIconNames(menu, itemSelector, setting) {
    if (!menu) {
        return;
    }
    let press = null;
    let tip = null;
    let swallowClick = false;
    const hideTip = () => {
        tip?.remove();
        tip = null;
    };
    const showTip = (item) => {
        hideTip();
        tip = document.createElement('div');
        tip.className = 'stqa_wand_tip';
        // The name as the menu writes it (an item's title may be a longer description)
        tip.textContent = item.textContent.trim() || item.title;
        // Placed before it is seen (themes animate every change, so it would fly in from a corner)
        tip.style.visibility = 'hidden';
        document.body.append(tip);
        const box = item.getBoundingClientRect();
        const size = tip.getBoundingClientRect();
        tip.style.left = `${Math.min(Math.max(4, box.left + box.width / 2 - size.width / 2), window.innerWidth - size.width - 4)}px`;
        tip.style.top = `${Math.max(4, box.top - size.height - 6)}px`;
        tip.style.visibility = '';
    };
    // The name stays while the finger is down, and a moment after
    const cancel = () => {
        clearTimeout(press?.timer);
        press = null;
        const shown = tip;
        shown && setTimeout(() => tip === shown && hideTip(), WAND_TIP_MS);
        // A press that ends without a click (phones send none after a long press) must not eat a
        // later one: a click comes right after the finger lifts, or not at all
        swallowClick && setTimeout(() => (swallowClick = false), 100);
    };
    menu.addEventListener('pointerdown', (event) => {
        const item = event.target.closest(itemSelector);
        if (!isOn(setting) || !item) {
            return;
        }
        swallowClick = false;
        // (A second finger: the first one's wait is over)
        clearTimeout(press?.timer);
        press = { x: event.clientX, y: event.clientY };
        press.timer = setTimeout(() => {
            showTip(item);
            swallowClick = true;
            navigator.vibrate?.(15);
        }, WAND_HOLD_MS);
    });
    menu.addEventListener('pointermove', (event) => {
        // Moving before the name shows is a scroll; once it shows, a shaking finger keeps it
        if (press && !tip && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) {
            cancel();
        }
    });
    menu.addEventListener('pointerup', cancel);
    menu.addEventListener('pointercancel', cancel);
    // The press that showed the name doesn't also open the item
    menu.addEventListener('click', (event) => {
        if (swallowClick) {
            swallowClick = false;
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, true);
    menu.addEventListener('contextmenu', (event) => {
        if (isOn(setting) && event.target.closest(itemSelector)) {
            event.preventDefault();
        }
    });
}

/** Icons only: the name stays as the tooltip (taken off again when the option is off). */
function nameAsTitle(items, on) {
    document.querySelectorAll(items).forEach((item) => {
        if (on && !item.title) {
            item.title = item.textContent.trim();
            item.dataset.stqaTitle = '1';
        } else if (!on && item.dataset.stqaTitle) {
            item.removeAttribute('title');
            delete item.dataset.stqaTitle;
        }
    });
}

function namesSwitch(menu, on, layout) {
    if (!menu) return;
    const existing = menu.querySelector(':scope > .stqa_names_switch');
    if (!on) {
        existing?.remove();
        document.body.classList.remove(layout);
        return;
    }
    if (existing) return;
    const button = document.createElement('button');
    button.className = 'stqa_names_switch';
    button.type = 'button';
    const sync = () => {
        const named = document.body.classList.contains(layout);
        button.textContent = named ? '아이콘만 보기' : '이름 보기';
        button.setAttribute('aria-pressed', String(named));
    };
    button.onclick = event => {
        event.stopPropagation();
        document.body.classList.toggle(layout);
        sync();
    };
    sync();
    menu.prepend(button);
}

export function applyDisplayTweaks() {
    namesSwitch(document.getElementById('extensionsMenu'), isOn('wandGrid'), 'stqa_wand_names');
    namesSwitch(document.querySelector('#options .options-content'), isOn('optionsGrid'), 'stqa_options_names');
    document.body.classList.toggle('stqa_wand_grid', isOn('wandGrid'));
    nameAsTitle('#extensionsMenu .list-group-item', isOn('wandGrid'));
    document.body.classList.toggle('stqa_options_grid', isOn('optionsGrid'));
    nameAsTitle('#options .options-content > a', isOn('optionsGrid'));
    document.body.classList.toggle('stqa_welcome_recent', isOn('welcomeRecent'));
    document.body.classList.toggle('stqa_hide_hints', isOn('hideSettingHints'));
    syncPlaceholder();
    expandRecentChats();
    if (isOn('hdAvatars')) {
        document.querySelectorAll(AVATAR_SCOPES).forEach(scan);
    } else {
        listQueue.length = 0;
        // (Switched on again, the whole page is looked at anew)
        listWatcher?.disconnect();
        restoreThumbnails();
    }
}

export function initDisplayTweaks() {
    watchAvatars();
    watchChangedPictures();
    const wand = document.getElementById('extensionsMenu');
    enableIconNames(wand, '.list-group-item', 'wandGrid');
    const options = document.querySelector('#options .options-content');
    enableIconNames(options, '.options-content > a', 'optionsGrid');
    // Items other extensions add later get their names as tooltips too (in the wand menu they go
    // into boxes of their own)
    wand && new MutationObserver(() => isOn('wandGrid') && nameAsTitle('#extensionsMenu .list-group-item', true)).observe(wand, { childList: true, subtree: true });
    options && new MutationObserver(() => isOn('optionsGrid') && nameAsTitle('#options .options-content > a', true)).observe(options, { childList: true });
    // ST sets the placeholder again (language, chat changes); the start screen is drawn into the chat
    const input = document.getElementById('send_textarea');
    if (input) {
        new MutationObserver(syncPlaceholder).observe(input, { attributes: true, attributeFilter: ['placeholder'] });
    }
    const chat = document.getElementById('chat');
    if (chat) {
        new MutationObserver(expandRecentChats).observe(chat, { childList: true });
    }
    const { eventSource, eventTypes } = SillyTavern.getContext();
    eventSource.on(eventTypes.CHAT_CHANGED, markStartScreen);
    applyDisplayTweaks();
}
