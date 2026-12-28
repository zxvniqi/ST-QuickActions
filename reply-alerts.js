// The notices shown lately, gathered behind an icon over the input bar: with a phone's browser in
// the background one is gone by the time one comes back. Replies that failed are told apart: with
// the character and chat, when and why, and a red ! on the icon until looked at. Kept on this
// device, the last few. A reply whose page was closed or loaded anew while it was being written is told of
// too: a note is left in the tab as a reply is asked for, and found there when the page starts again.
import { MODULE, getSettings, isOn } from './settings.js';
import { hasNothing, isRetry } from './empty-reply.js';
import { picture } from './icons.js';

const KEY = 'stqa_reply_alerts';
const WAITING_KEY = 'stqa_reply_waiting';
const DAY_MS = 24 * 60 * 60 * 1000;
// The same failure again within this long (tried again and again): one line, counted
const SAME_MS = 10 * 60 * 1000;
// After the generation ends: ST puts the reply in the chat first
const SETTLE_MS = 800;
const MAX_DETAIL = 1500;
const NOTICE_READ_MS = 60;
const WATCHED = Object.freeze(['normal', 'regenerate', 'swipe', 'continue']);
const GENERATE = /\/api\/(backends\/[^/]+\/generate|novelai\/generate|horde\/generate)/;
export const ALERT_COUNTS = Object.freeze([5, 10, 20, 30, 50]);
export const ALERT_SIDES = Object.freeze([
    { value: 'auto', label: '위치: 자동' },
    { value: 'left', label: '위치: 왼쪽' },
    { value: 'right', label: '위치: 오른쪽' },
]);

const most = () => (ALERT_COUNTS.includes(Number(getSettings().replyAlertMax)) ? Number(getSettings().replyAlertMax) : 20);

function load() {
    try {
        const kept = JSON.parse(localStorage.getItem(KEY));
        return { list: Array.isArray(kept?.list) ? kept.list : [], unread: Boolean(kept?.unread) };
    } catch {
        return { list: [], unread: false };
    }
}

function store(state) {
    try {
        localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
        // Only this one is not kept
    }
}

/**
 * No more than are to be kept: the oldest go. A run of small notices doesn't push the failed
 * replies out, nor they the notices: each may take half.
 */
function trimmed(list) {
    const kept = [...list];
    while (kept.length > most()) {
        const failures = kept.filter(entry => !entry.kind).length;
        const gone = failures > most() / 2 ? kept.findLastIndex(entry => !entry.kind) : kept.findLastIndex(entry => entry.kind);
        kept.splice(gone < 0 ? kept.length - 1 : gone, 1);
    }
    return kept;
}

/** A notice that was shown put on the list (the same one again: counted). What it is known by, to take it off again. */
function noteNotice(kind, title, text) {
    const state = load();
    const at = Date.now();
    const last = state.list[0];
    const entry = { at, kind, name: title, why: text, times: 1, id: `${at}${Math.random().toString(36).slice(2, 6)}` };
    if (last?.kind === kind && last.name === title && last.why === text && at - last.at < SAME_MS) {
        entry.times = (Number(last.times) || 1) + 1;
        state.list.shift();
    }
    state.list = trimmed([entry, ...state.list]);
    store(state);
    isOpen() && draw();
    return entry.id;
}

/** Whose reply it is, and in which chat. */
function whereNow() {
    const context = SillyTavern.getContext();
    const group = context.groupId ? context.groups?.find(one => String(one.id) === String(context.groupId)) : null;
    return { name: String(group?.name ?? context.name2 ?? ''), chat: String(context.getCurrentChatId() ?? '') };
}

/** A failed reply put on the list. */
export function noteFailure(why, detail = '', where = whereNow(), notices = []) {
    if (!isOn('replyAlerts')) {
        return;
    }
    const state = load();
    // (ST's own notices of this same failure: said once)
    state.list = state.list.filter(entry => !notices.includes(entry.id));
    const entry = { at: Date.now(), ...where, why: String(why), detail: String(detail ?? '').trim().slice(0, MAX_DETAIL), times: 1 };
    const last = state.list.find(one => !one.kind);
    if (last && last.name === entry.name && last.chat === entry.chat && last.why === entry.why && entry.at - last.at < SAME_MS) {
        entry.times = (Number(last.times) || 1) + 1;
        state.list.splice(state.list.indexOf(last), 1);
    }
    // (Whether there were new ones besides this, should it be taken back)
    entry.wasUnread = entry.times > 1 ? Boolean(last.wasUnread) : state.unread;
    state.list = trimmed([entry, ...state.list]);
    // (The list open: seen as it comes)
    state.unread = !isOpen();
    store(state);
    draw();
}

/** Tried again by itself and come after all: what was noted of the tries before is taken off. */
function takeBack(where) {
    const state = load();
    const last = state.list.find(one => !one.kind);
    if (last && last.name === where.name && last.chat === where.chat && Date.now() - last.at < SAME_MS) {
        state.list.splice(state.list.indexOf(last), 1);
        state.unread &&= Boolean(last.wasUnread);
        store(state);
        draw();
    }
}

/* ---------- telling a failed reply ---------- */

// The reply being written: { type, chatId, where, last, mes, asked, why, detail, stopped, broken }
let current = null;
// One that has ended, looked at in a moment
let pending = null;

const STATUS = Object.freeze({
    400: '요청 오류', 401: 'API 키 오류', 402: '요금·잔액 문제', 403: '권한 없음', 404: '모델이나 주소를 찾을 수 없음', 408: '시간 초과', 413: '보낸 내용이 너무 김',
    429: '요청이 너무 많음', 500: 'API 서버 오류', 502: 'API 서버 오류', 503: 'API 서버 과부하', 504: '시간 초과', 524: '시간 초과', 529: 'API 서버 과부하',
});

const SAID = Object.freeze([
    [/overloaded|unavailable/i, 503], [/rate.?limit|too many requests|resource.?exhausted|quota/i, 429], [/timed? ?out|deadline exceeded/i, 504],
    [/api.?key|unauthorized|authentication/i, 401], [/insufficient|billing|credit|payment/i, 402], [/context.?length|too long|maximum context/i, 413], [/bad gateway/i, 502],
]);

/** Why, in a few words, from what an answer says or its status. */
function whyOf(status, text) {
    const said = SAID.find(([pattern]) => pattern.test(text))?.[1] ?? Number(String(text).match(/\b(4\d\d|5\d\d)\b/)?.[1]);
    return STATUS[said] ?? (/failed to fetch|network|load failed|connection|socket/i.test(text) ? '연결이 끊김' : STATUS[status] ?? '답변을 받지 못함');
}

// The page is being left: ST stops the reply on its way out, which is no end of it
let leaving = false;
const STAYED_MS = 4000;

function onLeaving() {
    leaving = true;
    // (Asked whether to leave, and stayed)
    setTimeout(() => {
        leaving = false;
        current || leaveNote(null);
    }, STAYED_MS);
}

function leaveNote(where) {
    if (leaving && !where) {
        return;
    }
    try {
        where ? sessionStorage.setItem(WAITING_KEY, JSON.stringify({ at: Date.now(), ...where })) : sessionStorage.removeItem(WAITING_KEY);
    } catch {
        // Only a page closed meanwhile isn't told of
    }
}

function onStarted(type, _params, dryRun) {
    type ||= 'normal';
    if (dryRun || !WATCHED.includes(type)) {
        return;
    }
    // (The last one is judged before the next takes its place: tried again at once)
    settle();
    if (!isOn('replyAlerts')) {
        current = null;
        return;
    }
    const context = SillyTavern.getContext();
    const last = context.chat.at(-1);
    current = { type, chatId: context.getCurrentChatId(), where: whereNow(), last, mes: last?.mes, swipe: last?.swipe_id ?? 0, swipes: last?.swipes?.length ?? 0, asked: false, retry: false, why: '', detail: '', stopped: false, broken: false, notices: [] };
}

function onEnded() {
    if (!current) {
        return;
    }
    const processor = SillyTavern.getContext().streamingProcessor;
    // (A stream cut off is marked stopped, as one the user stopped is: that one is told apart by its event)
    current.broken = Boolean(processor?.isStopped && !processor.isFinished);
    leaveNote(null);
    clearTimeout(pending?.timer);
    pending = { reply: current, timer: setTimeout(settle, SETTLE_MS) };
    current = null;
}

/** Whether the reply that ended came, told by the chat; noted when it did not. */
function settle() {
    const reply = pending?.reply;
    clearTimeout(pending?.timer);
    pending = null;
    if (!reply || reply.stopped) {
        return;
    }
    const context = SillyTavern.getContext();
    const last = context.chat.at(-1);
    const here = context.getCurrentChatId() === reply.chatId;
    // (A swipe that failed: ST has gone back to the version before)
    const swipe = last?.swipe_id ?? 0;
    const came = Boolean(here && last && !last.is_user && !hasNothing(last, reply.broken)
        && (last !== reply.last || (last.swipes?.length ?? 0) > reply.swipes || swipe > reply.swipe || (swipe === reply.swipe && last.mes !== reply.mes)));
    if (reply.broken) {
        noteFailure(came ? '답변이 중간에 끊김' : reply.why || '연결이 끊김', reply.detail, reply.where, reply.notices);
    } else if (!came && reply.why) {
        noteFailure(reply.why, reply.detail, reply.where, reply.notices);
    } else if (!came && here && reply.asked && reply.type !== 'continue' && !last?.extra?.tool_invocations) {
        noteFailure('빈 답변', '', reply.where);
    } else if (came && reply.retry) {
        takeBack(reply.where);
    }
}

/** `sure`: from the answer itself, over what a notice said. */
function failed(reply, why, detail, sure = true) {
    // (The first thing said is the reason; what follows from it is not)
    if (reply && (!reply.why || (sure && !reply.sure))) {
        reply.sure = sure;
        reply.why = why;
        reply.detail = String(detail ?? '').slice(0, MAX_DETAIL);
    }
}

/** ST's own request for the reply being written: whether it was answered, and what an error says. */
function watchRequests() {
    const original = window.fetch;
    window.fetch = function (input, init) {
        const request = original.apply(this, arguments);
        const reply = current;
        try {
            const url = typeof input === 'string' ? input : String(input?.url ?? '');
            // (Another extension's own request meanwhile is of the kind "quiet")
            if (!reply || !GENERATE.test(url) || (typeof init?.body === 'string' && /"type":"(quiet|impersonate)"/.test(init.body))) {
                return request;
            }
            reply.asked = true;
            reply.retry = isRetry();
            leaveNote(reply.where);
            request.then((response) => {
                if (response.ok && !(response.headers.get('content-type') ?? '').includes('json')) {
                    return;
                }
                response.clone().text().then((text) => {
                    let said = text;
                    try {
                        const data = JSON.parse(text);
                        if (response.ok && !data?.error) {
                            return;
                        }
                        said = String(data?.error?.message ?? data?.message ?? (typeof data?.error === 'string' ? data.error : '') ?? '') || text;
                    } catch {
                        if (response.ok) {
                            return;
                        }
                    }
                    failed(reply, whyOf(response.ok ? 0 : response.status, said), said);
                }).catch(() => response.ok || failed(reply, whyOf(response.status, ''), ''));
            }, error => error?.name === 'AbortError' || failed(reply, '연결이 끊김', error?.message));
        } catch {
            // The request goes on as it was
        }
        return request;
    };
}

const KINDS = Object.freeze(['info', 'success', 'warning', 'error']);

/**
 * Every notice as it is shown (ST's, this extension's and others'), put on the list. An error
 * while a reply is written may be why it fails (one in the middle of a stream is told nowhere else).
 */
function watchNotices() {
    for (const kind of KINDS) {
        const original = toastr[kind];
        toastr[kind] = function (message, title) {
            const reply = current ?? pending?.reply;
            if (reply && kind === 'error') {
                const said = [title, message].filter(one => typeof one === 'string').join(' · ').replace(/<[^>]*>/g, ' ').trim();
                // (Only used when no reply came: another extension's error is no failure of it)
                said && failed(reply, whyOf(0, said), said, false);
            }
            const notice = original.apply(this, arguments);
            const element = notice?.[0] ?? notice;
            if (element instanceof HTMLElement && isOn('replyAlerts')) {
                // (Read a moment later, as it stands on the screen: put in Korean by then)
                setTimeout(() => {
                    const part = name => element.querySelector(`.toast-${name}`)?.innerText.trim().slice(0, 300) ?? '';
                    if (part('title') || part('message')) {
                        const id = noteNotice(kind, part('title'), part('message'));
                        kind === 'error' && reply?.notices.push(id);
                    }
                }, NOTICE_READ_MS);
            }
            return notice;
        };
    }
}

/* ---------- the icon and its list ---------- */

const ROOT_ID = 'stqa_alerts';
const root = () => document.getElementById(ROOT_ID);
const isOpen = () => Boolean(root()?.querySelector('.stqa_alerts_list'));

const pad = number => String(number).padStart(2, '0');
function timeText(at) {
    const date = new Date(at);
    const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
    return date.toDateString() === new Date().toDateString() ? clock : `${date.getMonth() + 1}.${date.getDate()} ${clock}`;
}

function drawList(state) {
    const box = document.createElement('div');
    box.className = 'stqa_alerts_list';
    box.innerHTML = `<div class="stqa_alerts_head"><b>최근 알림</b><small></small><button type="button" data-do="clear" title="모두 지우기">${picture('trash')}</button><button type="button" data-do="close" title="닫기">${picture('close')}</button></div><div class="stqa_alerts_rows"></div>`;
    box.querySelector('small').textContent = state.list.length || '';
    box.querySelector('[data-do="clear"]').hidden = !state.list.length;
    const rows = box.querySelector('.stqa_alerts_rows');
    for (const entry of state.list) {
        const row = document.createElement('div');
        row.className = `stqa_alerts_row stqa_alerts_${entry.kind ?? 'failure'}`;
        row.innerHTML = '<div><i></i><strong></strong><time></time></div><span></span><small></small><pre hidden></pre>';
        // (A notice without a title of its own: what it says goes there)
        row.querySelector('strong').textContent = entry.name || (entry.kind ? entry.why : '이름 없음');
        row.querySelector('time').textContent = timeText(entry.at);
        const often = entry.times > 1 ? `${entry.times}번` : '';
        row.querySelector('span').textContent = [entry.kind ? '' : '답변 실패', entry.kind && !entry.name ? '' : entry.why, often].filter(Boolean).join(' · ');
        row.querySelector('small').textContent = entry.chat ?? '';
        const detail = row.querySelector('pre');
        detail.textContent = entry.detail ?? '';
        if (entry.detail) {
            row.classList.add('stqa_alerts_more');
            row.addEventListener('click', () => {
                // (Text being selected in it to copy is no tap)
                if (!String(getSelection())) {
                    detail.hidden = !detail.hidden;
                }
            });
        }
        rows.append(row);
    }
    state.list.length || (rows.textContent = '없음');
    return box;
}

/** Which edge the icon stands at (the one the buttons under the last reply leave free, unless chosen), and whether they are to make room there. */
function side() {
    const { replyAlertSide, footerSwipePos, footerSwipeLook, messageTopPos } = getSettings();
    const swipes = isOn('footerSwipe');
    // (Those two looks take the whole line)
    const whole = swipes && ['page', 'wide'].includes(footerSwipeLook);
    const taken = edge => whole || (swipes && footerSwipePos === edge) || (isOn('messageTop') && messageTopPos === edge);
    const at = replyAlertSide === 'left' || replyAlertSide === 'right' ? replyAlertSide : taken('right') && !taken('left') ? 'left' : 'right';
    // (Both in the middle, side by side: they reach far to each side)
    const middle = swipes && isOn('messageTop') && footerSwipePos === 'center' && messageTopPos === 'center';
    return { at, room: taken(at) || middle };
}

function draw(open = isOpen()) {
    const place = root();
    if (!place) {
        return;
    }
    const state = load();
    if (open && state.unread) {
        state.unread = false;
        store(state);
    }
    const { at, room } = side();
    place.classList.toggle('stqa_alerts_left', at === 'left');
    document.body.classList.toggle('stqa_alerts_room_left', room && at === 'left');
    document.body.classList.toggle('stqa_alerts_room_right', room && at === 'right');
    const top = place.querySelector('.stqa_alerts_rows')?.scrollTop ?? 0;
    const button = place.querySelector('.stqa_alerts_icon');
    button.classList.toggle('stqa_alerts_new', state.unread);
    button.setAttribute('aria-expanded', String(open));
    place.querySelector('.stqa_alerts_list')?.remove();
    if (open) {
        place.append(drawList(state));
        place.querySelector('.stqa_alerts_rows').scrollTop = top;
    }
}

function onOutside(event) {
    isOpen() && !root().contains(event.target) && draw(false);
}

export function applyReplyAlerts() {
    const form = document.getElementById('send_form');
    if (!isOn('replyAlerts') || !form) {
        root()?.remove();
        document.body.classList.remove('stqa_alerts_room_left', 'stqa_alerts_room_right');
        return;
    }
    if (!root()) {
        // (No height of its own: it stands over the chat's lower edge, nothing moves for it)
        const place = document.createElement('div');
        place.id = ROOT_ID;
        place.innerHTML = `<button type="button" class="stqa_alerts_icon" title="최근 알림">${picture('bell')}<b>!</b></button>`;
        place.addEventListener('click', (event) => {
            const deed = event.target.closest('[data-do]')?.dataset.do;
            if (event.target.closest('.stqa_alerts_icon')) {
                draw(!isOpen());
            } else if (deed === 'clear') {
                store({ list: [], unread: false });
                draw(false);
            } else if (deed === 'close') {
                draw(false);
            }
        });
        form.before(place);
    }
    // (Fewer kept from now on)
    const state = load();
    state.list.length > most() && store({ ...state, list: trimmed(state.list) });
    draw();
}

export function initReplyAlerts() {
    watchRequests();
    watchNotices();
    const { eventSource, eventTypes } = SillyTavern.getContext();
    eventSource.on(eventTypes.GENERATION_STARTED, onStarted);
    // (The stop button: ST tells of the end first, then of the stop)
    eventSource.on(eventTypes.GENERATION_STOPPED, () => [current, pending?.reply].forEach(reply => reply && (reply.stopped = true)));
    eventSource.on(eventTypes.GENERATION_ENDED, onEnded);
    window.addEventListener('beforeunload', onLeaving, true);
    window.addEventListener('pagehide', onLeaving, true);
    document.addEventListener('pointerdown', onOutside, true);
    applyReplyAlerts();
    try {
        const waiting = JSON.parse(sessionStorage.getItem(WAITING_KEY));
        leaveNote(null);
        if (waiting && Date.now() - waiting.at < DAY_MS) {
            noteFailure('답변을 받는 중에 페이지가 닫힘', '', { name: waiting.name, chat: waiting.chat });
        }
    } catch (error) {
        console.warn(`[${MODULE}] The last reply is not known`, error);
    }
}
