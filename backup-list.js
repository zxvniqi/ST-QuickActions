// The list of ST's chat backups. ST makes it by reading every backup file whole, one after another
// (a minute and more with thousands of them, everything else asked of the server waiting meanwhile),
// so that is asked for as seldom as can be. The list is remembered on this device, and what was
// added since is found by name: ST names a backup by whose chat it is and the second it was made,
// and it makes one as a chat is saved (at once, or up to ten seconds later when it made one just
// before). The saves seen here are noted, and only the names they can have had are asked about.
const LIST_KEY = 'stqa_backup_list';
const SAVES_KEY = 'stqa_backup_saves';
// How long after a save its backup may still be made (ST: at most one in ten seconds)
const LATE_S = 12;
// Saves noted for each chat owner, and owners (ST keeps 50 backups of each, unless set otherwise)
const MOST_RUNS = 60;
const MOST_OWNERS = 80;
const ASK_AT_ONCE = 6;
// More names than this to ask about: the whole list is read instead
const MOST_ASKED = 1500;
// Clocks and file times a little apart are no news
const SLACK_MS = 5000;

// Deleted here: not in the list, whatever an earlier reading of it says
const deletedHere = new Set();
let reading = null;
// The server's clock against this device's
let skew = 0;

export const stamp = file => file.match(/(\d{8}-\d{6})\.jsonl$/)?.[1] ?? '';
const newestFirst = (a, b) => stamp(b.file_name).localeCompare(stamp(a.file_name));

/** Whether a backup is one of those whose names start so (`starts`: one or several). */
export const isOwn = (file, starts) => [starts ?? []].flat().some(start => file.startsWith(start) && /^\d{8}-\d{6}\.jsonl$/.test(file.slice(start.length)));

function read(key) {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch {
        return null;
    }
}

function write(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {
        // Only slower next time
    }
}

/** The list as last known, newest first, or null. */
export function storedBackups() {
    const stored = read(LIST_KEY);
    return Array.isArray(stored) ? stored.map(([file_name, chat_items, file_size]) => ({ file_name, chat_items, file_size })) : null;
}

const storeBackups = backups => write(LIST_KEY, backups.map(backup => [backup.file_name, backup.chat_items, backup.file_size]));

/** The saves noted: { read: when the whole list was last read, owners: { name start: { last, runs: [[from, to, [[second, messages]]]], elsewhere: written unseen here } } }. */
function notedSaves() {
    const noted = read(SAVES_KEY);
    return noted?.owners ? noted : { read: 0, owners: {} };
}

/** A chat was saved: `start`, how its backups' names start; `at`, the server's time then (ms). */
export function noteSaved(start, messages, at) {
    skew = at - Date.now();
    const noted = notedSaves();
    const own = noted.owners[start] ?? { last: 0, runs: [] };
    // (Put last: the owners not saved for longest go first)
    delete noted.owners[start];
    noted.owners[start] = own;
    own.last = Math.max(own.last, at, Date.now());
    const second = Math.floor(at / 1000);
    const run = own.runs.at(-1);
    // Saves close together are one stretch of seconds
    if (run && second - 1 <= run[1] + LATE_S) {
        run[1] = Math.max(run[1], second);
        // (Each number of messages from when it was saved)
        run[2] = [...(Array.isArray(run[2]) ? run[2] : []), [second, messages]].filter((one, index, all) => one[1] !== all[index - 1]?.[1]).slice(-MOST_RUNS);
    } else {
        own.runs.push([second - 1, second, [[second, messages]]]);
    }
    own.runs = own.runs.slice(-MOST_RUNS);
    const owners = Object.keys(noted.owners);
    owners.slice(0, Math.max(0, owners.length - MOST_OWNERS)).forEach(key => delete noted.owners[key]);
    write(SAVES_KEY, noted);
}

/**
 * A chat of these owners is being opened (`starts`, and when the owner's chats were last written, as
 * the server said): written unseen here since the list was read, that is kept noted until the
 * whole list is read. (Asked only when the backups are looked at, it would be too late: ST puts
 * the time of this device's own next save in its place.)
 */
export function noteOpened(starts, written) {
    if (!starts.length || !localStorage.getItem(LIST_KEY) || !writtenElsewhere([[starts, written]])) {
        return;
    }
    const noted = notedSaves();
    (noted.owners[starts[0]] ??= { last: 0, runs: [] }).elsewhere = true;
    write(SAVES_KEY, noted);
}

/** A second (since 1970) as ST writes it in a backup's name. */
function nameTime(second) {
    const date = new Date(second * 1000);
    const two = number => String(number).padStart(2, '0');
    return `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;
}

/** Bytes as ST writes them. */
function sizeText(bytes) {
    if (!(bytes > 0)) {
        return '';
    }
    const unit = Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)));
    return `${Number((bytes / 1024 ** unit).toFixed(2))}${['B', 'KB', 'MB', 'GB'][unit]}`;
}

/** Whether there is a backup of this name: its size, '' (there, size not told), or null (none). Only asked about, not downloaded. */
async function sizeOf(name) {
    const stop = new AbortController();
    const response = await fetch('/api/backups/chat/download', {
        method: 'POST',
        headers: SillyTavern.getContext().getRequestHeaders(),
        body: JSON.stringify({ name }),
        signal: stop.signal,
    });
    stop.abort();
    if (response.status === 404) {
        return null;
    }
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    return sizeText(Number(response.headers.get('Content-Length')));
}

/**
 * The backups made since of these owners' chats (`starts`), found by the saves
 * noted, put in the remembered list. False: saves were noted but no backup of any was found (its
 * names can't be told here), so the whole list is to be read.
 */
async function catchUp(starts) {
    const { owners } = notedSaves();
    const now = Math.floor((Date.now() + skew) / 1000);
    const known = new Set((storedBackups() ?? []).map(backup => backup.file_name));
    const asked = [];
    const done = new Map();
    for (const [start, { runs }] of Object.entries(owners)) {
        if (!starts.includes(start)) {
            continue;
        }
        for (const [from, to, counts] of runs) {
            for (let second = Math.min(to + LATE_S, now); second >= from; second--) {
                const name = `${start}${nameTime(second)}.jsonl`;
                // (The chat as last saved by then)
                const messages = (Array.isArray(counts) ? counts.findLast(one => one[0] <= second) ?? counts[0] : null)?.[1];
                asked.push({ name, messages, known: known.has(name) || deletedHere.has(name) });
            }
        }
        // (One whose backup may still be coming is looked at again next time)
        done.set(start, runs.filter(run => run[1] + LATE_S < now).map(run => run[1]));
    }
    if (!asked.length) {
        return true;
    }
    const found = [];
    const queue = asked.filter(one => !one.known).sort((a, b) => stamp(b.name).localeCompare(stamp(a.name)));
    if (queue.length > MOST_ASKED) {
        return false;
    }
    const worker = async () => {
        while (queue.length) {
            const { name, messages } = queue.shift();
            const size = await sizeOf(name);
            size === null || found.push({ file_name: name, chat_items: messages, file_size: size });
        }
    };
    await Promise.all(Array.from({ length: ASK_AT_ONCE }, worker));
    // ST deletes the oldest of an owner's as it adds: those gone are taken off, from the oldest on
    let backups = [...found, ...(storedBackups() ?? [])].filter((backup, at, all) => all.findIndex(other => other.file_name === backup.file_name) === at);
    for (const start of new Set(found.map(backup => backup.file_name.replace(/\d{8}-\d{6}\.jsonl$/, '')))) {
        for (const oldest of backups.filter(backup => isOwn(backup.file_name, start)).sort(newestFirst).reverse()) {
            if (await sizeOf(oldest.file_name) !== null) {
                break;
            }
            backups = backups.filter(backup => backup !== oldest);
        }
    }
    storeBackups(backups.filter(backup => !deletedHere.has(backup.file_name)).sort(newestFirst));
    // The last stretch of saves of each owner has a backup, or its names can't be told here (a server
    // set to make them further apart): then the whole list is to be read
    const there = new Set([...found.map(backup => backup.file_name), ...asked.filter(one => one.known).map(one => one.name)]);
    for (const [start, ends] of done) {
        const end = ends.at(-1);
        if (end && !Array.from({ length: LATE_S + 2 }, (_, late) => `${start}${nameTime(end - 1 + late)}.jsonl`).some(name => there.has(name))) {
            return false;
        }
    }
    // (Read anew: a chat may have been saved meanwhile)
    const noted = notedSaves();
    for (const [start, ends] of done) {
        const own = noted.owners[start];
        own && (own.runs = own.runs.filter(run => !ends.includes(run[1])));
    }
    write(SAVES_KEY, noted);
    return true;
}

/** The whole list read from the server, newest first (one reading at a time, also after its window is closed). */
export function readBackups() {
    reading ??= (async () => {
        const began = Date.now() + skew;
        const response = await fetch('/api/backups/chat/get', { method: 'POST', headers: SillyTavern.getContext().getRequestHeaders() });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const listed = await response.json();
        const names = new Set(listed.map(backup => backup.file_name));
        // (Found by name while it was being read: made after ST looked, so not in it)
        const since = nameTime(Math.floor(began / 1000));
        const later = (storedBackups() ?? []).filter(backup => !names.has(backup.file_name) && stamp(backup.file_name) >= since);
        const backups = [...later, ...listed].filter(backup => !deletedHere.has(backup.file_name)).sort(newestFirst);
        storeBackups(backups);
        const noted = notedSaves();
        noted.read = Math.max(began, began - skew);
        for (const own of Object.values(noted.owners)) {
            own.runs = own.runs.filter(run => run[1] + LATE_S >= began / 1000);
            delete own.elsewhere;
        }
        write(SAVES_KEY, noted);
        return backups;
    })().finally(() => (reading = null));
    return reading;
}

/** `chats`: [an owner's name starts, when its chats were last written]. Any written unseen here (another device) since the list was read. */
function writtenElsewhere(chats) {
    const { read: readAt, owners } = notedSaves();
    // (A list from before this was noted: as of its newest backup)
    const newest = readAt ? '' : stamp(storedBackups()?.[0]?.file_name ?? '');
    const parts = newest.match(/\d\d/g);
    const since = readAt || (parts ? new Date(`${parts[0]}${parts[1]}`, parts[2] - 1, parts[3], ...parts.slice(4)).getTime() : 0);
    return chats.some(([starts, written]) => starts.some(start => owners[start]?.elsewhere) || Number(written) > Math.max(since, ...starts.map(start => owners[start]?.last ?? 0)) + SLACK_MS);
}

/**
 * The remembered list brought up to date for these owners (`chats`: as for writtenElsewhere).
 * `onList` is given the list as soon as the backups made here are in it; the whole list is read
 * after that only when chats were written elsewhere. Resolves to the list.
 */
export async function freshBackups(chats, onList) {
    const caught = await catchUp(chats.flatMap(([starts]) => starts)).catch(() => false);
    if (caught) {
        const list = storedBackups();
        if (list && !writtenElsewhere(chats)) {
            return list;
        }
        list && onList(list);
    }
    return readBackups();
}

/** Deleted here: off the list. */
export function forgetBackup(file) {
    deletedHere.add(file);
    const stored = storedBackups();
    stored && storeBackups(stored.filter(backup => backup.file_name !== file));
}

export const isDeletedHere = file => deletedHere.has(file);
