import { isOn } from './settings.js';
import { atStartScreen, isGenerating } from './util.js';

const title = '편의성 모음';
const backups = new Map();
const ctx = () => SillyTavern.getContext();

function scripts(type) {
    return window.TavernHelper.getScriptTrees({ type }).flatMap(node => node.type === 'folder' ? node.scripts : [node]);
}

export async function openRunner() {
    const api = window.TavernHelper;
    if (!api?.getScriptTrees || !api?.updateScriptTreesWith) return toastr.warning('JS 러너의 스크립트 관리 API가 필요합니다.', title);
    const { Popup, POPUP_TYPE, POPUP_RESULT, characterId, characters } = ctx();
    const avatar = characters[characterId]?.avatar;
    const root = document.createElement('div');
    root.className = 'stqa_slots';
    root.innerHTML = '<h3>JS 러너 스크립트 교체</h3><div class="stqa_tools"><select class="text_pole"><option value="global">전역</option></select><input class="text_pole" type="search" placeholder="이름 찾기"></div><div class="stqa_items"></div>';
    const typeMenu = root.querySelector('select');
    if (avatar && !atStartScreen() && !ctx().groupId) typeMenu.add(new Option('이 캐릭터', 'character'));
    const search = root.querySelector('input');
    const list = root.querySelector('.stqa_items');
    const valid = type => isOn('runnerReplace') && (type === 'global' || (!ctx().groupId && ctx().characters[ctx().characterId]?.avatar === avatar));
    function draw() {
        const type = typeMenu.value;
        list.replaceChildren();
        if (!valid(type)) return;
        for (const item of scripts(type)) {
            if (!item.name.toLowerCase().includes(search.value.toLowerCase())) continue;
            const key = JSON.stringify([type, type === 'global' ? '' : avatar, item.id]);
            const row = document.createElement('div');
            row.className = 'stqa_tools';
            row.innerHTML = '<span></span><button class="menu_button">교체</button><button class="menu_button">복구</button>';
            const [name, replace, restore] = row.children;
            name.textContent = item.name;
            const backup = backups.get(key);
            restore.hidden = !backup;
            restore.disabled = !backup || backup.after !== item.content;
            restore.onclick = () => compare(backup.before, true);
            replace.onclick = () => {
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = '.js,.json';
                input.onchange = async () => {
                    const file = input.files[0];
                    if (!file) return;
                    try {
                        if (file.size > 2000000) throw Error();
                        const raw = await file.text();
                        const content = /\.json$/i.test(file.name) ? JSON.parse(raw).content : raw;
                        if (typeof content !== 'string' || !content.trim()) throw Error();
                        await compare(content, false);
                    } catch {
                        toastr.error('단일 스크립트 JSON 또는 JS 파일을 확인해 주세요.', title);
                    }
                };
                input.click();
            };
            async function compare(content, revert) {
                if (content === item.content) return toastr.info('같은 코드입니다.', title);
                const card = document.createElement('div');
                card.className = 'stqa_slots';
                card.innerHTML = '<h3></h3>현재 코드<textarea readonly rows="5" class="text_pole"></textarea>변경 후<textarea readonly rows="5" class="text_pole"></textarea><small>코드만 바꿉니다. 활성 스크립트는 즉시 실행될 수 있습니다. 복구본은 새로고침 전까지 유지됩니다.</small>';
                card.querySelector('h3').textContent = typeMenu.selectedOptions[0].text + ' · ' + item.name;
                card.querySelector('textarea').value = item.content;
                card.querySelectorAll('textarea')[1].value = content;
                if (await new Popup(card, POPUP_TYPE.CONFIRM, '', { okButton: revert ? '복구' : '교체', cancelButton: '취소' }).show() !== POPUP_RESULT.AFFIRMATIVE) return;
                if (isGenerating() || !valid(type)) return toastr.warning('현재 상태에서는 변경할 수 없습니다.', title);
                try {
                    await api.updateScriptTreesWith(trees => {
                        const matches = trees.flatMap(node => node.type === 'folder' ? node.scripts : [node]).filter(s => s.id === item.id);
                        if (matches.length !== 1 || matches[0].content !== item.content) throw Error();
                        matches[0].content = content;
                        return trees;
                    }, { type });
                    if (!valid(type) || scripts(type).find(s => s.id === item.id)?.content !== content) throw Error();
                    if (revert) backups.delete(key);
                    else backups.set(key, { before: item.content, after: content });
                    draw();
                } catch {
                    toastr.error('스크립트가 바뀌었거나 반영을 확인할 수 없습니다. 다시 열어 주세요.', title);
                }
            }
            list.append(row);
        }
        if (!list.children.length) list.textContent = '해당 스크립트가 없습니다.';
    }
    search.oninput = typeMenu.onchange = draw;
    draw();
    await new Popup(root, POPUP_TYPE.TEXT, '', { okButton: '닫기' }).show();
}
