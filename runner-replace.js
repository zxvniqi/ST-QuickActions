import { isOn } from './settings.js';
import { isGenerating } from './util.js';

const title = '편의성 모음';
const backups = new Map();
const ctx = () => SillyTavern.getContext();
const selector = '[data-type="script"][data-script-id]';
const flatten = trees => trees.flatMap(node => node.type === 'folder' ? node.scripts : [node]);
let cleanup;

function scopeOf(row) {
    return row.closest('[data-container-type="global"], [data-container-type="character"], [data-container-type="preset"]')?.dataset.containerType;
}

function owner(type) {
    const context = ctx();
    if (type === 'global') return 'global';
    if (type === 'preset') return document.getElementById('settings_preset_openai')?.selectedOptions[0]?.textContent;
    if (type === 'character' && !context.groupId) return context.characters[context.characterId]?.avatar;
}

function start(row, restore) {
    const api = window.TavernHelper;
    if (!api?.getScriptTrees || !api?.updateScriptTreesWith) return toastr.warning('JS 러너의 스크립트 관리 API가 필요합니다.', title);
    const type = scopeOf(row);
    const source = owner(type);
    const id = row.dataset.scriptId;
    const read = () => flatten(api.getScriptTrees({ type })).find(s => s.id === id);
    const item = source && read();
    if (!item) return toastr.warning('현재 스크립트를 다시 확인해 주세요.', title);
    const key = JSON.stringify([type, source, id]);
    const backup = backups.get(key);
    const { Popup, POPUP_TYPE, POPUP_RESULT } = ctx();
    async function compare(content) {
        if (content === item.content) return toastr.info('같은 코드입니다.', title);
        const card = document.createElement('div');
        card.className = 'stqa_slots';
        card.innerHTML = '<h3></h3>현재 코드<textarea readonly rows="5" class="text_pole"></textarea>변경 후<textarea readonly rows="5" class="text_pole"></textarea><small>코드만 바꿉니다. 활성 스크립트는 즉시 실행될 수 있습니다. 복구본은 새로고침 전까지 유지됩니다.</small>';
        card.querySelector('h3').textContent = ({ global: '전역', character: '캐릭터', preset: '프롬프트' })[type] + ' · ' + item.name;
        card.querySelector('textarea').value = item.content;
        card.querySelectorAll('textarea')[1].value = content;
        const popup = new Popup(card, POPUP_TYPE.CONFIRM, '', { okButton: restore ? '복구' : '교체', cancelButton: '취소' });
        if (await popup.show() !== POPUP_RESULT.AFFIRMATIVE) return;
        if (isGenerating() || !isOn('runnerReplace') || owner(type) !== source || !row.isConnected ||
            scopeOf(row) !== type || row.dataset.scriptId !== id) return toastr.warning('대상이 바뀌었습니다. 다시 열어 주세요.', title);
        try {
            await api.updateScriptTreesWith(trees => {
                const matches = flatten(trees).filter(s => s.id === id);
                if (matches.length !== 1 || matches[0].content !== item.content) throw Error();
                matches[0].content = content;
                return trees;
            }, { type });
            if (owner(type) !== source || read()?.content !== content) throw Error();
            if (restore) backups.delete(key);
            else backups.set(key, { before: item.content, after: content });
            refreshRow(row);
            toastr.info(restore ? '직전 코드로 복구했습니다.' : '코드를 교체했습니다.', title);
        } catch {
            toastr.error('스크립트가 바뀌었거나 반영을 확인할 수 없습니다.', title);
        }
    }
    if (restore) {
        if (!backup || backup.after !== item.content) return toastr.warning('교체 후 코드가 바뀌었습니다.', title);
        return compare(backup.before);
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.js,.json';
    input.onchange = async () => {
        const file = input.files[0];
        if (!file) return;
        try {
            if (file.size > 2000000) throw Error();
            const raw = await file.text();
            const code = /\.json$/i.test(file.name) ? JSON.parse(raw).content : raw;
            if (typeof code !== 'string' || !code.trim()) throw Error();
            await compare(code);
        } catch {
            toastr.error('단일 스크립트 JSON 또는 JS 파일을 확인해 주세요.', title);
        }
    };
    input.click();
}

function refreshRow(row) {
    const type = scopeOf(row);
    const anchor = row.querySelector('[icon="fa-file-export"]');
    if (!anchor || !type) return;
    const key = JSON.stringify([type, owner(type), row.dataset.scriptId]);
    let tools = row.querySelector('.stqa_runner_tools');
    if (!tools) {
        tools = document.createElement('span');
        tools.className = 'stqa_runner_tools';
        for (const restore of [false, true]) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'menu_button fa-solid ' + (restore ? 'fa-rotate-left' : 'fa-file-import');
            button.title = restore ? '직전 코드 복구' : '스크립트 교체';
            button.setAttribute('aria-label', button.title);
            button.onclick = e => {
                e.stopPropagation();
                start(row, restore);
            };
            tools.append(button);
        }
        anchor.after(tools);
    }
    tools.lastChild.hidden = !backups.has(key);
}

export function applyRunnerReplace() {
    if (cleanup && isOn('runnerReplace')) return;
    cleanup?.();
    if (!isOn('runnerReplace')) return;
    const { eventSource, eventTypes } = ctx();
    let host;
    const observer = new MutationObserver(records => {
        const rows = new Set();
        for (const record of records) {
            if (record.type === 'attributes' && record.target.matches(selector)) rows.add(record.target);
            for (const node of record.addedNodes) {
                if (node.nodeType !== 1 || node.classList.contains('stqa_runner_tools')) continue;
                const row = node.closest(selector);
                if (row) rows.add(row);
                node.querySelectorAll(selector).forEach(child => rows.add(child));
            }
        }
        rows.forEach(refreshRow);
    });
    function attach() {
        const target = document.getElementById('tavern_helper');
        if (!target || host === target) return;
        observer.disconnect();
        host = target;
        host.querySelectorAll(selector).forEach(refreshRow);
        observer.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-script-id'] });
    }
    attach();
    eventSource.on(eventTypes.APP_READY, attach);
    cleanup = () => {
        observer.disconnect();
        eventSource.removeListener(eventTypes.APP_READY, attach);
        host?.querySelectorAll('.stqa_runner_tools').forEach(el => el.remove());
        cleanup = null;
    };
}
