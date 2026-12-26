// The texts kept for a QR's input window, on one line under its input box: folders first, a tapped
// folder's texts in their place, and while something is typed the texts it is found in.
// Kept in the settings: qrKeepFolders (names, in order) and qrKeepItems ({ text, folder }; '' is none).
import { getSettings } from './settings.js';
import { escapeHtml } from './util.js';

const MOST_FOUND = 40;
// A text being written grows with its lines, to this many pixels
const MOST_HIGH = 200;

const saveSettings = () => SillyTavern.getContext().saveSettingsDebounced();

/** Asked before anything kept is deleted; the beginning of the text is shown. */
const sure = (title, text) => SillyTavern.getContext().Popup.show.confirm(title,
    `<div class="stqa_qk_sure">${escapeHtml(text)}</div>`, { okButton: '삭제', cancelButton: '취소' });

/** A box as high as its text, whatever line height the theme gives it. */
function fit(box) {
    box.style.setProperty('height', 'auto', 'important');
    box.style.setProperty('height', `${Math.min(box.scrollHeight, MOST_HIGH)}px`, 'important');
}

/** What is being written now: the part after the last comma or line break. */
const lastPart = value => value.split(/,\s*|\n/).at(-1).trim();

function has(text, part) {
    return Boolean(part) && text.toLowerCase().includes(part.toLowerCase());
}

function button(className, onTap, { text = '', icon = '', title = '' } = {}) {
    const element = document.createElement('span');
    element.className = `${className} interactable`;
    element.tabIndex = 0;
    element.setAttribute('role', 'button');
    if (title) {
        element.title = title;
    }
    if (icon) {
        element.innerHTML = `<i class="${icon}"></i>`;
    }
    element.append(text);
    element.addEventListener('click', onTap);
    return element;
}

/** A field of the line's own: what is typed in it stays its own (Enter there does not send the window). */
function field(tag, value, label) {
    const element = document.createElement(tag);
    element.className = 'stqa_qk_field';
    element.value = value;
    element.setAttribute('aria-label', label);
    element.addEventListener('keydown', event => event.key === 'Enter' && event.stopPropagation());
    return element;
}

/** Puts the line under an input window's box; its 보관 button among the window's tools (`tools`), if it has them. */
export function addKeeper(input, tools = null) {
    const settings = getSettings();
    const folders = settings.qrKeepFolders;
    const items = settings.qrKeepItems;
    const root = document.createElement('div');
    root.className = 'stqa_qk';
    root.innerHTML = '<div class="stqa_qk_bar"><div class="stqa_qk_line"></div></div><div class="stqa_qk_edit" hidden></div>';
    const bar = root.querySelector('.stqa_qk_bar');
    const line = root.querySelector('.stqa_qk_line');
    const edit = root.querySelector('.stqa_qk_edit');
    // '' the line | 'edit' adding texts and putting them in order
    let mode = '';
    // The folder open on the line; the one shown while editing ('' for all)
    let open = '';
    let typed = false;
    // The text a folder is picked for while editing
    let moving = null;
    // What is written for a new text, kept while the list is drawn anew
    let fresh = '';
    let shown = '';
    // Closes the kept text open to be changed
    let closeBox = null;

    const written = () => input.value.trim();
    const add = (text, folder) => items.some(item => item.text === text) || items.unshift({ text, folder });

    const found = () => {
        const whole = written();
        const part = lastPart(input.value);
        return items.filter(({ text }) => text !== whole && (has(text, whole) || has(text, part))).slice(0, MOST_FOUND);
    };

    /** A kept text into the box: in place of what is being typed (after a comma, of that part only). */
    const put = (text) => {
        const before = typed && !has(text, written()) ? input.value.match(/^[\s\S]*(?:,\s*|\n)/)?.[0] ?? '' : '';
        input.value = before + text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        typed = false;
        draw();
    };

    const chip = ({ text }) => {
        const element = button('stqa_qk_text', () => put(text));
        const part = typed ? [written(), lastPart(input.value)].find(one => has(text, one)) : '';
        const at = part ? text.toLowerCase().indexOf(part.toLowerCase()) : -1;
        if (at < 0) {
            element.textContent = text;
        } else {
            const mark = document.createElement('b');
            mark.textContent = text.slice(at, at + part.length);
            element.append(text.slice(0, at), mark, text.slice(at + part.length));
        }
        return element;
    };

    /** The name of a new folder, asked on the line itself. */
    const askFolder = (then) => {
        const name = field('input', '', '폴더 이름');
        name.placeholder = '폴더 이름';
        let done = false;
        const finish = () => {
            if (done) {
                return;
            }
            done = true;
            const value = name.value.trim();
            if (!value) {
                draw();
                return;
            }
            folders.includes(value) || folders.push(value);
            saveSettings();
            then(value);
        };
        name.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && !event.isComposing) {
                event.preventDefault();
                finish();
            }
        });
        name.addEventListener('blur', finish);
        line.replaceChildren(name);
        name.focus();
    };

    const chooseFolder = (then) => {
        const asked = document.createElement('b');
        asked.textContent = '옮길 폴더';
        line.replaceChildren(asked, ...['', ...folders].filter(folder => folder !== moving.folder).map(folder => button('stqa_qk_folder', () => then(folder), { text: folder || '폴더 없음' })),
            button('stqa_qk_new', () => askFolder(then), { text: '새 폴더', icon: 'fa-solid fa-plus' }));
    };

    const drawLine = () => {
        const seeking = typed && written();
        if (moving) {
            chooseFolder((folder) => {
                moving.folder = folder;
                moving = null;
                saveSettings();
                draw();
            });
        } else if (mode === 'edit') {
            const tab = (folder, name) => {
                const element = button('stqa_qk_folder', () => {
                    open = element.dataset.folder;
                    draw();
                }, { text: name });
                element.dataset.folder = folder;
                element.classList.toggle('stqa_active', folder === open);
                return element;
            };
            line.replaceChildren(tab('', '전체'), ...folders.map(folder => tab(folder, folder)), button('stqa_qk_new', () => askFolder((folder) => {
                open = folder;
                draw();
            }), { text: '폴더', icon: 'fa-solid fa-plus' }));
        } else if (seeking) {
            line.replaceChildren(...found().map(chip));
        } else if (open) {
            line.replaceChildren(button('stqa_qk_folder stqa_qk_back', () => {
                open = '';
                draw();
            }, { text: open, icon: 'fa-solid fa-chevron-left', title: '폴더 목록으로' }), ...items.filter(item => item.folder === open).map(chip));
        } else {
            line.replaceChildren(...folders.map(folder => button('stqa_qk_folder', () => {
                open = folder;
                typed = false;
                draw();
            }, { text: folder })), ...items.filter(item => !item.folder).map(chip));
        }
        // Another list on the line: from its start
        const now = JSON.stringify([mode, Boolean(moving), mode === 'edit' || open, seeking && input.value]);
        if (now !== shown) {
            shown = now;
            line.scrollLeft = 0;
        }
    };

    function duplicate() {
        const item = items.find(entry => entry.text === fresh.trim());
        if (!item) return false;
        edit.querySelector('.stqa_duplicate')?.remove();
        const panel = document.createElement('div');
        panel.className = 'stqa_summary stqa_duplicate';
        panel.textContent = `‘${item.folder || '폴더 없음'}’에 같은 글이 있습니다.`;
        const view = () => {
            open = item.folder;
            fresh = '';
            draw();
            const row = [...edit.querySelectorAll('.stqa_qk_kept')].find(el => el.textContent === item.text);
            row?.scrollIntoView({ block: 'nearest' });
            row?.click();
        };
        panel.append(button('menu_button', view, { text: '기존 글 보기' }));
        if (open && item.folder !== open) panel.append(button('menu_button', () => {
            item.folder = open;
            saveSettings();
            view();
        }, { text: `${open} 폴더로 이동` }));
        edit.querySelector('.stqa_qk_fresh').after(panel);
        return true;
    }

    const drawEdit = () => {
        closeBox = null;
        edit.hidden = mode !== 'edit';
        edit.replaceChildren();
        if (edit.hidden) {
            return;
        }
        if (open) {
            const head = document.createElement('div');
            head.className = 'stqa_qk_row stqa_qk_head';
            const name = field('input', open, '폴더 이름');
            name.addEventListener('keydown', event => event.key === 'Enter' && !event.isComposing && name.blur());
            name.addEventListener('blur', () => {
                const value = name.value.trim();
                if (!value || folders.includes(value) || !folders.includes(open)) {
                    if (value !== open) toastr.info(value ? '이미 쓰는 폴더 이름입니다.' : '폴더 이름을 입력하세요.', '편의성 모음');
                    name.value = open;
                    return;
                }
                folders[folders.indexOf(open)] = value;
                items.forEach(item => item.folder === open && (item.folder = value));
                open = value;
                const current = line.querySelector('.stqa_active');
                if (current) current.textContent = current.dataset.folder = value;
                edit.querySelectorAll('.stqa_qk_of').forEach(of => (of.textContent = value));
                saveSettings();
            });
            head.append(name, button('stqa_qk_icon', async () => {
                if (!await sure('폴더 삭제', `‘${open}’ 폴더를 삭제할까요? 보관한 글은 ‘폴더 없음’으로 옮겨집니다.`)) {
                    return;
                }
                // (Its texts stay, in no folder)
                folders.splice(folders.indexOf(open), 1);
                items.forEach(item => item.folder === open && (item.folder = ''));
                open = '';
                saveSettings();
                draw();
            }, { icon: 'fa-solid fa-trash-can', title: '폴더 삭제 (안의 글은 남음)' }));
            edit.append(head);
        }
        // A new one: a text as it is, its line breaks too, into the folder shown (or none)
        const row = document.createElement('div');
        row.className = 'stqa_qk_row stqa_qk_fresh';
        const text = field('textarea', fresh, '새 글');
        text.placeholder = '새 글';
        text.rows = 1;
        text.addEventListener('input', () => {
            fresh = text.value;
            edit.querySelector('.stqa_duplicate')?.remove();
            fit(text);
        });
        row.append(text, button('stqa_qk_icon', () => {
            if (!fresh.trim()) {
                text.focus();
                return;
            }
            if (duplicate()) return;
            add(fresh.trim(), open);
            fresh = '';
            saveSettings();
            draw();
            edit.querySelector('.stqa_qk_fresh textarea').focus();
        }, { icon: 'fa-solid fa-plus', title: '보관함에 추가' }));
        edit.append(row);
        fit(text);
        const list = document.createElement('div');
        list.className = 'stqa_qk_list';
        list.append(...items.filter(item => !open || item.folder === open).map((item) => {
            const row = document.createElement('div');
            row.className = 'stqa_qk_row';
            // Its first two lines; a tap opens all of it, to be read and changed
            const text = button('stqa_qk_kept', () => {
                const box = field('textarea', item.text, '보관한 글');
                box.rows = 1;
                box.addEventListener('input', () => {
                    fit(box);
                    if (box.value.trim()) {
                        item.text = box.value.trim();
                        saveSettings();
                    }
                });
                const close = () => {
                    if (closeBox !== close) {
                        return;
                    }
                    closeBox = null;
                    row.classList.remove('stqa_qk_open');
                    text.firstElementChild.textContent = item.text;
                    box.replaceWith(text);
                };
                closeBox = close;
                box.addEventListener('blur', close);
                box.addEventListener('keydown', (event) => {
                    // (Escape closes the text, not the window)
                    if (event.key === 'Escape') {
                        event.preventDefault();
                        event.stopPropagation();
                        close();
                    }
                });
                row.classList.add('stqa_qk_open');
                text.replaceWith(box);
                fit(box);
                box.focus();
                row.scrollIntoView({ block: 'nearest' });
            });
            const lines = document.createElement('span');
            lines.textContent = item.text;
            text.append(lines);
            const of = button('stqa_qk_of', () => {
                moving = moving === item ? null : item;
                draw();
            }, { text: item.folder || '폴더 없음', title: '다른 폴더로 옮기기' });
            // (No folders made: nothing about them)
            of.hidden = !folders.length;
            row.append(text, of, button('stqa_qk_icon', async () => {
                if (!await sure('보관한 글 삭제', item.text)) {
                    return;
                }
                items.splice(items.indexOf(item), 1);
                moving = null;
                saveSettings();
                draw();
            }, { icon: 'fa-solid fa-trash-can', title: '삭제' }),
            // In the bin's place while the text is open: done (any tap outside the text closes it, see below)
            button('stqa_qk_icon stqa_qk_done stqa_active', () => {}, { icon: 'fa-solid fa-check', title: '편집 완료' }));
            return row;
        }));
        edit.append(list);
    };

    const keepButton = button(tools ? 'stqa_qr_btn' : 'stqa_qk_icon', async () => {
        const text = written();
        const at = items.findIndex(item => item.text === text);
        if (!text) {
            return;
        }
        if (at >= 0) {
            if (!await sure('보관한 글 삭제', text)) {
                return;
            }
            items.splice(at, 1);
        } else {
            // (Into the folder open on the line; none is asked for)
            add(text, open);
        }
        saveSettings();
        typed = false;
        draw();
    }, { icon: 'fa-regular fa-bookmark', title: '보관함에 저장' });
    const editButton = button('stqa_qk_icon', () => {
        // (Done with a new text written but not put in yet: it goes in)
        if (mode === 'edit' && fresh.trim()) {
            if (duplicate()) return;
            add(fresh.trim(), open);
            fresh = '';
            saveSettings();
        }
        mode = mode === 'edit' ? '' : 'edit';
        moving = null;
        typed = false;
        draw();
    }, { icon: 'fa-solid fa-pen', title: '보관한 글 정리' });
    tools ? tools.append(keepButton) : bar.append(keepButton);
    bar.append(editButton);

    const draw = () => {
        const at = edit.querySelector('.stqa_qk_list')?.scrollTop ?? 0;
        folders.includes(open) || (open = '');
        const text = written();
        const kept = items.some(item => item.text === text);
        keepButton.title = kept ? '보관함에서 삭제' : '보관함에 저장';
        editButton.title = mode === 'edit' ? '편집 완료' : '보관한 글 정리';
        keepButton.hidden = !tools && mode === 'edit';
        keepButton.classList.toggle('stqa_qk_off', !text);
        keepButton.classList.toggle('stqa_active', kept);
        keepButton.firstElementChild.className = `${kept ? 'fa-solid' : 'fa-regular'} fa-bookmark`;
        editButton.classList.toggle('stqa_active', mode === 'edit');
        editButton.firstElementChild.className = `fa-solid ${mode === 'edit' ? 'fa-check' : 'fa-pen'}`;
        drawLine();
        drawEdit();
        const list = edit.querySelector('.stqa_qk_list');
        list && (list.scrollTop = at);
    };

    // A tap on the line leaves the box being typed in as it is (the phone's keyboard neither shuts nor opens)
    root.addEventListener('mousedown', event => event.target.closest('.stqa_qk_field') || event.preventDefault());
    keepButton.addEventListener('mousedown', event => event.preventDefault());
    // A tap anywhere but in the open text closes it, and then does what it does
    root.addEventListener('click', event => event.target.closest('.stqa_qk_field') || closeBox?.(), true);
    input.addEventListener('input', () => {
        typed = true;
        mode === 'edit' || draw();
    });
    draw();
    input.after(root);
}
