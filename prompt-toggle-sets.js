// Quick switches of a prompt (preset): saved on / off states of its items ("한국어", "짧게", ...),
// shown as chips above the item list. Tap one to switch the items as saved; in edit mode (✎) a
// tap opens its menu: overwrite with the current states, rename, or remove. Kept per preset name.
// A switch can be linked to the open chat (the link icon on its chip, one per chat): entering
// that chat picks the switch's prompt and switches its items as saved.
import { MODULE, getSettings, isOn } from './settings.js';
import { freeName } from './util.js';
import { onlyOwnChanges } from './mutations.js';
import { ownChatDelete } from './message-trash.js';

const PREFIX = 'completion_';
const PRESET_SELECT = '#settings_preset_openai';
const BAR_CLASS = 'stqa_toggle_sets';
const TITLE = '편의성 모음';

let openai = null;
try {
    openai = await import('../../../openai.js');
} catch (error) {
    console.warn(`[${MODULE}] Prompt manager not available; toggle sets are off`, error);
}

// Edit mode: a tap on a chip opens its menu instead of applying it
let editing = false;

const manager = () => openai?.promptManager ?? null;
const presetName = () => document.querySelector(PRESET_SELECT)?.selectedOptions[0]?.textContent.trim() ?? '';

function promptOrder() {
    const pm = manager();
    return pm?.activeCharacter ? pm.getPromptOrderForCharacter(pm.activeCharacter) : [];
}

function setsOf(preset) {
    return getSettings().toggleSets[preset] ?? [];
}

function saveSets(preset, list) {
    const all = getSettings().toggleSets;
    list.length ? (all[preset] = list) : delete all[preset];
    SillyTavern.getContext().saveSettingsDebounced();
}

/** The open chat's key (as its owner and file name), or null. */
function chatKey() {
    const context = SillyTavern.getContext();
    const chat = context.getCurrentChatId();
    if (!chat) {
        return null;
    }
    if (context.groupId) {
        return `g:${context.groupId}:${chat}`;
    }
    const avatar = context.characters[context.characterId]?.avatar;
    return avatar ? `c:${avatar}:${chat}` : null;
}

// Links: { chatKey: { preset, name } } (one switch per chat)
const links = () => (getSettings().toggleLinks ??= {});
const linkedHere = () => links()[chatKey()] ?? null;
const isLinked = (preset, set) => linkedHere()?.preset === preset && linkedHere()?.name === set.name;

/** Links a switch to the open chat, or takes the link away (a chat keeps one). */
function toggleLink(preset, set) {
    const key = chatKey();
    if (!key) {
        toastr.info('열린 채팅이 없습니다.', TITLE);
        return;
    }
    const linked = isLinked(preset, set);
    linked ? delete links()[key] : (links()[key] = { preset, name: set.name });
    SillyTavern.getContext().saveSettingsDebounced();
    drawBar();
    toastr.success(linked ? `'${set.name}' 연결을 끊었습니다.` : `'${set.name}'을(를) 이 채팅에 연결했습니다.`, TITLE);
}

/** Links follow a switch that was renamed, and go with one that was removed. */
function relink(preset, oldName, newName) {
    for (const [key, link] of Object.entries(links())) {
        if (link.preset === preset && link.name === oldName) {
            newName ? (link.name = newName) : delete links()[key];
        }
    }
}

/**
 * How a set has an item: as saved; one added to the prompt since is off (but ST's own places, the
 * chat history and the like, are left as they are).
 */
function stateIn(set, entry) {
    if (entry.identifier in set.states) {
        return set.states[entry.identifier];
    }
    const prompt = manager()?.getPromptById(entry.identifier);
    return prompt && !prompt.marker ? false : entry.enabled;
}

/** A set matches when every item is on / off as it has them (naming none of them: no match). */
function isCurrent(set, order) {
    return order.some(entry => entry.identifier in set.states) && order.every(entry => stateIn(set, entry) === entry.enabled);
}

let countLater = 0;
const COUNT_AFTER_MS = 600;

/**
 * Items switched, shown in ST's own prompt list at once. ST draws that list only after working
 * the whole prompt out (to count its tokens), which with a long chat takes seconds: that is done
 * once, a moment after the last switch.
 */
export function showSwitched(pm) {
    const { prefix = '' } = pm.configuration ?? {};
    const on = new Map(promptOrder().map(entry => [entry.identifier, entry.enabled]));
    for (const row of document.querySelectorAll(`#${CSS.escape(prefix)}prompt_manager_list li[data-pm-identifier]`)) {
        const enabled = on.get(row.dataset.pmIdentifier);
        const toggle = row.querySelector('.prompt-manager-toggle-action');
        if (enabled !== undefined && toggle) {
            toggle.classList.toggle('fa-toggle-on', enabled);
            toggle.classList.toggle('fa-toggle-off', !enabled);
            row.classList.toggle(`${prefix}prompt_manager_prompt_disabled`, !enabled);
        }
    }
    clearTimeout(countLater);
    countLater = setTimeout(() => pm.render(), COUNT_AFTER_MS);
}

async function applySet(set, quiet = false) {
    const pm = manager();
    const counts = pm.tokenHandler?.getCounts?.();
    let changed = false;
    for (const entry of promptOrder()) {
        const state = stateIn(set, entry);
        if (entry.enabled !== state) {
            entry.enabled = state;
            if (counts) {
                counts[entry.identifier] = null;
            }
            changed = true;
        }
    }
    if (!changed) {
        quiet || toastr.info(`이미 '${set.name}' 상태입니다.`, TITLE);
        return false;
    }
    showSwitched(pm);
    drawBar();
    // (Saved as ST saves a switch flipped by hand: a moment later, not waited for)
    Promise.resolve(pm.saveServiceSettings()).catch(() => {});
    quiet || toastr.success(`‘${set.name}’ 조합을 적용했습니다.`, TITLE);
    return true;
}

const currentStates = () => Object.fromEntries(promptOrder().map(entry => [entry.identifier, entry.enabled]));

/** Another prompt picked while a window was open: its items' states are not saved as this one's. */
function samePreset(preset) {
    if (presetName() === preset) {
        return true;
    }
    toastr.warning('그사이 프롬프트가 바뀌어 저장하지 않았습니다.', TITLE);
    return false;
}

/** A name no other switch of the prompt has: a taken one gets (2), and it is told. */
function ownName(wanted, others) {
    const name = freeName(wanted, one => others.some(item => item.name === one));
    name === wanted || toastr.info(`같은 이름이 있어 ‘${name}’ 이름으로 저장했습니다.`, TITLE);
    return name;
}

async function saveCurrent(preset) {
    const { Popup } = SillyTavern.getContext();
    const wanted = String(await Popup.show.input('빠른 전환 추가', '현재 켜 둔 항목의 조합에 이름을 붙여 주세요.', '') || '').trim();
    if (!wanted || !samePreset(preset)) {
        return;
    }
    const sets = setsOf(preset);
    saveSets(preset, [...sets, { name: ownName(wanted, sets), states: currentStates() }]);
    drawBar();
}

/** Edit mode: what to do with one saved switch. */
async function editSet(preset, set) {
    const { Popup, POPUP_TYPE } = SillyTavern.getContext();
    const content = document.createElement('div');
    content.className = 'stqa_set_menu';
    content.innerHTML = `
        <h3></h3>
        <div class="menu_button" data-do="overwrite"><i class="fa-solid fa-floppy-disk"></i><span>현재 조합으로 덮어쓰기</span></div>
        <div class="menu_button" data-do="rename"><i class="fa-solid fa-pen"></i><span>이름 바꾸기</span></div>
        <div class="menu_button stqa_danger" data-do="remove"><i class="fa-solid fa-trash-can"></i><span>삭제</span></div>`;
    content.querySelector('h3').textContent = set.name;
    let action = null;
    const popup = new Popup(content, POPUP_TYPE.TEXT, '', { okButton: '닫기' });
    content.addEventListener('click', (event) => {
        action = event.target.closest('[data-do]')?.dataset.do ?? null;
        if (action) {
            popup.completeAffirmative();
        }
    });
    await popup.show();
    const sets = setsOf(preset);
    if (action === 'overwrite') {
        if (!samePreset(preset)) {
            return;
        }
        set.states = currentStates();
        toastr.success(`'${set.name}'을(를) 지금 상태로 덮어썼습니다.`, TITLE);
    } else if (action === 'rename') {
        const wanted = String(await Popup.show.input('이름 바꾸기', '', set.name) || '').trim();
        if (!wanted || wanted === set.name) {
            return;
        }
        const name = ownName(wanted, sets.filter(item => item !== set));
        relink(preset, set.name, name);
        set.name = name;
    } else if (action === 'remove') {
        // (Gone already, by a second window on the same one: no other goes in its place)
        if (!sets.includes(set)) {
            return;
        }
        sets.splice(sets.indexOf(set), 1);
        relink(preset, set.name, null);
    } else {
        return;
    }
    saveSets(preset, sets);
    drawBar();
}

function chip(className, html, title, onClick) {
    const element = document.createElement('span');
    element.className = `stqa_variant_chip ${className}`;
    element.innerHTML = html;
    element.title = title;
    element.addEventListener('click', (event) => {
        event.stopPropagation();
        Promise.resolve(onClick(event)).catch(error => console.error(`[${MODULE}] Toggle set failed`, error));
    });
    return element;
}

/**
 * The chip bar right above the prompt list. Drawn again only when something it shows changed,
 * so switching prompts doesn't make it jump.
 */
function drawBar() {
    const list = document.getElementById(`${PREFIX}prompt_manager_list`);
    if (!manager() || !list) {
        return;
    }
    const old = list.parentElement.querySelector(`:scope > .${BAR_CLASS}`);
    if (!isOn('toggleSetChips')) {
        old?.remove();
        return;
    }
    const preset = presetName();
    const sets = setsOf(preset);
    const order = promptOrder();
    const signature = JSON.stringify([preset, editing, chatKey(), sets.map(set => [set.name, isCurrent(set, order), isLinked(preset, set)])]);
    if (old && old.dataset.signature === signature && old.nextElementSibling === list) {
        return;
    }
    old?.remove();
    const bar = document.createElement('div');
    bar.dataset.signature = signature;
    bar.className = `${BAR_CLASS} stqa_variant_chips`;
    bar.title = '빠른 전환';
    bar.classList.toggle('stqa_editing', editing);
    for (const set of sets) {
        const element = chip(isCurrent(set, order) ? 'stqa_active' : '', '', editing ? '편집' : '이 상태로 바꾸기', () => (editing ? editSet(preset, set) : applySet(set)));
        element.textContent = set.name;
        // Linked to the open chat or not: entering the chat switches to it
        const linked = isLinked(preset, set);
        const link = document.createElement('i');
        link.className = `fa-solid ${linked ? 'fa-link' : 'fa-link-slash'} stqa_set_link${linked ? ' stqa_linked' : ''}`;
        link.title = linked ? '이 채팅과 연결됨 (누르면 끊기)' : '이 채팅과 연결';
        link.addEventListener('click', (event) => {
            event.stopPropagation();
            toggleLink(preset, set);
        });
        element.append(link);
        bar.append(element);
    }
    bar.append(chip('stqa_variant_add', `<i class="fa-solid fa-plus"></i>${sets.length ? '' : ' 빠른 전환 추가'}`, '지금 상태를 새 빠른 전환으로 저장', () => saveCurrent(preset)));
    if (sets.length) {
        bar.append(chip(`stqa_variant_add${editing ? ' stqa_active' : ''}`, `<i class="fa-solid fa-pen"></i>${editing ? ' 편집 끝내기' : ''}`, '편집: 버튼을 누르면 덮어쓰기·이름 바꾸기·삭제', () => {
            editing = !editing;
            drawBar();
        }));
    }
    list.before(bar);
}

/** The quick switches of the prompt in use, for another place to show: [{ name, current, apply }]. */
export function quickSwitches() {
    if (!isOn('toggleSetChips') || !manager()) {
        return [];
    }
    const order = promptOrder();
    return setsOf(presetName()).map(set => ({ name: set.name, current: isCurrent(set, order), apply: () => applySet(set) }));
}

export function applyToggleSets() {
    drawBar();
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/** The chat just opened has a switch linked: its prompt is picked, then its items are switched. */
// The latest chat's turn: an earlier one still waiting for its prompt stops there
let followTurn = 0;

/** The prompt ST has loaded (not only the one picked in the list), if it can be told. */
const loadedPreset = () => openai?.oai_settings?.preset_settings_openai ?? presetName();

async function followLink() {
    const turn = ++followTurn;
    const key = chatKey();
    const link = key && links()[key];
    if (!link || !isOn('toggleSetChips') || !manager() || SillyTavern.getContext().mainApi !== 'openai') {
        return;
    }
    const select = document.querySelector(PRESET_SELECT);
    const otherPrompt = presetName() !== link.preset;
    if (otherPrompt) {
        const option = [...select?.options ?? []].find(item => item.textContent.trim() === link.preset);
        if (!option) {
            // Told once: a prompt deleted stays gone, and each opening of the chat would say it again
            if (!link.missingTold) {
                link.missingTold = true;
                SillyTavern.getContext().saveSettingsDebounced();
                toastr.warning(`연결된 프롬프트 '${link.preset}'을(를) 찾지 못했습니다.`, TITLE);
            }
            return;
        }
        if (link.missingTold) {
            delete link.missingTold;
            SillyTavern.getContext().saveSettingsDebounced();
        }
        // Picked the way a tap on the list picks it (through jQuery, as ST and the prompt list do)
        const { eventSource, eventTypes } = SillyTavern.getContext();
        const told = new Promise((resolve) => {
            eventTypes.OAI_PRESET_CHANGED_AFTER ? eventSource.once(eventTypes.OAI_PRESET_CHANGED_AFTER, resolve) : resolve();
        });
        $(select).val(option.value).trigger('change');
        // The set is put on that prompt only once ST has it loaded: ST names the new prompt at
        // once and loads its items after (other extensions may take a while), not forever. Loading
        // that failed may have stopped halfway, the name new and the items still the old prompt's
        const applying = openai.getPresetApplicationPromise?.() ?? told;
        const loaded = await Promise.race([Promise.resolve(applying).then(() => true, () => false), wait(15000).then(() => false)]);
        if (!loaded) {
            turn === followTurn && toastr.warning(`연결된 프롬프트 '${link.preset}'을(를) 다 불러오지 못해 빠른 전환을 적용하지 않았습니다.`, TITLE);
            return;
        }
        await wait(100);
    }
    // Another chat was opened meanwhile (that one's link decides), or the prompt never came
    if (turn !== followTurn || chatKey() !== key) {
        return;
    }
    if (loadedPreset() !== link.preset) {
        toastr.warning(`연결된 프롬프트 '${link.preset}'(으)로 바뀌지 않아 빠른 전환을 적용하지 않았습니다.`, TITLE);
        return;
    }
    const set = setsOf(link.preset).find(item => item.name === link.name);
    if (!set) {
        delete links()[key];
        SillyTavern.getContext().saveSettingsDebounced();
        return;
    }
    const switched = await applySet(set, true);
    drawBar();
    // Told only when something was changed for this chat
    if (otherPrompt || switched) {
        toastr.info(`이 채팅에 연결된 '${link.name}'(으)로 전환했습니다.${otherPrompt ? ` (프롬프트: ${link.preset})` : ''}`, TITLE);
    }
}

/** A renamed chat keeps its link; a deleted one's goes. */
function onChatRenamed({ avatarId, groupId, oldFileName, newFileName }) {
    const strip = name => String(name ?? '').replace(/\.jsonl$/, '');
    const prefix = groupId ? `g:${groupId}:` : `c:${avatarId}:`;
    const link = links()[prefix + strip(oldFileName)];
    if (link) {
        delete links()[prefix + strip(oldFileName)];
        links()[prefix + strip(newFileName)] = link;
        SillyTavern.getContext().saveSettingsDebounced();
    }
}

/** A chat this extension deleted (its character known): its link goes. */
export function forgetLinkedChat(avatar, name) {
    const key = `c:${avatar}:${String(name ?? '').replace(/\.jsonl$/, '')}`;
    if (links()[key]) {
        delete links()[key];
        SillyTavern.getContext().saveSettingsDebounced();
    }
}

/** A chat moved to another character keeps its link. */
export function moveLinkedChat(avatar, name, toAvatar, newName) {
    const link = links()[`c:${avatar}:${name}`];
    if (link) {
        links()[`c:${toAvatar}:${newName}`] = link;
        forgetLinkedChat(avatar, name);
    }
}

function onChatDeleted(name) {
    // (This extension's own deletions were handled with their character, which may not be the open one)
    if (ownChatDelete()) {
        return;
    }
    const chat = String(name ?? '').replace(/\.jsonl$/, '');
    // A chat of the open character (or group): another one's chat of the same name keeps its link
    const context = SillyTavern.getContext();
    const avatar = context.characters[context.characterId]?.avatar;
    const prefix = context.groupId ? `g:${context.groupId}:` : avatar ? `c:${avatar}:` : null;
    let changed = false;
    for (const key of Object.keys(links())) {
        if (prefix && key === prefix + chat) {
            delete links()[key];
            changed = true;
        }
    }
    changed && SillyTavern.getContext().saveSettingsDebounced();
}

export function initToggleSets() {
    const root = document.getElementById(`${PREFIX}prompt_manager`);
    if (!openai || !root) {
        return;
    }
    let timer = null;
    // The manager builds itself anew on every change (a toggle switched by hand included). When
    // that took the bar away it is put back at once, before the screen is drawn; otherwise only
    // which chip is lit may have changed, which can wait a moment.
    new MutationObserver((records) => {
        // (Off, with no bar left to take away: nothing to do)
        if (onlyOwnChanges(records) || (!isOn('toggleSetChips') && !root.querySelector(`.${BAR_CLASS}`))) {
            return;
        }
        clearTimeout(timer);
        if (!root.querySelector(`.${BAR_CLASS}`)) {
            drawBar();
        } else {
            timer = setTimeout(drawBar, 50);
        }
    }).observe(root, { childList: true, subtree: true });
    drawBar();
    const { eventSource, eventTypes } = SillyTavern.getContext();
    // After the chat is in place (the prompt manager follows the chat's character)
    let entered = null;
    // The chat last entered: the same one drawn anew (reloaded) is not entered again, so what was
    // switched by hand since stays
    let enteredKey = null;
    eventSource.on(eventTypes.CHAT_CHANGED, () => {
        clearTimeout(entered);
        entered = setTimeout(() => {
            drawBar();
            const key = chatKey();
            const same = key !== null && key === enteredKey;
            enteredKey = key;
            same || followLink().catch(error => console.error(`[${MODULE}] Linked switch failed`, error));
        }, 300);
    });
    eventTypes.CHAT_RENAMED && eventSource.on(eventTypes.CHAT_RENAMED, onChatRenamed);
    eventSource.on(eventTypes.CHAT_DELETED, onChatDeleted);
    eventSource.on(eventTypes.GROUP_CHAT_DELETED, onChatDeleted);
    // A renamed character's chats keep their links (the links go by its picture's file, which is renamed too)
    eventTypes.CHARACTER_RENAMED && eventSource.on(eventTypes.CHARACTER_RENAMED, (from, to) => {
        const old = `c:${from}:`;
        const moved = from && to ? Object.keys(links()).filter(key => key.startsWith(old)) : [];
        for (const key of moved) {
            links()[`c:${to}:${key.slice(old.length)}`] = links()[key];
            delete links()[key];
        }
        moved.length && SillyTavern.getContext().saveSettingsDebounced();
    });
    // A deleted character's chats are gone with it: so are their links
    eventSource.on(eventTypes.CHARACTER_DELETED, (data) => {
        const avatar = data?.character?.avatar;
        const gone = avatar ? Object.keys(links()).filter(key => key.startsWith(`c:${avatar}:`)) : [];
        gone.forEach(key => delete links()[key]);
        gone.length && SillyTavern.getContext().saveSettingsDebounced();
    });
}
