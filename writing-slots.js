import { getSettings, isOn } from './settings.js';
import { atStartScreen, isGenerating } from './util.js';

const ctx = () => SillyTavern.getContext();
const title = '편의성 모음';
const key = 'stqa_shared_prompt';

function publish() {
    const settings = getSettings();
    const value = isOn('sharedPrompts') && !settings.sharedPaused
        ? settings.sharedItems.filter(item => item.enabled).map(item => item.text).join('\n\n')
        : '';
    if (value) ctx().setExtensionPrompt(key, value, 0, 0);
    else delete ctx().extensionPrompts[key];
}

function currentNote() {
    const meta = ctx().chatMetadata;
    return { text: meta.note_prompt ?? '', depth: meta.note_depth ?? 4, interval: meta.note_interval ?? 1 };
}

function loadNote(item) {
    const fields = ['prompt', 'depth', 'interval'].map(name => document.getElementById('extension_floating_' + name));
    if (fields.some(field => !field)) throw Error('Missing note controls');
    [item.text, item.depth, item.interval].forEach((value, index) => {
        fields[index].value = value;
        fields[index].dispatchEvent(new Event('input', { bubbles: true }));
    });
}

export async function openWritingSlots(notes) {
    const { Popup, POPUP_TYPE, POPUP_RESULT, chatMetadata, getCurrentChatId } = ctx();
    const id = getCurrentChatId();
    if (notes && (atStartScreen() || !id)) return toastr.info('채팅을 먼저 열어 주세요.', title);
    const settings = getSettings();
    const original = notes ? chatMetadata.stqa_notes : settings.sharedItems;
    const before = currentNote();
    const items = structuredClone(original ?? []);
    let paused = settings.sharedPaused;
    let selected = -1;
    const root = document.createElement('div');
    root.className = 'stqa_slots';
    root.innerHTML = `<h3>${notes ? '이 채팅의 작가노트' : '공통 프롬프트'}</h3>
        <div class="stqa_tools"><button class="menu_button"></button><button class="menu_button"><i class="fa-solid fa-plus"></i> 추가</button></div>
        <div class="stqa_items"></div><small></small>`;
    const [pause, add] = root.querySelectorAll('button');
    const list = root.querySelector('.stqa_items');
    const status = root.querySelector('small');
    const keyName = notes ? 'noteSlots' : 'sharedPrompts';
    function draw() {
        pause.textContent = notes ? '현재 노트 저장' : paused ? '전체 다시 켜기' : '전체 잠시 끄기';
        list.replaceChildren();
        pause.disabled = !notes && !items.length && !paused;
        if (!items.length) list.textContent = notes ? '현재 노트를 저장하거나 새 슬롯을 추가하세요.' : '추가한 문구를 눌러 켜세요.';
        items.forEach((item, i) => {
            const row = document.createElement('div');
            row.className = 'stqa_tools';
            row.innerHTML = '<button class="menu_button stqa_slot_pick"></button><button class="menu_button fa-solid fa-arrow-up" title="위로"></button><button class="menu_button fa-solid fa-pen" title="편집"></button><button class="menu_button fa-solid fa-trash" title="제거"></button>';
            const [pick, up, edit, remove] = row.children;
            pick.textContent = item.name;
            pick.title = item.text;
            pick.setAttribute('aria-pressed', String(notes ? selected === i : item.enabled));
            pick.onclick = () => {
                if (notes) selected = selected === i ? -1 : i;
                else item.enabled = !item.enabled;
                draw();
            };
            up.disabled = !i;
            up.onclick = () => {
                const chosen = items[selected];
                items.splice(i - 1, 0, items.splice(i, 1)[0]);
                selected = items.indexOf(chosen);
                draw();
            };
            edit.onclick = () => editor(i, item);
            remove.onclick = () => {
                const chosen = items[selected];
                items.splice(i, 1);
                selected = items.indexOf(chosen);
                draw();
            };
            list.append(row);
        });
        status.textContent = notes ? selected < 0 ? '슬롯을 누르면 적용할 내용을 미리 봅니다.' :
            '깊이 ' + items[selected].depth + ' · 주기 ' + items[selected].interval + '\n' + items[selected].text :
            paused ? '모든 채팅에서 일시 중지' : '모든 채팅 · ' + items.filter(item => item.enabled).length + '개 사용\n' + items.filter(item => item.enabled).map(item => item.text).join('\n\n');
    }
    async function editor(i, item) {
        const form = document.createElement('div');
        form.className = 'stqa_slots';
        form.innerHTML = '<input class="text_pole" placeholder="이름" maxlength="80"><textarea class="text_pole" rows="7" placeholder="내용"></textarea>' +
            (notes ? '<div class="stqa_tools">깊이<input type="number" min="0" class="text_pole">주기<input type="number" min="0" class="text_pole"></div>' : '');
        const [name, depth, interval] = form.querySelectorAll('input');
        const text = form.querySelector('textarea');
        name.value = item.name || '';
        text.value = item.text;
        if (notes) {
            depth.value = item.depth;
            interval.value = item.interval;
        }
        const popup = new Popup(form, POPUP_TYPE.CONFIRM, '', { okButton: '목록에 반영', cancelButton: '취소',
            onClosing: popup => {
                if (popup.result !== POPUP_RESULT.AFFIRMATIVE) return true;
                if (name.value.trim() && text.value.trim() && (!notes || [depth, interval].every(f => Number.isInteger(f.valueAsNumber) && f.valueAsNumber >= 0))) return true;
                toastr.warning('이름과 내용, 숫자를 확인해 주세요.', title);
                return false;
            } });
        if (await popup.show() !== POPUP_RESULT.AFFIRMATIVE) return;
        items[i] = { name: name.value.trim(), text: text.value,
            ...(notes ? { depth: depth.valueAsNumber, interval: interval.valueAsNumber } : { enabled: item.enabled ?? false }) };
        draw();
    }
    pause.onclick = () => {
        if (notes) return editor(items.length, before);
        paused = !paused;
        draw();
    };
    add.onclick = () => editor(items.length, { text: '', depth: 4, interval: 1 });
    draw();
    const popup = new Popup(root, POPUP_TYPE.CONFIRM, '', { okButton: '적용', cancelButton: '취소' });
    if (await popup.show() !== POPUP_RESULT.AFFIRMATIVE || !isOn(keyName)) return;
    if (!notes) {
        settings.sharedItems = items;
        settings.sharedPaused = paused;
        publish();
        ctx().saveSettingsDebounced();
        mountButtons(true);
        return;
    }
    if (isGenerating() || id !== ctx().getCurrentChatId() || ctx().chatMetadata !== chatMetadata ||
        JSON.stringify(currentNote()) !== JSON.stringify(before)) return toastr.warning('채팅이나 노트가 바뀌었습니다. 다시 열어 주세요.', title);
    const chosen = items[selected];
    if (chosen && before.text && !items.some(item => item.text === before.text && item.depth === before.depth && item.interval === before.interval)) {
        items.push({ ...before, name: '전환 전 노트' });
    }
    if (chosen) loadNote(chosen);
    chatMetadata.stqa_notes = items;
    await ctx().saveMetadata();
    mountButtons(true);
}

function mountButtons(refresh = false) {
    const targets = [
        ['sharedPrompts', 'completion_prompt_manager_list', '공통 프롬프트'],
        ['noteSlots', 'extension_floating_prompt', '작가노트 슬롯'],
    ];
    for (const [key, id, label] of targets) {
        const target = document.getElementById(id);
        const old = document.getElementById('stqa_' + key);
        if (!target || !isOn(key) || (old && refresh !== true)) continue;
        const bar = document.createElement('div');
        bar.id = 'stqa_' + key;
        bar.className = 'stqa_write_button';
        const notes = key === 'noteSlots';
        const button = document.createElement('button');
        button.type = 'button';
        button.innerHTML = notes ? '<i class="fa-solid fa-layer-group"></i> 슬롯' : '<i class="fa-solid fa-layer-group"></i> 공통 프롬프트';
        button.title = label + ' 관리';
        button.onclick = () => openWritingSlots(notes).catch(() => toastr.error('창을 열지 못했습니다.', title));
        bar.append(button);
        const settings = getSettings();
        const items = notes ? ctx().chatMetadata?.stqa_notes ?? [] : settings.sharedItems;
        const metadata = ctx().chatMetadata;
        for (const item of items) {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.textContent = item.name;
            chip.title = item.text;
            const active = notes ? Object.entries(currentNote()).every(([k, v]) => item[k] === v) : item.enabled && !settings.sharedPaused;
            chip.setAttribute('aria-pressed', String(active));
            chip.onclick = async () => {
                if (!isOn(key)) return;
                if (!notes) {
                    if (settings.sharedPaused) return button.click();
                    item.enabled = !item.enabled;
                    publish();
                    ctx().saveSettingsDebounced();
                } else {
                    if (isGenerating() || metadata !== ctx().chatMetadata || atStartScreen() || !ctx().getCurrentChatId()) return;
                    const before = currentNote();
                    if (before.text && !items.some(slot => Object.entries(before).every(([k, v]) => slot[k] === v))) {
                        items.push({ ...before, name: '전환 전 노트' });
                    }
                    loadNote(item);
                    await ctx().saveMetadata();
                }
                mountButtons(true);
            };
            bar.append(chip);
        }
        if (old) old.replaceWith(bar);
        else target.before(bar);
    }
}

let cleanup;
export function applyWritingSlots() {
    cleanup?.();
    publish();
    const { eventSource, eventTypes } = ctx();
    document.querySelectorAll('.stqa_write_button').forEach(button => button.remove());
    if (!isOn('sharedPrompts') && !isOn('noteSlots')) return;
    mountButtons();
    const observer = new MutationObserver(mountButtons);
    const manager = document.getElementById('completion_prompt_manager');
    if (manager && isOn('sharedPrompts')) observer.observe(manager, { childList: true, subtree: true });
    const refresh = () => mountButtons(true);
    eventSource.on(eventTypes.CHAT_CHANGED, refresh);
    eventSource.on(eventTypes.APP_READY, refresh);
    if (isOn('sharedPrompts')) {
        eventSource.on(eventTypes.CHAT_CHANGED, publish);
        eventSource.on(eventTypes.GENERATION_STARTED, publish);
    }
    cleanup = () => {
        observer.disconnect();
        eventSource.removeListener(eventTypes.CHAT_CHANGED, refresh);
        eventSource.removeListener(eventTypes.APP_READY, refresh);
        eventSource.removeListener(eventTypes.CHAT_CHANGED, publish);
        eventSource.removeListener(eventTypes.GENERATION_STARTED, publish);
        cleanup = null;
    };
}
