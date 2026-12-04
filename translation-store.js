// Translations kept on the server (in the user's files), so a text translated in one browser is
// read translated in every other one. They are kept by a mark made from the original text (its
// length and a hash), in 16 files by that mark: a new translation rewrites one small file, not
// all of them. A deleted one leaves its mark behind with no text (DELETED), which is how the
// other browsers learn to drop their own copy; a mark the server just doesn't have is never
// taken for deleted (a file lost or restored from a backup is simply filled again).
// A change is written a moment later: the file is read again first and only what this browser
// added or took away is changed in it, so two browsers don't undo each other.
import { MODULE } from './settings.js';

const FILES = 16;
const fileOf = shard => `stqa-translations-${shard.toString(16)}.json`;
const PENDING_KEY = 'stqa_tr_pending';
const WRITE_DELAY_MS = 1500;
const READ_TIMEOUT_MS = 15000;
// In a file in place of a translation: deleted (in some browser)
const DELETED = 0;

// mark → translation, as the server has them (with what waits to be written)
const remote = new Map();
// Marks the server has as deleted
const dead = new Set();
// Files read at the last reading (a file that couldn't be read says nothing about its marks)
const readShards = new Set();
let readAt = 0;

// text → mark (asked for every text on show, each time the lists are drawn)
const marks = new Map();
const MARKS_KEPT = 4000;

/** A text's mark: its length and a 53-bit hash (cyrb53), short enough to keep thousands of. */
export function markOf(text) {
    const known = marks.get(text);
    if (known) {
        return known;
    }
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        h1 = Math.imul(h1 ^ code, 2654435761);
        h2 = Math.imul(h2 ^ code, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    const mark = `${text.length.toString(36)}_${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
    marks.size >= MARKS_KEPT && marks.clear();
    marks.set(text, mark);
    return mark;
}

const shardOf = mark => parseInt(mark.slice(-2), 36) % FILES;

/* ---------- what waits to be written ---------- */

// Translations made here and deletions: kept over a reload ({ add: { mark: translation }, del: [mark] })
function readPending() {
    try {
        const kept = JSON.parse(localStorage.getItem(PENDING_KEY) ?? 'null');
        return { add: { ...(kept?.add ?? {}) }, del: new Set(Array.isArray(kept?.del) ? kept.del : []) };
    } catch {
        return { add: {}, del: new Set() };
    }
}

const pending = readPending();
// What this browser had and the server didn't: offered (not over a deletion made meanwhile).
// Not kept over a reload: the browser has them itself, and offers them again
const offered = new Map();

function keepPending() {
    try {
        Object.keys(pending.add).length || pending.del.size
            ? localStorage.setItem(PENDING_KEY, JSON.stringify({ add: pending.add, del: [...pending.del] }))
            : localStorage.removeItem(PENDING_KEY);
    } catch {
        // No room: written from memory this visit (an older list left there would be stale)
        try {
            localStorage.removeItem(PENDING_KEY);
        } catch {
            // Nothing kept
        }
    }
}

/* ---------- the files ---------- */

/** A file's marks; null when it is not there yet. Throws when it can't be read. */
async function readFile(shard) {
    // (Asked again each time, answered "not changed" by the server when it isn't)
    const response = await fetch(`/user/files/${fileOf(shard)}`, { cache: 'no-cache', signal: AbortSignal.timeout?.(READ_TIMEOUT_MS) });
    if (response.status === 404) {
        return null;
    }
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    return data?.items && typeof data.items === 'object' ? data.items : {};
}

function toBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
}

async function writeFile(shard, items) {
    const response = await fetch('/api/files/upload', {
        method: 'POST',
        headers: SillyTavern.getContext().getRequestHeaders(),
        body: JSON.stringify({ name: fileOf(shard), data: toBase64(JSON.stringify({ items })) }),
    });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
}

// Reading and writing take turns (a reading that overlapped a writing would show the file as it was before)
let turns = Promise.resolve();
const inTurn = (task) => {
    const run = turns.then(task, task);
    turns = run.catch(() => {});
    return run;
};

async function readAll() {
    const files = await Promise.allSettled(Array.from({ length: FILES }, (_, shard) => readFile(shard)));
    readShards.clear();
    files.forEach((file, shard) => (file.status === 'fulfilled'
        ? readShards.add(shard)
        : console.warn(`[${MODULE}] Translations on the server not read (${fileOf(shard)})`, file.reason)));
    // What was known of the files read is replaced; of the others it stays
    for (const mark of [...remote.keys(), ...dead]) {
        if (readShards.has(shardOf(mark))) {
            remote.delete(mark);
            dead.delete(mark);
        }
    }
    const missing = [];
    for (const shard of readShards) {
        const items = files[shard].value;
        items === null && missing.push(shard);
        for (const [mark, translation] of Object.entries(items ?? {})) {
            typeof translation === 'string' ? remote.set(mark, translation) : dead.add(mark);
        }
    }
    // A file not there yet is made, empty (asked for on every visit, it would be an error in the
    // browser's log each time). Within this turn, so it can't land on top of a later writing
    await Promise.all(missing.map(shard => writeFile(shard, {}).catch(() => {})));
    // (What waits to be written is this browser's newer word)
    for (const mark of pending.del) {
        remote.delete(mark);
        dead.add(mark);
    }
    for (const [mark, translation] of Object.entries(pending.add)) {
        remote.set(mark, translation);
        dead.delete(mark);
    }
    readAt = Date.now();
    (Object.keys(pending.add).length || pending.del.size) && writeSoon();
}

let reading = null;

/** Reads what the server has (one reading at a time; asked meanwhile, the same one answers). */
export function readRemote() {
    reading ??= inTurn(readAll).catch((error) => {
        console.warn(`[${MODULE}] Translations on the server not read`, error);
    }).finally(() => (reading = null));
    return reading;
}

export const remoteReadAt = () => readAt;
/** Whether every file was read at the last reading (so the marks known are all the server has). */
export const remoteWhole = () => readShards.size === FILES;
/** The marks the server has a translation for. */
export const remoteMarks = () => [...remote.keys()];
export const remoteHas = text => remote.has(markOf(text));
export const remoteGet = text => remote.get(markOf(text));
/** What the server says of a text the browser has: 'there', 'deleted', 'missing', or 'unknown' (its file was not read). */
export function remoteState(text) {
    const mark = markOf(text);
    if (remote.has(mark)) {
        return 'there';
    }
    if (!readShards.has(shardOf(mark))) {
        return 'unknown';
    }
    return dead.has(mark) ? 'deleted' : 'missing';
}

/* ---------- writing ---------- */

let timer = null;

async function writeNow() {
    const byShard = new Map();
    const into = mark => byShard.get(shardOf(mark)) ?? byShard.set(shardOf(mark), { add: [], del: [], offer: [] }).get(shardOf(mark));
    Object.entries(pending.add).forEach(([mark, translation]) => into(mark).add.push([mark, translation]));
    pending.del.forEach(mark => into(mark).del.push(mark));
    offered.forEach((translation, mark) => into(mark).offer.push([mark, translation]));
    for (const [shard, { add, del, offer }] of byShard) {
        try {
            // The file as it is now (another browser may have written it since it was read)
            const items = await readFile(shard) ?? {};
            del.forEach(mark => (items[mark] = DELETED));
            add.forEach(([mark, translation]) => (items[mark] = translation));
            // (Offered: only where the server has nothing, not over a deletion or another's translation)
            offer.forEach(([mark, translation]) => (mark in items) || (items[mark] = translation));
            await writeFile(shard, items);
            for (const [mark, translation] of add) {
                pending.add[mark] === translation && delete pending.add[mark];
            }
            del.forEach(mark => pending.del.delete(mark));
            offer.forEach(([mark]) => offered.delete(mark));
            keepPending();
        } catch (error) {
            // Kept, and tried again with the next change (or the next visit)
            console.warn(`[${MODULE}] Translations not written to the server`, error);
        }
    }
}

function writeSoon() {
    clearTimeout(timer);
    timer = setTimeout(() => inTurn(writeNow), WRITE_DELAY_MS);
}

/** A translation made here: the server's too, a moment later. */
export function pushRemote(text, translation) {
    const mark = markOf(text);
    remote.set(mark, translation);
    dead.delete(mark);
    offered.delete(mark);
    pending.del.delete(mark);
    pending.add[mark] = translation;
    keepPending();
    writeSoon();
}

/** Translations this browser has and the server doesn't ([text, translation] pairs): given to it, all in one go. */
export function offerRemote(entries) {
    for (const [text, translation] of entries) {
        const mark = markOf(text);
        remote.set(mark, translation);
        offered.set(mark, translation);
    }
    entries.length && writeSoon();
}

/** Translations deleted here: marked deleted on the server, so the other browsers drop them too. */
export function dropRemote(texts) {
    dropMarks(texts.map(markOf));
}

/** The same by their marks (the text itself not known here: made in another browser). */
export function dropMarks(gone) {
    for (const mark of gone) {
        remote.delete(mark);
        dead.add(mark);
        offered.delete(mark);
        delete pending.add[mark];
        pending.del.add(mark);
    }
    keepPending();
    writeSoon();
}
