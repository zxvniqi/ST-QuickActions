import { isOn } from './settings.js';
import { atStartScreen, isGenerating } from './util.js';

let dispose;
const title = '편의성 모음';
const ctx = () => SillyTavern.getContext();
const valid = () => !atStartScreen() && !ctx().groupId && ctx().characterId != null && !!ctx().getCurrentChatId();
const key = 'stqa_chat_photo';

async function thumbnail(file) {
    if (!/^image\/(jpeg|webp|png|gif)$/.test(file.type) || file.size > 20 * 1024 * 1024) throw Error();
    const image = await createImageBitmap(file);
    try {
        const factor = Math.min(1, 768 / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * factor));
        canvas.height = Math.max(1, Math.round(image.height * factor));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL('image/webp', 0.84);
        if (data.length > 600000) throw Error();
        return data;
    } finally {
        image.close();
    }
}

export function applyChatPhoto() {
    if (dispose && isOn('chatPhoto')) return;
    dispose?.();
    if (!isOn('chatPhoto')) return;
    const container = document.getElementById('chat');
    const { eventSource, eventTypes } = ctx();
    let pending = false;
    let observer;
    function paint() {
        const photo = valid() && ctx().chatMetadata[key];
        container.style.removeProperty('--stqa-photo');
        container.classList.remove('stqa_photo');
        if (typeof photo === 'string' && /^data:image\/(webp|png);base64,[A-Za-z0-9+/=]+$/.test(photo)) {
            container.style.setProperty('--stqa-photo', 'url("' + photo + '")');
            container.classList.add('stqa_photo');
        }
    }
    function reset() {
        observer?.disconnect();
        document.querySelectorAll('.stqa_photo_bar').forEach(bar => {
            bar.closest('.zoomed_avatar')?.style.removeProperty('--stqa-photo');
            bar.closest('.zoomed_avatar')?.classList.remove('stqa_custom_zoom');
            bar.remove();
        });
    }
    function onAvatar(event) {
        if (!event.target.closest('#chat .mes[is_user="false"] .avatar') || !valid()) return;
        const metadata = ctx().chatMetadata;
        const id = ctx().getCurrentChatId();
        const same = () => valid() && ctx().chatMetadata === metadata && ctx().getCurrentChatId() === id && isOn('chatPhoto');
        observer?.disconnect();
        observer = new MutationObserver(records => {
            const zoom = records.flatMap(r => [...r.addedNodes]).find(n => n.matches?.('.zoomed_avatar'));
            if (!zoom || !same()) return;
            observer.disconnect();
            const bar = document.createElement('div');
            bar.className = 'stqa_photo_bar';
            bar.innerHTML = '<button type="button" title="이 채팅의 사진 선택" aria-label="이 채팅의 사진 선택"><i class="fa-solid fa-image"></i></button><button type="button" title="채팅 사진 삭제 · 원본으로 복원" aria-label="채팅 사진 삭제 · 원본으로 복원"><i class="fa-solid fa-rotate-left"></i></button>';
            const [choose, clear] = bar.children;
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/png,image/jpeg,image/webp,image/gif';
            function refresh() {
                clear.hidden = !metadata[key];
                zoom.style.setProperty('--stqa-photo', container.style.getPropertyValue('--stqa-photo'));
                zoom.classList.toggle('stqa_custom_zoom', container.classList.contains('stqa_photo'));
            }
            async function change(value, undo = false) {
                if (!same() || pending || isGenerating()) return toastr.warning('채팅과 생성 상태를 확인해 주세요.', title);
                pending = true;
                const before = metadata[key];
                if (value) metadata[key] = value;
                else delete metadata[key];
                paint();
                refresh();
                try {
                    await ctx().saveMetadata();
                    if (same() && !undo) toastr.info('이 채팅의 사진 변경 · 누르면 되돌립니다.', title, {
                        onclick: () => { if (metadata[key] === value) change(before, true); },
                    });
                } finally {
                    pending = false;
                }
            }
            choose.onclick = () => input.click();
            clear.onclick = () => change(undefined);
            input.onchange = async () => {
                if (!input.files.length) return;
                try { await change(await thumbnail(input.files[0])); }
                catch { toastr.error('사진을 적용하지 못했습니다. 다른 이미지를 선택하세요.', title); }
                input.value = '';
            };
            for (const type of ['click', 'touchend', 'mousedown']) bar.addEventListener(type, e => e.stopPropagation());
            zoom.append(bar);
            refresh();
        });
        observer.observe(document.body, { childList: true });
        // ST appends the image in this click. Closing an existing image appends nothing.
        const current = observer;
        setTimeout(() => current.disconnect(), 250);
    }
    function sync() {
        reset();
        paint();
    }
    paint();
    document.addEventListener('click', onAvatar, true);
    eventSource.on(eventTypes.CHAT_CHANGED, sync);
    dispose = () => {
        reset();
        document.removeEventListener('click', onAvatar, true);
        eventSource.removeListener(eventTypes.CHAT_CHANGED, sync);
        container.classList.remove('stqa_photo');
        container.style.removeProperty('--stqa-photo');
        dispose = null;
    };
}
