// Tavern Helper's script list: a script's code replaced from a file (its own import only adds a
// new script). A button beside 내보내기 in a script's ⋯ row, made like Tavern Helper's own buttons.
// Only the code changes: the script's place, name, switch and stored values stay. Undone from the
// notice. Needs Tavern Helper's own script functions; without them the button does nothing but say so.
import { MODULE, isOn } from './settings.js';
import { isGenerating } from './util.js';

const TITLE = '편의성 모음';
const BUTTON_CLASS = 'stqa_runner_replace';
const ROW = '[data-type="script"][data-script-id]';
const SCOPES = Object.freeze({ global: '전역', character: '캐릭터', preset: '프롬프트' });
const ctx = () => SillyTavern.getContext();
const flatten = trees => trees.flatMap(node => (node.type === 'folder' ? node.scripts : [node]));
let cleanup = null;

function scopeOf(row) {
    return row.closest('[data-container-type="global"], [data-container-type="character"], [data-container-type="preset"]')?.dataset.containerType;
}

/** What the scripts of a scope belong to now (so a change is not made to another character's or prompt's). */
function ownerOf(type) {
    const context = ctx();
    if (type === 'global') {
        return 'global';
    }
    if (type === 'preset') {
        return document.getElementById('settings_preset_openai')?.selectedOptions[0]?.textContent;
    }
    return type === 'character' && !context.groupId ? context.characters[context.characterId]?.avatar : undefined;
}

async function replace(row) {
    const api = window.TavernHelper;
    if (!api?.getScriptTrees || !api?.updateScriptTreesWith) {
        toastr.info('이 태번 헬퍼 버전에서는 쓸 수 없습니다.', TITLE);
        return;
    }
    const type = scopeOf(row);
    const owner = ownerOf(type);
    const id = row.dataset.scriptId;
    const read = () => flatten(api.getScriptTrees({ type })).find(script => script.id === id);
    const script = owner && read();
    if (!script) {
        toastr.info('스크립트를 찾지 못했습니다.', TITLE);
        return;
    }
    const file = await new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,.js,application/json,text/javascript';
        input.onchange = () => resolve(input.files[0] ?? null);
        input.oncancel = () => resolve(null);
        input.click();
    });
    if (!file) {
        return;
    }
    let code;
    let name = file.name;
    try {
        if (file.size > 2000000) {
            throw new Error('Too big');
        }
        const raw = await file.text();
        if (/\.json$/i.test(file.name)) {
            const parsed = JSON.parse(raw);
            code = parsed.content;
            name = typeof parsed.name === 'string' && parsed.name ? parsed.name : name;
        } else {
            code = raw;
        }
        if (typeof code !== 'string' || !code.trim()) {
            throw new Error('No code');
        }
    } catch {
        toastr.error('스크립트 파일(.json, .js)이 아닙니다.', TITLE);
        return;
    }
    if (code === script.content) {
        toastr.info('현재 코드와 파일 내용이 같습니다.', TITLE);
        return;
    }
    const { Popup, POPUP_TYPE, POPUP_RESULT } = ctx();
    const card = document.createElement('div');
    card.className = 'stqa_runner_ask';
    card.innerHTML = '<h3>스크립트 교체</h3><div></div><i class="fa-solid fa-arrow-down"></i><div><b></b></div><small></small>';
    card.children[1].textContent = `${SCOPES[type]} · ${script.name}`;
    card.querySelector('b').textContent = name;
    card.querySelector('small').textContent = `${script.content.split('\n').length}줄 → ${code.split('\n').length}줄 · ${script.content.length.toLocaleString()}자 → ${code.length.toLocaleString()}자. 이름과 설정은 유지됩니다.`;
    if (await new Popup(card, POPUP_TYPE.CONFIRM, '', { okButton: '교체', cancelButton: '취소' }).show() !== POPUP_RESULT.AFFIRMATIVE) {
        return;
    }
    /** The code put in, only if the script still holds what it is expected to. */
    const put = async (from, to) => {
        if (isGenerating() || !isOn('runnerReplace') || ownerOf(type) !== owner) {
            toastr.info('스크립트의 적용 대상이 바뀌어 교체를 중단했습니다.', TITLE);
            return false;
        }
        try {
            await api.updateScriptTreesWith((trees) => {
                const found = flatten(trees).filter(one => one.id === id);
                if (found.length !== 1 || found[0].content !== from) {
                    throw new Error('Script changed');
                }
                found[0].content = to;
                return trees;
            }, { type });
            if (read()?.content !== to) {
                throw new Error('Not applied');
            }
            return true;
        } catch (error) {
            console.error(`[${MODULE}] Script replace failed`, error);
            toastr.error('스크립트가 바뀌어 교체하지 못했습니다.', TITLE);
            return false;
        }
    };
    const before = script.content;
    if (await put(before, code)) {
        toastr.success('코드를 교체했습니다. 이 알림을 누르면 되돌립니다.', TITLE, {
            timeOut: 8000,
            onclick: async () => await put(code, before) && toastr.info('되돌렸습니다.', TITLE),
        });
    }
}

/** The button of a script's row: a copy of Tavern Helper's own 내보내기 button, shown and hidden with it. */
function mount(row) {
    const anchor = row.querySelector('[icon="fa-file-export"]');
    if (!anchor || !scopeOf(row)) {
        return;
    }
    let button = row.querySelector(`.${BUTTON_CLASS}`);
    if (!button) {
        button = document.createElement('div');
        button.className = `${anchor.className} ${BUTTON_CLASS}`;
        button.title = '스크립트 교체';
        button.setAttribute('role', 'button');
        button.innerHTML = '<i class="fa-solid fa-file-arrow-up"></i>';
        button.addEventListener('click', (event) => {
            event.stopPropagation();
            replace(row).catch(error => console.error(`[${MODULE}] Script replace failed`, error));
        });
        anchor.after(button);
    }
    button.style.display = anchor.style.display;
    // (Room for one more button: the row would wrap otherwise)
    row.classList.toggle('stqa_runner_open', anchor.style.display !== 'none');
}

export function applyRunnerReplace() {
    if (cleanup && isOn('runnerReplace')) {
        return;
    }
    cleanup?.();
    if (!isOn('runnerReplace')) {
        return;
    }
    const { eventSource, eventTypes } = ctx();
    let host = null;
    const observer = new MutationObserver((records) => {
        const rows = new Set();
        for (const record of records) {
            const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
            const own = target?.closest?.(ROW);
            own && !target.classList.contains(BUTTON_CLASS) && rows.add(own);
            for (const node of record.addedNodes) {
                if (node.nodeType === 1 && !node.classList.contains(BUTTON_CLASS)) {
                    node.matches(ROW) && rows.add(node);
                    node.querySelectorAll(ROW).forEach(row => rows.add(row));
                }
            }
        }
        rows.forEach(mount);
    });
    function attach() {
        const target = document.getElementById('tavern_helper');
        if (!target || host === target) {
            return;
        }
        observer.disconnect();
        host = target;
        host.querySelectorAll(ROW).forEach(mount);
        // (Tavern Helper shows and hides its ⋯ buttons by their style)
        observer.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'data-script-id'] });
    }
    attach();
    eventSource.on(eventTypes.APP_READY, attach);
    cleanup = () => {
        observer.disconnect();
        eventSource.removeListener(eventTypes.APP_READY, attach);
        host?.querySelectorAll(`.${BUTTON_CLASS}`).forEach(button => button.remove());
        host?.querySelectorAll('.stqa_runner_open').forEach(row => row.classList.remove('stqa_runner_open'));
        cleanup = null;
    };
}
