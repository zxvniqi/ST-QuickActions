// The look of the bell over the input bar (reply-alerts.js): one of ST's own icons, one of the
// shortcuts' drawn ones, or a picture of the user's, chosen in a window.
// Kept as '' (the bell), 'fa-…', 'set:<set>:<button>' or a picture's address.
import { MODULE, getSettings, paintPalette } from './settings.js';
import { LINK_ICONS } from './extension-links.js';
import { ICON_SETS, dressIcon } from './shortcut-icons.js';
import { cssUrl, isPicture, pictureFrom } from './chat-photo.js';
import { pickFile } from './character-pictures.js';
import { picture } from './icons.js';

const TITLE = '편의성 모음';
// (Those of the settings' shortcuts carry their style's class before the icon's own)
const ST_ICONS = Object.freeze([...new Set(['fa-bell', 'fa-envelope', 'fa-inbox', 'fa-circle-exclamation', 'fa-circle-info', 'fa-bullhorn', 'fa-paper-plane', 'fa-cat', 'fa-dog', 'fa-paw', 'fa-crow', 'fa-dove', 'fa-clover', 'fa-snowflake', 'fa-gift', 'fa-mug-hot', ...LINK_ICONS.map(icon => icon.split(' ').at(-1))])]);
const SET_KEYS = Object.freeze(['top', 'up', 'down', 'bottom', 'jump', 'hide', 'names', 'trash', 'swap', 'more']);
const PICTURE_SIDE = 192;

/** An icon put in `element` (whatever was in it goes). */
export function drawAlertIcon(element, icon) {
    const look = document.createElement('i');
    const [, set, key] = String(icon).match(/^set:(\w+):(\w+)$/) ?? [];
    if (set && ICON_SETS.some(({ value }) => value === set) && SET_KEYS.includes(key)) {
        dressIcon(look, key, set);
    } else if (isPicture(icon)) {
        look.className = 'stqa_alert_photo';
        look.style.backgroundImage = cssUrl(icon);
    } else if (/^fa-[a-z0-9-]+$/.test(icon)) {
        look.className = `fa-solid ${icon}`;
    } else {
        look.innerHTML = picture('bell');
    }
    look.classList.add('stqa_alert_look');
    element.querySelector(':scope > .stqa_alert_look')?.remove();
    element.prepend(look);
}

/** A picture of the user's no longer used: its file goes from the server. */
function dropPicture(icon) {
    if (/^\/?user\/files\/stqa-photo-[\w.-]+$/.test(icon)) {
        fetch('/api/files/delete', {
            method: 'POST',
            headers: SillyTavern.getContext().getRequestHeaders(),
            body: JSON.stringify({ path: icon.startsWith('/') ? icon : `/${icon}` }),
        }).catch(() => {});
    }
}

/** The window to choose it in; `then` is run once another is chosen. */
export async function pickAlertIcon(then) {
    const { Popup, POPUP_TYPE } = SillyTavern.getContext();
    const settings = getSettings();
    const root = document.createElement('div');
    root.className = 'stqa_icon_pick stqa_alert_pick';
    paintPalette(root);
    const popup = new Popup(root, POPUP_TYPE.TEXT, '', { okButton: '취소', allowVerticalScrolling: true });
    const choose = (icon) => {
        if (icon !== settings.replyAlertIcon) {
            const before = settings.replyAlertIcon;
            settings.replyAlertIcon = icon;
            then();
            dropPicture(before);
        }
        popup.complete(0);
    };
    const section = (name, icons) => {
        const head = document.createElement('b');
        head.textContent = name;
        const grid = document.createElement('div');
        grid.className = 'stqa_icon_grid';
        grid.append(...icons.map((icon) => {
            const cell = document.createElement('div');
            cell.className = 'stqa_icon_cell interactable';
            cell.tabIndex = 0;
            cell.setAttribute('role', 'button');
            cell.setAttribute('aria-pressed', String(icon === settings.replyAlertIcon));
            drawAlertIcon(cell, icon);
            cell.addEventListener('click', () => choose(icon));
            return cell;
        }));
        root.append(head, grid);
    };
    root.innerHTML = '<h3>알림 아이콘</h3><div class="menu_button menu_button_icon stqa_panel_button"><i class="fa-solid fa-image"></i><span>내 사진 넣기</span></div>';
    root.querySelector('.menu_button').addEventListener('click', async () => {
        const file = await pickFile('image/png,image/jpeg,image/webp,image/gif');
        if (!file) {
            return;
        }
        try {
            choose(await pictureFrom(file, PICTURE_SIDE, 0.92));
        } catch (error) {
            console.error(`[${MODULE}] Alert icon picture failed`, error);
            toastr.error('사진을 넣지 못했습니다.', TITLE);
        }
    });
    section('기본 아이콘', ['', ...ST_ICONS.slice(1)]);
    for (const { value, label } of ICON_SETS) {
        value === 'basic' || section(label, SET_KEYS.map(key => `set:${value}:${key}`));
    }
    await popup.show();
}
