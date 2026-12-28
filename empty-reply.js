// A reply that came back with nothing at all (an API error, an empty answer): deleted, generated
// again, or both, as chosen, with a notice. Only when there is truly nothing: no text, no
// reasoning, no picture or file. Generated again up to the number of times set (never endlessly,
// for an API that keeps failing).
import { MODULE, getSettings, isOn } from './settings.js';
import { isGenerating } from './util.js';
import { withoutTrash } from './message-trash.js';

const TITLE = '편의성 모음';
// Generations that leave a reply in the chat
const WATCHED = ['normal', 'regenerate', 'swipe'];
// After the generation ends: ST saves and draws the reply first
const SETTLE_MS = 400;
export const MAX_RETRIES = 10;

/** What happens to an empty reply. */
export const EMPTY_REPLY_MODES = Object.freeze([
    { value: 'delete', label: '지우기만' },
    { value: 'retry', label: '다시 생성만' },
    { value: 'both', label: '지우고 다시 생성' },
]);

/** The mode chosen (before there was one: generating again was set by a count above 0). */
export function emptyReplyMode() {
    const settings = getSettings();
    return EMPTY_REPLY_MODES.some(mode => mode.value === settings.emptyReplyMode)
        ? settings.emptyReplyMode
        : (Number(settings.emptyReplyRetries) > 0 ? 'both' : 'delete');
}

/** Whether an empty reply is deleted (not when only generating again). */
export const deletesEmpty = () => emptyReplyMode() !== 'retry';

/** How many times an empty reply is generated again (0: never). */
export function retryLimit() {
    if (emptyReplyMode() === 'delete') {
        return 0;
    }
    const count = Math.floor(Number(getSettings().emptyReplyRetries));
    return Number.isFinite(count) ? Math.min(MAX_RETRIES, Math.max(0, count)) : 0;
}

/**
 * The notice for an empty reply. `again`: what is done again ('다시 생성' / 'QR을 다시 실행');
 * `next`: the try about to start (0: none), `tries`: the tries made before this one.
 */
export function tellEmpty(again, next, tries) {
    const limit = retryLimit();
    const deleted = deletesEmpty();
    if (next) {
        toastr.info(`빈 답변${deleted ? '을 지우고' : '이라'} ${again}합니다. (${next}/${limit})`, TITLE);
    } else if (limit && tries) {
        toastr.warning(`${deleted ? '빈 답변을 지웠습니다. ' : ''}${again.startsWith('QR') ? 'QR을 ' : ''}${limit}번 ${again.replace(/^QR을 /, '')}했지만 답변이 비어 있습니다. 재시도를 멈췄습니다.`, TITLE);
    } else if (deleted) {
        toastr.info('빈 답변을 지웠습니다.', TITLE);
    }
}
// The generation being watched: { type, chatId, last, tokens, stopped, attempt }
let watch = null;
// A retry asked for here: which one, and when (a generation starting soon after is it)
let retrying = null;
// (A slow server may take a while to start it)
const RETRY_START_MS = 30000;
let emptyRun = { count: 0, at: 0 };
// (An API that times out may take over a minute to come back empty)
const EMPTY_RUN_MS = 5 * 60000;

/** Whether the reply being written is one asked for again here. */
export const isRetry = () => (watch?.attempt ?? 0) > 0;

function onStarted(type, _params, dryRun) {
    type ||= 'normal';
    if (dryRun || !WATCHED.includes(type)) {
        return;
    }
    // A new reply on the way: what was waiting for the last one is over
    rendering = 0;
    afterRendering = null;
    const context = SillyTavern.getContext();
    watch = { type, chatId: context.getCurrentChatId(), last: context.chat.at(-1), tokens: false, stopped: false, attempt: retrying && Date.now() - retrying.at < RETRY_START_MS ? retrying.attempt : 0 };
    retrying = null;
}

/** Nothing at all in the message: no text, reasoning, picture or file. */
export function hasNothing(message, streamFailed = false) {
    const text = String(message.mes ?? '');
    // '...' is what ST shows while waiting for a streamed reply; left there when the stream failed
    const blank = !text.trim() || (text === '...' && streamFailed);
    const extra = message.extra ?? {};
    const attached = ['reasoning', 'image', 'inline_image', 'file', 'files', 'media', 'tool_invocations']
        .some(key => (Array.isArray(extra[key]) ? extra[key].length : String(extra[key] ?? '').trim()));
    return blank && !attached;
}

async function check(current, streamFailed) {
    const context = SillyTavern.getContext();
    const { chat } = context;
    const id = chat.length - 1;
    const message = chat[id];
    if (current.stopped || context.getCurrentChatId() !== current.chatId || !message || message.is_user || message.is_system) {
        return;
    }
    // Only the reply this generation made (a new message, or the new swipe of the same one)
    if (message === current.last && current.type !== 'swipe') {
        return;
    }
    if (!hasNothing(message, streamFailed)) {
        emptyRun = { count: 0, at: 0 };
        return;
    }
    // Empty replies in a row (a real reply, or a minute without one, starts it over): a second
    // stop for retries, should one ever not be told apart from a new generation
    emptyRun = { count: Date.now() - emptyRun.at < EMPTY_RUN_MS ? emptyRun.count + 1 : 1, at: Date.now() };
    const swipes = Array.isArray(message.swipes) ? message.swipes.length : 0;
    const limit = retryLimit();
    const next = current.attempt + 1;
    const deleted = deletesEmpty();
    // A whole message deleted in a group is not made again: nothing here makes the same member
    // answer anew without sending what is typed in the input bar (said as deleted only)
    const groupOnly = deleted && swipes <= 1 && Boolean(context.groupId);
    const retry = next <= limit && emptyRun.count <= limit && !groupOnly;
    // A whole message made again: ST's regenerate takes the last reply away itself (taken away
    // first, the message before it would go in its place)
    // (Not in a group: there its regenerate takes nothing away and starts a new round)
    const remade = deleted && retry && swipes <= 1 && !context.groupId;
    const shown = message.swipe_id ?? swipes - 1;
    // A new swipe that failed before it got its place among the swipes: there is none at its
    // number to delete (ST refuses the number, and takes the swipe back itself)
    if (deleted && swipes > 1 && !(shown >= 0 && shown < swipes)) {
        return;
    }
    if (deleted && !remade) {
        await withoutTrash(() => (swipes > 1
            ? context.deleteMessage(id, shown, false)
            : context.deleteMessage(id, undefined, false, false)));
    }
    tellEmpty('다시 생성', retry ? next : 0, !groupOnly && (current.attempt || emptyRun.count > 1));
    if (!retry) {
        return;
    }
    retrying = { attempt: next, at: Date.now() };
    // Kept (only generating again), or deleted as one swipe of several: a new swipe on the
    // message, as ST's own swipe makes it; a deleted message: a new reply in its place
    if (!remade && (!deleted || chat.at(-1) === message)) {
        // As from a slash command (as the ‹ › buttons do): works with ST's arrows hidden or off too
        const to = context.swipe?.to;
        typeof to === 'function'
            ? await to(null, 'right', { source: 'slash_command', message })
            : document.querySelector('#chat .last_mes .swipe_right')?.click();
    } else if (remade && chat.at(-1) === message) {
        // 'regenerate' leaves what is typed in the input bar alone. The empty reply it takes away
        // stays out of the trash (only until then: the user's own deletions while it writes go there)
        const { eventSource, eventTypes } = context;
        await withoutTrash(() => new Promise((resolve) => {
            const done = () => {
                clearTimeout(timer);
                eventSource.removeListener(eventTypes.MESSAGE_DELETED, done);
                resolve();
            };
            const timer = setTimeout(done, 10000);
            eventSource.on(eventTypes.MESSAGE_DELETED, done);
            context.generate('regenerate').catch(error => console.error(`[${MODULE}] Generating again failed`, error)).finally(done);
        }));
    }
}

// The API said its answer was empty (Google: "Candidate text empty"): ST shows the error and
// makes no message, so there is nothing in the chat to find. Seen in the answer itself.
const GENERATE_URL = '/api/backends/chat-completions/generate';
const EMPTY_ERROR = /candidate text empty|\bempty (response|reply|answer|output|completion|candidate)|\b(response|reply|answer|output|completion|candidate)s? (text )?(is |was |were |came back )?empty\b/i;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Errors after which the reply is generated again, each switched on by its own setting: the
 * answer came empty (on unless switched off), and errors that often pass by themselves (off
 * unless switched on). Told by what the error says, or by the answer's status. `rest`: a wait
 * before trying again.
 */
const ERROR_KINDS = Object.freeze([
    { key: 'emptyRetryEmpty', label: '빈 답변', on: value => value !== false, status: [], text: EMPTY_ERROR },
    { key: 'emptyRetryRate', label: '요청 많음 오류', on: value => value === true, status: [429], text: /\b429\b|rate.?limit|too many requests|resource.?exhausted|quota/i, rest: 5000 },
    { key: 'emptyRetryOverload', label: '과부하 오류', on: value => value === true, status: [503, 529], text: /\b(503|529)\b|overloaded|service unavailable|temporarily unavailable/i },
    { key: 'emptyRetryTimeout', label: '시간 초과', on: value => value === true, status: [408, 504, 524], text: /\b(408|504|524)\b|timed? ?out|deadline exceeded/i },
]);

/** The chips of the settings window: [setting, icon, name]. */
export const EMPTY_RETRY_KINDS = Object.freeze([
    ['emptyRetryEmpty', 'fa-comment-slash', '빈 답변 오류'],
    ['emptyRetryOverload', 'fa-server', '과부하 (503·529)'],
    ['emptyRetryTimeout', 'fa-hourglass-end', '시간 초과'],
    ['emptyRetryRate', 'fa-gauge-high', '요청 많음 (429)'],
]);

/** Whether a chip is on (the empty answer's: unless switched off; the others: only when switched on). */
export const retryKindOn = key => ERROR_KINDS.find(kind => kind.key === key)?.on(getSettings()[key]) === true;

function kindOf(status, message) {
    return ERROR_KINDS.find(kind => kind.on(getSettings()[kind.key]) && (kind.status.includes(status) || kind.text.test(message)));
}

function watchEmptyErrors() {
    const original = window.fetch;
    if (typeof original !== 'function' || original.stqaEmptyWatch) {
        return;
    }
    const watched = async function (input, init) {
        const response = await original.apply(this, arguments);
        try {
            const current = watch;
            const url = typeof input === 'string' ? input : String(input?.url ?? '');
            // Only the request of the generation watched (its kind is in what is sent, wherever another extension may have put it)
            if (current && isOn('emptyReplyDelete') && url.includes(GENERATE_URL)
                && typeof init?.body === 'string' && init.body.includes(`"type":"${current.type}"`)
                && (!response.ok || (response.headers.get('content-type') ?? '').includes('json'))) {
                response.clone().text()
                    .then((text) => {
                        // An answer that went well has no error in it; one that failed says why (or only its status does)
                        let message = text.slice(0, 500);
                        try {
                            const data = JSON.parse(text);
                            if (response.ok && !data?.error) {
                                return;
                            }
                            // (Said somewhere deeper, as a proxy passes it on: the answer's own text is kept)
                            message = String(data?.error?.message ?? data?.message ?? (typeof data?.error === 'string' ? data.error : '') ?? '') || message;
                        } catch {
                            if (response.ok) {
                                return;
                            }
                        }
                        const kind = kindOf(response.ok ? 0 : response.status, message);
                        if (kind) {
                            // (The check at the generation's end leaves this one alone)
                            current.emptyError = true;
                            return onEmptyError(current, kind);
                        }
                    })
                    .catch(error => console.error(`[${MODULE}] Empty error check failed`, error));
            }
        } catch {
            // The answer goes on to ST as it is
        }
        return response;
    };
    watched.stqaEmptyWatch = true;
    window.fetch = watched;
}

async function onEmptyError(current, kind) {
    // ST shows its error and lets go of the generation first
    for (const until = Date.now() + 10000; isGenerating() && Date.now() < until;) {
        await sleep(100);
    }
    await sleep(SETTLE_MS);
    const context = SillyTavern.getContext();
    // (ST ends the generation on an error as well, so the watch may be over already)
    if ((watch && watch !== current) || isGenerating() || current.stopped || context.getCurrentChatId() !== current.chatId) {
        return;
    }
    watch = null;
    const last = context.chat.at(-1);
    // A message was left after all (a swipe's empty place): handled as any empty reply
    if (last && !last.is_user && !last.is_system && (last !== current.last || current.type === 'swipe') && hasNothing(last, true)) {
        await check(current, true);
        return;
    }
    // Generated again only where it makes a new reply and nothing else: after the user's message
    // (ST's regenerate would take a reply of the character's away), or as a new swipe
    const swipe = current.type === 'swipe' && last === current.last && !last?.is_user;
    if (context.groupId || (!swipe && !last?.is_user)) {
        return;
    }
    emptyRun = { count: Date.now() - emptyRun.at < EMPTY_RUN_MS ? emptyRun.count + 1 : 1, at: Date.now() };
    const limit = retryLimit();
    const next = current.attempt + 1;
    if (next > limit || emptyRun.count > limit) {
        limit && (current.attempt || emptyRun.count > 1) && toastr.warning(`${limit}번 다시 시도했지만 ${kind.key === 'emptyRetryEmpty' ? '답변이 비어 있습니다' : '답변을 생성하지 못했습니다'}. 재시도를 멈췄습니다.`, TITLE);
        return;
    }
    toastr.info(`${kind.label}${kind.key === 'emptyRetryEmpty' ? '이라' : '라'} 다시 생성합니다. (${next}/${limit})`, TITLE);
    if (kind.rest) {
        // (Too many requests: asked again at once, it would only be turned away again)
        await sleep(kind.rest);
        const now = SillyTavern.getContext();
        // (Switched off meanwhile: no more tries)
        if (isGenerating() || !isOn('emptyReplyDelete') || !kind.on(getSettings()[kind.key]) || now.getCurrentChatId() !== current.chatId || now.chat.at(-1) !== last) {
            return;
        }
    }
    if (swipe) {
        // ST takes the failed swipe back a moment after the error (it shakes the message first):
        // a new one asked for before that would be written over the reply shown before
        for (const until = Date.now() + 5000; context.swipe?.state?.() !== idleSwipe && Date.now() < until;) {
            await sleep(100);
        }
        await sleep(150);
        const now = SillyTavern.getContext();
        if (isGenerating() || now.getCurrentChatId() !== current.chatId || now.chat.at(-1) !== last) {
            return;
        }
    }
    retrying = { attempt: next, at: Date.now() };
    if (swipe) {
        const to = context.swipe?.to;
        typeof to === 'function'
            ? await to(null, 'right', { source: 'slash_command', message: last })
            : document.querySelector('#chat .last_mes .swipe_right')?.click();
    } else {
        // (After the user's message, ST's regenerate makes a new reply and leaves the input bar alone)
        context.generate('regenerate').catch(error => console.error(`[${MODULE}] Generating again failed`, error));
    }
}

function onEnded() {
    const current = watch;
    if (!current) {
        return;
    }
    // A stream that failed before its first word leaves ST's '...' placeholder
    const processor = SillyTavern.getContext().streamingProcessor;
    const streamFailed = Boolean(processor && processor.isStopped && !processor.isFinished && !processor.result && !current.tokens);
    const run = () => {
        // Another generation followed (tool calls, another extension): that one is checked instead
        if (watch !== current || isGenerating()) {
            return;
        }
        if (current.emptyError) {
            return;
        }
        watch = null;
        if (isOn('emptyReplyDelete')) {
            check(current, streamFailed).catch(error => console.error(`[${MODULE}] Empty reply check failed`, error));
        }
    };
    setTimeout(() => {
        // Other extensions still handling the reply (translating, summarizing...): after them, but
        // not forever (one that never says it is done would stop the checks for good)
        if (rendering) {
            afterRendering = run;
            setTimeout(() => {
                if (afterRendering === run) {
                    afterRendering = null;
                    rendering = 0;
                    run();
                }
            }, RENDER_WAIT_MS);
        } else {
            run();
        }
    }, SETTLE_MS);
}

// ST tells extensions about a reply (received, then rendered), waiting for each in turn. The
// reply is deleted only once all of them are done with it, never under one still using it.
let rendering = 0;
let afterRendering = null;
const RENDER_WAIT_MS = 10000;

function onReceived() {
    rendering++;
}

function onRendered() {
    rendering = Math.max(0, rendering - 1);
    if (!rendering && afterRendering) {
        const run = afterRendering;
        afterRendering = null;
        // Outside ST's own round of telling extensions, which waits for each
        setTimeout(run, 0);
    }
}

// ST's swipe state while no swipe is under way (read as the page starts)
let idleSwipe;

export function initEmptyReply() {
    const { eventSource, eventTypes } = SillyTavern.getContext();
    idleSwipe = SillyTavern.getContext().swipe?.state?.();
    watchEmptyErrors();
    eventSource.on(eventTypes.GENERATION_STARTED, (...args) => {
        // First to hear of a reply, last to hear it was drawn (extensions loaded after this one too)
        eventSource.makeFirst(eventTypes.MESSAGE_RECEIVED, onReceived);
        eventSource.makeLast(eventTypes.CHARACTER_MESSAGE_RENDERED, onRendered);
        onStarted(...args);
    });
    eventSource.on(eventTypes.STREAM_TOKEN_RECEIVED, () => watch && (watch.tokens = true));
    eventSource.on(eventTypes.GENERATION_STOPPED, () => watch && (watch.stopped = true));
    eventSource.on(eventTypes.GENERATION_ENDED, onEnded);
    // Another chat: nothing of the last one carries over
    eventSource.on(eventTypes.CHAT_CHANGED, () => {
        watch = null;
        retrying = null;
        rendering = 0;
        afterRendering = null;
        emptyRun = { count: 0, at: 0 };
    });
}
