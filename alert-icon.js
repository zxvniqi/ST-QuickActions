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
const PICTURE_SIDE = 256;
const WORK_SIDE = 1024;
export const ALERT_SIZES = Object.freeze({ min: 16, max: 72, usual: 23 });

/** An icon put in `element` (whatever was in it goes). */
export function drawAlertIcon(element, icon) {
    const look = document.createElement('i');
    const [, set, key] = String(icon).match(/^set:(\w+):(\w+)$/) ?? [];
    if (set && ICON_SETS.some(({ value }) => value === set) && SET_KEYS.includes(key)) {
        dressIcon(look, key, set);
    } else if (isPicture(icon)) {
        look.className = 'stqa_alert_photo';
        look.style.backgroundImage = cssUrl(icon);
        // (Its file gone from the server: the bell, not an icon no one can see)
        const probe = new Image();
        probe.onerror = () => look.isConnected && drawAlertIcon(element, '');
        probe.src = icon.startsWith('data:') || icon.startsWith('/') ? icon : `/${icon}`;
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

/** A picture drawn on a canvas, no side over what an icon can use of it. */
async function canvasOf(blob) {
    const image = await createImageBitmap(blob);
    const factor = Math.min(1, WORK_SIDE / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * factor));
    canvas.height = Math.max(1, Math.round(image.height * factor));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    return canvas;
}

/** The part of a canvas, on one of its own. */
function cutOut(canvas, { x, y, width, height }) {
    const part = document.createElement('canvas');
    part.width = Math.max(1, Math.round(width));
    part.height = Math.max(1, Math.round(height));
    part.getContext('2d').drawImage(canvas, -Math.round(x), -Math.round(y));
    return part;
}

/** What is drawn on a see-through ground: where it is, without the empty room about it. Null: no such ground. */
function drawnPart(canvas) {
    const { width, height } = canvas;
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
    let [left, top, right, bottom, clear] = [width, height, -1, -1, 0];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            // (Fainter than can be seen: empty)
            if (data[(y * width + x) * 4 + 3] <= 12) {
                clear++;
                continue;
            }
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
        }
    }
    // (A few clear dots at an edge are no ground)
    if (clear < width * height * 0.01) {
        return null;
    }
    if (right < 0) {
        throw new Error('Nothing in the picture');
    }
    return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** The part to use, cut by hand in ST's own window for that. Null: let go. */
async function cutByHand(canvas) {
    const { Popup, POPUP_TYPE } = SillyTavern.getContext();
    // (Any shape: NaN is that to the cropper. Only where is taken from it, as what it makes itself has no see-through ground)
    const popup = new Popup('아이콘으로 쓸 부분', POPUP_TYPE.CROP, '', { cropImage: canvas.toDataURL('image/png'), cropAspect: NaN });
    const done = await popup.show();
    const area = popup.cropData;
    return done && area?.width >= 1 && area?.height >= 1 ? cutOut(canvas, area) : null;
}

/** The window for it: how it looks, its size, and what to choose from; `then` is run at every change. */
export async function editAlertIcon(then) {
    const { Popup, POPUP_TYPE } = SillyTavern.getContext();
    const settings = getSettings();
    const root = document.createElement('div');
    root.className = 'stqa_icon_pick stqa_alert_pick';
    paintPalette(root);
    root.innerHTML = `<h3>아이콘 편집</h3>
        <div class="stqa_alert_look_row">
            <div class="stqa_alert_preview" title="미리보기"><div class="stqa_alerts_icon stqa_alerts_new"><b>!</b></div></div>
            <div>
                <label class="stqa_alert_size"><span>크기</span><input type="range" min="${ALERT_SIZES.min}" max="${ALERT_SIZES.max}" step="1"></label>
                <div class="menu_button menu_button_icon" data-do="add"><i class="fa-solid fa-image"></i><span>내 사진 넣기</span></div>
                <div class="menu_button menu_button_icon" data-do="cut"><i class="fa-solid fa-crop-simple"></i><span>자르기</span></div>
            </div>
        </div>
        <div class="stqa_alert_icons"></div>`;
    const find = selector => root.querySelector(selector);
    // The picture as it was put in, to be cut anew from all of it (only while the window is open)
    let whole = null;
    const show = () => {
        find('.stqa_alert_preview').style.setProperty('--stqa-alert', `${settings.replyAlertSize}px`);
        drawAlertIcon(find('.stqa_alert_preview .stqa_alerts_icon'), settings.replyAlertIcon);
        find('[data-do="cut"]').hidden = !isPicture(settings.replyAlertIcon);
        root.querySelectorAll('.stqa_icon_cell').forEach(cell => cell.setAttribute('aria-pressed', String(cell.dataset.icon === settings.replyAlertIcon)));
    };
    const choose = (icon) => {
        if (icon !== settings.replyAlertIcon) {
            const before = settings.replyAlertIcon;
            settings.replyAlertIcon = icon;
            then();
            dropPicture(before);
        }
        show();
    };
    const usePart = async (canvas) => {
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        choose(await pictureFrom(new File([blob], 'icon.png', { type: 'image/png' }), PICTURE_SIDE, 0.92));
    };
    let busy = false;
    const deed = act => async () => {
        if (busy) {
            return;
        }
        busy = true;
        try {
            await act();
        } catch (error) {
            console.error(`[${MODULE}] Alert icon picture failed`, error);
            toastr.error('사진을 넣지 못했습니다.', TITLE);
        } finally {
            busy = false;
        }
    };
    find('[data-do="add"]').addEventListener('click', deed(async () => {
        const file = await pickFile('image/png,image/jpeg,image/webp,image/gif');
        if (!file) {
            return;
        }
        const canvas = await canvasOf(file);
        const area = drawnPart(canvas);
        const part = area ? cutOut(canvas, area) : await cutByHand(canvas);
        if (part) {
            whole = canvas;
            await usePart(part);
        }
    }));
    find('[data-do="cut"]').addEventListener('click', deed(async () => {
        const icon = settings.replyAlertIcon;
        const canvas = whole ?? await canvasOf(await (await fetch(icon.startsWith('data:') || icon.startsWith('/') ? icon : `/${icon}`)).blob());
        const part = await cutByHand(canvas);
        part && await usePart(part);
    }));
    const slider = find('input[type="range"]');
    slider.value = settings.replyAlertSize;
    slider.addEventListener('input', () => {
        settings.replyAlertSize = Number(slider.value);
        then();
        show();
    });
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
            cell.dataset.icon = icon;
            drawAlertIcon(cell, icon);
            cell.addEventListener('click', () => {
                // (A picture still on its way there would come over it)
                if (busy) {
                    return;
                }
                whole = null;
                choose(icon);
            });
            return cell;
        }));
        find('.stqa_alert_icons').append(head, grid);
    };
    section('기본 아이콘', ['', ...ST_ICONS.slice(1)]);
    for (const { value, label } of ICON_SETS) {
        value === 'basic' || section(label, SET_KEYS.map(key => `set:${value}:${key}`));
    }
    show();
    await new Popup(root, POPUP_TYPE.TEXT, '', { okButton: '완료', allowVerticalScrolling: true }).show();
}
