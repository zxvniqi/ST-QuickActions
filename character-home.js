import { isOn } from './settings.js';
import { atStartScreen } from './util.js';

let cleanup;

export function applyCharacterHome() {
    if (cleanup && isOn('characterHome')) return;
    cleanup?.();
    cleanup = null;
    const chat = document.getElementById('chat');
    const panel = document.getElementById('right-nav-panel');
    const list = document.getElementById('rm_characters_block');
    if (!isOn('characterHome') || !chat || !panel || !list) return;

    // Move the original controls together. ST and third-party handlers keep their node references.
    const anchor = document.createComment('stqa character list');
    list.before(anchor);
    const home = document.createElement('section');
    home.id = 'stqa_home';
    home.innerHTML = `<div class="stqa_home_tabs">
        <button type="button" class="menu_button" aria-pressed="true"><i class="fa-solid fa-address-card"></i> 캐릭터</button>
        <button type="button" class="menu_button" aria-pressed="false"><i class="fa-solid fa-clock-rotate-left"></i> 최근 채팅</button>
        <button type="button" class="menu_button" title="파일에서 캐릭터 불러오기"><i class="fa-solid fa-file-import"></i> 봇 불러오기</button>
    </div>`;
    const [characters, recent, upload] = home.querySelectorAll('button');
    let showRecent = false;
    const restore = () => {
        if (list.parentElement === home) anchor.after(list);
    };
    const sync = () => {
        if (!home.isConnected && !chat.querySelector(':scope > .welcomePanel')) return;
        if (!atStartScreen() || !chat.querySelector(':scope > .welcomePanel')) {
            restore();
            home.remove();
            showRecent = false;
            return;
        }
        if (!home.isConnected) chat.before(home);
        const drawer = panel.classList.contains('openDrawer');
        if (drawer || showRecent) restore();
        else if (list.parentElement !== home) home.append(list);
        characters.setAttribute('aria-pressed', String(!showRecent));
        recent.setAttribute('aria-pressed', String(showRecent));
    };
    characters.onclick = () => {
        showRecent = false;
        if (panel.classList.contains('openDrawer')) document.getElementById('rm_button_characters')?.click();
        sync();
    };
    recent.onclick = () => {
        showRecent = true;
        sync();
    };
    upload.onclick = () => document.getElementById('character_import_button')?.click();

    // Creation forms live in the drawer. Put the list back before ST changes tabs.
    const openDrawer = event => {
        if (!home.contains(event.target)) return;
        if (!event.target.closest('#rm_button_create, #rm_button_group_chats, .group_select')) return;
        restore();
        document.getElementById('rightNavDrawerIcon')?.click();
    };
    home.addEventListener('click', openDrawer, true);
    const observer = new MutationObserver(sync);
    observer.observe(chat, { childList: true });
    observer.observe(panel, { attributes: true, attributeFilter: ['class'] });
    const { eventSource, eventTypes } = SillyTavern.getContext();
    eventSource.on(eventTypes.CHAT_CHANGED, sync);
    sync();
    cleanup = () => {
        eventSource.removeListener(eventTypes.CHAT_CHANGED, sync);
        observer.disconnect();
        restore();
        anchor.remove();
        home.remove();
    };
}
