// A select box whose options float over the page right below it (above it when there is more
// room there), instead of the phone's native option popup. Floating, the list takes no room:
// the window around it doesn't grow and shrink as it opens and closes.

/**
 * @param {{ options: { value: string, label: string }[], value: string, onChange: (value: string) => void }} config
 * @returns {HTMLElement}
 */
export function createInlineSelect({ options, value, onChange }) {
    const root = document.createElement('div');
    root.className = 'stqa_select';
    root.innerHTML = `
        <div class="stqa_select_box text_pole" tabindex="0"><span></span><i class="fa-solid fa-chevron-down"></i></div>
        <div class="stqa_select_list" hidden></div>`;
    const box = root.querySelector('.stqa_select_box');
    const label = box.querySelector('span');
    const list = root.querySelector('.stqa_select_list');

    for (const option of options) {
        const item = document.createElement('div');
        item.className = 'stqa_select_item';
        item.dataset.value = option.value;
        item.textContent = option.label;
        list.append(item);
    }

    const select = (next) => {
        value = next;
        label.textContent = options.find(option => option.value === value)?.label ?? '';
        for (const item of list.children) {
            item.classList.toggle('stqa_selected', item.dataset.value === value);
        }
    };
    // A tap outside closes the list; scrolling the page (no click) keeps it open
    const onOutside = (event) => {
        if (!root.contains(event.target)) {
            setOpen(false);
        }
    };
    const setOpen = (open) => {
        list.hidden = !open;
        root.classList.toggle('stqa_open', open);
        if (open) {
            // Opens upward when the room below is short and there is more above. The room is
            // what the scrolling box around it (a popup's content) shows, else the screen.
            const box = root.getBoundingClientRect();
            const height = Math.min(list.scrollHeight, 260);
            let top = 0;
            let bottom = window.innerHeight;
            for (let parent = root.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
                if (/auto|scroll|hidden/.test(getComputedStyle(parent).overflowY)) {
                    const rect = parent.getBoundingClientRect();
                    top = Math.max(top, rect.top);
                    bottom = Math.min(bottom, rect.bottom);
                    break;
                }
            }
            const up = bottom - box.bottom < height + 8 && box.top - top > bottom - box.bottom;
            root.classList.toggle('stqa_up', up);
            // No taller than the room on that side (the box around would cut it off, out of reach)
            const room = (up ? box.top - top : bottom - box.bottom) - 8;
            list.style.maxHeight = `${Math.max(80, Math.min(260, room))}px`;
        }
        open ? document.addEventListener('click', onOutside, true) : document.removeEventListener('click', onOutside, true);
    };

    box.addEventListener('click', () => setOpen(list.hidden));
    // By keyboard, as a select works: Enter or Space opens and closes it, the arrows pick
    box.addEventListener('keydown', (event) => {
        const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setOpen(list.hidden);
        } else if (event.key === 'Escape' && !list.hidden) {
            // Closes the list only, not the window it is in
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
        } else if (step) {
            event.preventDefault();
            const next = options[options.findIndex(option => option.value === value) + step];
            if (next) {
                select(next.value);
                onChange(value);
            }
        }
    });
    list.addEventListener('click', (event) => {
        const item = event.target.closest('.stqa_select_item');
        if (!item) {
            return;
        }
        select(item.dataset.value);
        setOpen(false);
        onChange(value);
    });

    select(value);
    return root;
}
