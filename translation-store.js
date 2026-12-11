// Translations kept on the server (in the user's files), so a text translated in one browser is
// read translated in every other one. They are kept by a mark made from the original text (its
// length and a hash), in 16 files by that mark: a new translation rewrites one small file, not
// all of them. A deleted one leaves its mark behind with no text (DELETED), which is how the
// other browsers learn to drop their own copy; a mark the server just doesn't have is never
// taken for deleted (a file lost or restored from a backup is simply filled again).
// A change is written a moment later: the file is read again first and only what this browser
// added or took away is changed in it, so what another browser wrote before that stays. The
// server takes a whole file and can't be told "only if it didn't change", though: two browsers
// writing the same file in the same moment can still lose one of the two changes. A translation
// lost that way is given again by the browser that has it the next time it reads the server
// (offerRemote); a deletion lost that way comes back as not deleted.
import { MODULE } from './settings.js';

const FILES = 16;
const fileOf = shard => `stqa-translations-${shard.toString(16)}.json`;
// ST with user accounts: several may use one browser, each with their own files on the server.
// What is kept in the browser is kept per account (one's translations are not given to another's
// server); the account ST has without accounts keeps the names used before
const account = await import('../../../user.js').then(user => user.getCurrentUserHandle?.(), () => null) || 'default-user';
/** What this account's names in the browser end in (nothing for the default account). */
export const ACCOUNT = account === 'default-user' ? '' : `:${account}`;
const PENDING_KEY = `stqa_tr_pending${ACCOUNT}`;
const WRITE_DELAY_MS = 1500;
const READ_TIMEOUT_MS = 15000;
const WRITE_TIMEOUT_MS = 30000;
// In a file in place of a translation: deleted (in some browser)
const DELETED = 0;

// mark → translation, as the server has them (with what waits to be written)
const remote = new Map();
// Marks the server has as deleted
const dead = new Set();
// Files read at the last reading (a file that couldn't be read says nothing about its marks)
const readShards = new Set();
// Files the server didn't have then (made once there is something to put in them)
const absent = new Set();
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
    // (Anything else is not taken for a file with nothing in it: the next change would be written over it)
    if (!data?.items || typeof data.items !== 'object' || Array.isArray(data.items)) {
        throw new Error('Not a translations file');
    }
    return data.items;
}

/**
 * The files the server doesn't have, asked in one go (a file asked for that isn't there is an
 * error in the browser's log each time); null when the server doesn't say.
 */
async function missingFiles() {
    try {
        const urls = Array.from({ length: FILES }, (_, shard) => `user/files/${fileOf(shard)}`);
        const response = await fetch('/api/files/verify', {
            method: 'POST',
            headers: SillyTavern.getContext().getRequestHeaders(),
            body: JSON.stringify({ urls }),
            signal: AbortSignal.timeout?.(READ_TIMEOUT_MS),
        });
        const there = response.ok ? await response.json() : null;
        return there && new Set(urls.flatMap((url, shard) => (there[url] === false ? [shard] : [])));
    } catch {
        return null;
    }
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
        // (A server that never answers must not hold up every reading and writing after this one)
        signal: AbortSignal.timeout?.(WRITE_TIMEOUT_MS),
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
    const gone = await missingFiles();
    const files = await Promise.allSettled(Array.from({ length: FILES }, (_, shard) => (gone?.has(shard) ? null : readFile(shard))));
    readShards.clear();
    absent.clear();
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
    for (const shard of readShards) {
        const items = files[shard].value;
        items === null && absent.add(shard);
        for (const [mark, translation] of Object.entries(items ?? {})) {
            typeof translation === 'string' ? remote.set(mark, translation) : dead.add(mark);
        }
    }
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
    // (A file that wasn't there at the last reading is asked about first, not for)
    const gone = [...byShard.keys()].some(shard => absent.has(shard)) ? await missingFiles() : null;
    for (const [shard, { add, del, offer }] of byShard) {
        try {
            // The file as it is now (another browser may have written it since it was read)
            const items = (gone?.has(shard) ? null : await readFile(shard)) ?? {};
            let changed = false;
            const put = (mark, value) => {
                changed ||= items[mark] !== value;
                items[mark] = value;
            };
            // (Deleted: only what the server has; a mark it never had would only pile up in the file)
            del.forEach(mark => (mark in items) && put(mark, DELETED));
            add.forEach(([mark, translation]) => put(mark, translation));
            // (Offered: only where the server has nothing, not over a deletion or another's translation)
            offer.forEach(([mark, translation]) => (mark in items) || put(mark, translation));
            // (Nothing to change in it: not written, and a file not there is not made for that)
            changed && await writeFile(shard, items);
            changed && absent.delete(shard);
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
    // A moment after the first change still waiting, not after the last one: while a whole list
    // is being translated the changes keep coming, and what is done goes to the server (and off
    // the list kept over a reload) every moment, not all at the end
    timer ??= setTimeout(() => {
        timer = null;
        inTurn(writeNow);
    }, WRITE_DELAY_MS);
}

/** A translation made here: the server's too, a moment later. */
export function pushRemote(text, translation) {
    pushMarks([[markOf(text), translation]]);
}

/** The same by their marks ([mark, translation] pairs: what dropMarks took away, put back). */
export function pushMarks(entries) {
    for (const [mark, translation] of entries) {
        remote.set(mark, translation);
        dead.delete(mark);
        offered.delete(mark);
        pending.del.delete(mark);
        pending.add[mark] = translation;
    }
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

/**
 * The same by their marks (the text itself not known here: made in another browser). Returns
 * what the server had of them ([mark, translation] pairs), for putting back.
 */
export function dropMarks(gone) {
    const had = [];
    for (const mark of gone) {
        remote.has(mark) && had.push([mark, remote.get(mark)]);
        remote.delete(mark);
        dead.add(mark);
        offered.delete(mark);
        delete pending.add[mark];
        pending.del.add(mark);
    }
    keepPending();
    writeSoon();
    return had;
}
