// Maps text selected on screen back to its position in the raw message source.
// The rendered text lacks markdown markers / HTML tags, so the search tolerates them.
import { findAnchors } from './text-anchors.js';

// Real tags only (a letter after "<"), so emoticons like ( >///< ) stay plain text
const MARKUP_CHARS = '*_~`';
const gapOf = (chars, notTag = '') => `(?:[${chars}]|${notTag}</?[A-Za-z][^<>]*>)*`;
const MARKUP_GAP = gapOf(MARKUP_CHARS);
const WRAPPER_CHARS = '*_~';

function escapeRegex(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** How many times a text is found, counted as locateInSource finds them (one may begin inside another: ㅋㅋ in ㅋㅋㅋ). */
export function countOccurrences(haystack, needle) {
    if (!needle) {
        return 0;
    }
    let count = 0;
    for (let index = haystack.indexOf(needle); index !== -1; index = haystack.indexOf(needle, index + 1)) {
        count++;
    }
    return count;
}

function buildLoosePattern(text) {
    const normalized = text.trim().replace(/\s+/g, ' ');
    const chars = [...normalized];
    // A marker that is itself selected (* _ ~ `) is left out of the gap before it, and so is a
    // tag written out in the selection ("<br>" shown as text): the gap and the character could
    // both take it, and a text that doesn't match was then tried in every such split (a row of
    // some 25 markers froze the page)
    const gapBefore = (char, index) => {
        if (MARKUP_CHARS.includes(char)) {
            return gapOf(MARKUP_CHARS.replace(char, ''));
        }
        const shownTag = char === '<' && chars.slice(index, index + 40).join('').match(/^<\/?[A-Za-z][^\s<>*_~`]*>?/);
        return shownTag ? gapOf(MARKUP_CHARS, `(?!${escapeRegex(shownTag[0])})`) : MARKUP_GAP;
    };
    const parts = chars.map((char, index) => (index === 0 ? '' : gapBefore(char, index)) + (char === ' ' ? '\\s+' : escapeRegex(char)));
    // (Ending in a marker: up to the last one of its row, as before)
    const last = chars.at(-1) ?? '';
    const tail = chars.length > 1 && MARKUP_CHARS.includes(last) ? `(?:${MARKUP_GAP}${escapeRegex(last)})?` : '';
    return new RegExp(parts.join('') + tail, 'g');
}

// A selection longer than this is found by its two ends: one pattern for all of it is more than
// the browser builds (a few thousand letters, and it throws)
const LOOSE_MAX = 800;
const LOOSE_END = 200;
const ENDS_MIN = 45;
const ENDS_SIZE = 40;

/** A long selection (its letters) in the source: from where its start is found to where its end is, after that. */
function locateByEnds(source, letters, occurrence, size = LOOSE_END, most = Infinity) {
    const heads = [...source.matchAll(buildLoosePattern(letters.slice(0, size).join('')))];
    const head = heads[Math.min(occurrence, heads.length - 1)];
    if (!head) {
        return null;
    }
    const tail = buildLoosePattern(letters.slice(-size).join(''));
    tail.lastIndex = head.index + head[0].length;
    for (let match = tail.exec(source); match; match = tail.exec(source)) {
        const end = match.index + match[0].length;
        // (Not an earlier place that reads like its end: all of the selection fits before the real one)
        if (end - head.index >= letters.length) {
            return end - head.index <= most ? { start: head.index, end } : null;
        }
        tail.lastIndex = match.index + 1;
    }
    return null;
}

/**
 * @param {string} source Raw message text
 * @param {string} selected Text as selected on screen
 * @param {number} occurrence How many times the selection appears on screen before it (0-based)
 * @returns {{ start: number, end: number }|null}
 */
export function locateInSource(source, selected, occurrence) {
    const exact = [];
    for (let index = source.indexOf(selected); index !== -1; index = source.indexOf(selected, index + 1)) {
        exact.push(index);
    }
    if (exact.length > 0) {
        const start = exact[Math.min(occurrence, exact.length - 1)];
        return { start, end: start + selected.length };
    }

    const letters = [...selected.trim().replace(/\s+/g, ' ')];
    if (letters.length > LOOSE_MAX) {
        return locateByEnds(source, letters, occurrence);
    }
    const matches = [...source.matchAll(buildLoosePattern(selected))];
    if (matches.length === 0) {
        // Something in the middle is shown another way than it is written (a translator's note, a
        // regex's work): by its two ends, where what lies between is about as long as what was selected
        return letters.length >= ENDS_MIN
            ? locateByEnds(source, letters, occurrence, Math.min(ENDS_SIZE, Math.floor(letters.length / 3)), letters.length * 1.5 + 200)
            : null;
    }
    const match = matches[Math.min(occurrence, matches.length - 1)];
    return { start: match.index, end: match.index + match[0].length };
}

/**
 * Ways to cut a text into pieces, from coarse to fine. Translations keep this structure
 * (paragraphs, "Name: 「line」" parts, sentences) even when the words differ completely.
 */
const SEGMENT_LEVELS = Object.freeze([
    /[^\n]+/g, // paragraphs
    /[^:：「」『』"“”()（）[\]]+/g, // speaker name / quoted parts
    /[^.。!！?？…]+[.。!！?？…]*/g, // sentences
    // clauses (sentences too: one Chinese sentence is often two or three in Korean)
    /[^,，、;；.。!！?？…]+[,，、;；.。!！?？…]*/g,
]);

/** Non-blank pieces of text[span] at one level, as absolute { start, end } (trimmed). */
function segmentsOf(text, span, pattern) {
    const pieces = [];
    const slice = text.slice(span.start, span.end);
    for (const match of slice.matchAll(pattern)) {
        const leading = match[0].length - match[0].trimStart().length;
        const content = match[0].trim();
        if (content) {
            const start = span.start + match.index + leading;
            pieces.push({ start, end: start + content.length });
        }
    }
    return pieces;
}

// Parts a translation keeps unchanged: tags, numbers, Latin words, quote marks, list markers,
// and the tone of a sentence (? ! …)
const KEPT_TOKEN = /<\/?[\w-]+|\d+|[A-Za-z][\w-]+|["“”「」『』*`[\]]|^\s*[-•]|[?？]|[!！]|…|\.\.\./g;
// Translations often switch quote marks (「」 -> "") and full-width marks
const SAME_TOKEN = { '？': '?', '！': '!', '...': '…', '“': '"', '”': '"', '「': '"', '」': '"', '『': '"', '』': '"' };
// What kind of line a piece is: dialogue, a tag / bracket line, a list item, or narration.
// Translators keep this, so pairing different kinds is costly.
const PIECE_KIND = [[/^\s*["“”「」『』]/, 'quote'], [/^\s*[<[]/, 'tag'], [/^\s*[-•*]\s/, 'list']];
const KIND_MISMATCH_COST = 1.5;

function kindOf(text) {
    return PIECE_KIND.find(([pattern]) => pattern.test(text))?.[1] ?? 'text';
}

/**
 * How one unit of meaning can be split on each side: [from pieces, to pieces, extra cost].
 * Translations often merge two sentences into one or split one into two; a piece may also exist
 * on one side only (e.g. a translator's note).
 */
const BEADS = Object.freeze([[1, 1, 0], [2, 1, 0.6], [1, 2, 0.6], [3, 1, 1.4], [1, 3, 1.4], [1, 0, 0.8], [0, 1, 0.8], [2, 2, 1.1], [4, 1, 2.2], [1, 4, 2.2]]);
// Per word both versions share (see text-anchors.js) that a unit would leave on one side only
const ANCHOR_COST = 0.9;
// Looked for in parts of a message up to this long (the paragraphs of a selection, not all of them)
const ANCHOR_MAX = 3000;
// Dropping a long piece is unlikely, so a one-sided piece also costs by its length share
const ONE_SIDED_COST_PER_SHARE = 6;
const TOKEN_WEIGHT = 1.2;

// Pieces pair up near the "diagonal" (the n-th paragraph with about the n-th), so only that band
// is searched; the whole table is the fallback when the band finds no path
const BAND_SHARE = 0.25;
const BAND_MIN = 8;

function describePieces(text, pieces) {
    const texts = pieces.map(piece => text.slice(piece.start, piece.end));
    const total = texts.reduce((sum, piece) => sum + piece.length, 0) || 1;
    return texts.map(piece => ({
        share: piece.length / total,
        kind: kindOf(piece),
        tokens: new Set((piece.match(KEPT_TOKEN) ?? []).map(token => SAME_TOKEN[token] ?? token)),
    }));
}

function sharesOf(pieces, start, count) {
    let sum = 0;
    for (let index = start; index < start + count; index++) {
        sum += pieces[index].share;
    }
    return sum;
}

function tokensOf(pieces, start, count) {
    if (count === 1) {
        return pieces[start].tokens;
    }
    const tokens = new Set();
    for (let index = start; index < start + count; index++) {
        pieces[index].tokens.forEach(token => tokens.add(token));
    }
    return tokens;
}

/** Cost of treating a[i..i+di) and b[j..j+dj) as the same unit: different length shares, kinds and kept parts. */
function groupCost(a, i, di, b, j, dj) {
    let cost = Math.log(Math.max(sharesOf(a, i, di), 1e-4) / Math.max(sharesOf(b, j, dj), 1e-4)) ** 2;
    // A merged unit is judged by its first piece's kind
    if (a[i].kind !== b[j].kind) {
        cost += KIND_MISMATCH_COST;
    }
    const tokensA = tokensOf(a, i, di);
    const tokensB = tokensOf(b, j, dj);
    // Kept parts only tell something when both sides have some (an English sentence has words,
    // its Korean translation may have none)
    if (tokensA.size > 0 && tokensB.size > 0) {
        let shared = 0;
        tokensA.forEach(token => tokensB.has(token) && shared++);
        const union = tokensA.size + tokensB.size - shared;
        cost += TOKEN_WEIGHT * (1 - shared / union) * (di + dj) / 2;
    }
    return cost;
}

function alignWithin(a, b, band, links = []) {
    // (A word outside the unit's pieces on both sides says nothing about it)
    const torn = (i, di, j, dj) => links.reduce((sum, [from, to]) => sum + ((from >= i && from < i + di) !== (to >= j && to < j + dj) ? ANCHOR_COST / 2 : 0), 0);
    const best = Array.from({ length: a.length + 1 }, () => new Float64Array(b.length + 1).fill(Infinity));
    const step = Array.from({ length: a.length + 1 }, () => new Int8Array(b.length + 1).fill(-1));
    best[0][0] = 0;
    const slope = b.length / Math.max(a.length, 1);
    for (let i = 0; i <= a.length; i++) {
        const from = Math.max(0, Math.floor(i * slope - band));
        const to = Math.min(b.length, Math.ceil(i * slope + band));
        for (let j = from; j <= to; j++) {
            if (best[i][j] === Infinity) {
                continue;
            }
            for (let index = 0; index < BEADS.length; index++) {
                const [di, dj, extra] = BEADS[index];
                if (i + di > a.length || j + dj > b.length) {
                    continue;
                }
                const cost = di && dj
                    ? groupCost(a, i, di, b, j, dj)
                    : ONE_SIDED_COST_PER_SHARE * (sharesOf(a, i, di) + sharesOf(b, j, dj));
                const total = best[i][j] + extra + cost + (links.length ? torn(i, di, j, dj) : 0);
                if (total < best[i + di][j + dj]) {
                    best[i + di][j + dj] = total;
                    step[i + di][j + dj] = index;
                }
            }
        }
    }
    return best[a.length][b.length] === Infinity ? null : step;
}

/**
 * Aligns the pieces of two versions with the lowest total cost (like aligning a book with its
 * translation sentence by sentence). `links`: [from piece, to piece] of each word they share.
 * @returns {{ from: number[], to: number[] }[]} units in order, each with the pieces it covers
 */
function alignPieces(fromText, fromPieces, toText, toPieces, links) {
    const a = describePieces(fromText, fromPieces);
    const b = describePieces(toText, toPieces);
    const size = Math.max(a.length, b.length);
    const step = alignWithin(a, b, Math.max(BAND_MIN, Math.ceil(size * BAND_SHARE), Math.abs(a.length - b.length) + 2), links)
        ?? alignWithin(a, b, size, links);
    const units = [];
    for (let i = a.length, j = b.length; i > 0 || j > 0;) {
        const [di, dj] = BEADS[step[i][j]];
        units.unshift({ from: indexes(i - di, i), to: indexes(j - dj, j) });
        i -= di;
        j -= dj;
    }
    return units;
}

function indexes(start, end) {
    return Array.from({ length: end - start }, (_, index) => start + index);
}

const TAG_BLOCK = /<([A-Za-z][\w-]*)\b[^>]*>[\s\S]*?<\/\1\s*>/g;

const paragraphCount = text => text.split('\n').filter(line => line.trim()).length;

/**
 * Blanks out tag blocks the other version doesn't have at all (e.g. a <thinking> or <hud> block
 * the translator left out), keeping every offset in place, so they don't throw off the alignment.
 * A block is only left out when that brings the paragraph counts closer: a fold wrapping the
 * whole story (<details>) whose tags the translator dropped must stay.
 */
function maskOneSidedBlocks(text, other) {
    const target = paragraphCount(other);
    let masked = text;
    for (const match of text.matchAll(TAG_BLOCK)) {
        if (new RegExp(`<${match[1]}\\b`, 'i').test(other)) {
            continue;
        }
        const candidate = masked.slice(0, match.index) + match[0].replace(/[^\n]/g, ' ') + masked.slice(match.index + match[0].length);
        if (Math.abs(paragraphCount(candidate) - target) < Math.abs(paragraphCount(masked) - target)) {
            masked = candidate;
        }
    }
    return masked;
}

// A translator's notes under a passage ("역주:", then "[1] …" lines): the original has none
const NOTE_HEAD = /^[^\p{L}\p{N}\n]*(?:역주|역자\s*주|주석|訳注|譯注|译注|translator'?s? notes?)[^\p{L}\p{N}\n]*(?:\[\d+\].*)?$/iu;
const NOTE_LINE = /^\s*(?:\[\d+\]|[①-⑳]|\*\d+)\s*\S/;

/** The notes only this version has: [{ start, end }] of their lines (none where the other has notes too). */
function noteLines(text, other) {
    if (other.split('\n').some(line => NOTE_HEAD.test(line) || NOTE_LINE.test(line))) {
        return [];
    }
    const notes = [];
    let position = 0;
    for (const line of text.split('\n')) {
        if (NOTE_HEAD.test(line) || NOTE_LINE.test(line)) {
            notes.push({ start: position, end: position + line.length });
        }
        position += line.length + 1;
    }
    return notes;
}

/** Text with parts blanked out, every offset staying in place. */
function blankOut(text, parts) {
    return parts.reduce((left, { start, end }) => left.slice(0, start) + ' '.repeat(end - start) + left.slice(end), text);
}

/** Whether a range takes in every letter of a span. */
function coversLetters(text, range, span) {
    return !/[\p{L}\p{N}]/u.test(text.slice(span.start, Math.max(span.start, range.start)) + text.slice(Math.min(span.end, range.end), span.end));
}

/**
 * Maps a range in one version of a message (e.g. the translation) to the matching part of
 * another version (the original), going finer level by level (paragraphs, quoted parts,
 * sentences). At each level the pieces are aligned even when the versions split them
 * differently; when the selection only covers pieces the other side lacks, the last match is
 * kept. `missing`: the other version has nothing of it (a translator's note).
 * @returns {{ start: number, end: number, guessed: boolean, missing?: boolean }}
 */
export function mapToMatchingPart(fromSource, range, toSource) {
    widened = false;
    const fromText = blankOut(maskOneSidedBlocks(fromSource, toSource), noteLines(fromSource, toSource));
    const toText = blankOut(maskOneSidedBlocks(toSource, fromSource), noteLines(toSource, fromSource));
    // (Nothing left of what was selected: only this version has it)
    const nowhere = { start: 0, end: 0, guessed: true, missing: true };
    if (!fromText.slice(range.start, range.end).trim()) {
        return nowhere;
    }
    let fromSpan = { start: 0, end: fromText.length };
    let toSpan = { start: 0, end: toText.length };
    // The selected units of the finest level reached: [from span, to span] of the first and last
    let edgeUnits = null;
    let whole = false;
    for (const [level, pattern] of SEGMENT_LEVELS.entries()) {
        const fromPieces = segmentsOf(fromText, fromSpan, pattern);
        const toPieces = segmentsOf(toText, toSpan, pattern);
        const first = fromPieces.findIndex(piece => piece.end > range.start);
        const last = fromPieces.findLastIndex(piece => piece.start < range.end);
        if (first === -1 || last === -1 || first > last || toPieces.length === 0) {
            break;
        }
        // (Words both versions share, for sentences and their parts: paragraphs pair up without)
        const near = level > 0 && fromPieces.length > 1 && toPieces.length > 1
            && fromSpan.end - fromSpan.start <= ANCHOR_MAX && toSpan.end - toSpan.start <= ANCHOR_MAX;
        const pieceAt = (pieces, { start }) => pieces.findIndex(piece => piece.start <= start && start < piece.end);
        const links = (near ? findAnchors(fromText, fromSpan, toText, toSpan) : [])
            .map(({ from, to }) => [pieceAt(fromPieces, from), pieceAt(toPieces, to)]).filter(([from, to]) => from !== -1 && to !== -1);
        const aligned = alignPieces(fromText, fromPieces, toText, toPieces, links);
        const units = aligned.filter(unit => unit.from.some(index => index >= first && index <= last));
        let matched = units.flatMap(unit => unit.to);
        if (matched.length === 0) {
            // Only pieces the other side lacks were selected: look between the matched neighbours
            const before = aligned.slice(0, aligned.indexOf(units[0])).flatMap(unit => unit.to);
            const after = aligned.slice(aligned.indexOf(units.at(-1)) + 1).flatMap(unit => unit.to);
            const low = before.length > 0 ? Math.max(...before) + 1 : 0;
            const high = after.length > 0 ? Math.min(...after) - 1 : toPieces.length - 1;
            matched = high >= low && high - low < 2 ? indexes(low, high + 1) : [];
            // (Placed between its neighbours: a guess)
            widened ||= matched.length > 0;
        }
        if (matched.length === 0) {
            if (level === 0) {
                return nowhere;
            }
            // (Only in this version, inside a passage both have: the whole passage)
            widened = true;
            break;
        }
        // A unit may cover more pieces than were selected (two sentences merged into one)
        const covered = units.flatMap(unit => unit.from);
        fromSpan = { start: fromPieces[Math.min(...covered)].start, end: fromPieces[Math.max(...covered)].end };
        toSpan = { start: toPieces[Math.min(...matched)].start, end: toPieces[Math.max(...matched)].end };
        const spanOf = (pieces, list) => ({ start: pieces[Math.min(...list)].start, end: pieces[Math.max(...list)].end });
        const paired = units.filter(unit => unit.to.length > 0);
        edgeUnits = paired.length === 0 ? null : [paired[0], paired.at(-1)].map(unit => [spanOf(fromPieces, unit.from), spanOf(toPieces, unit.to)]);
        // All of what this level paired was selected: so is all of the other side (finer levels
        // would only find ways to leave a part of it out)
        if (!widened && coversLetters(fromText, range, fromSpan)) {
            whole = true;
            break;
        }
    }
    const found = whole ? trimEdges(toSource, toSpan, fromSource.slice(range.start, range.end).trim()) : edgeUnits ? narrowToSelectedPart(fromSource, range, toSource, toSpan, edgeUnits) : toSpan;
    const selected = fromSource.slice(range.start, range.end).trim();
    // `guessed`: the part couldn't be pinned down and is wider than what was selected (callers
    // should let the user check it rather than act on it by themselves)
    return { ...includeQuoteMarks(selected, toSource, withoutEdgeTags(toSource, found)), guessed: widened };
}

const EDGE_TAG_START = /^\s*<\/?[A-Za-z][^<>]*>/;
const EDGE_TAG_END = /<\/?[A-Za-z][^<>]*>\s*$/;

/** Whether `position` falls inside a tag like <whispering> (between its < and >). */
function insideTag(text, position) {
    const opening = text.lastIndexOf('<', position - 1);
    return opening !== -1 && opening > text.lastIndexOf('>', position - 1)
        && /^<\/?[A-Za-z]/.test(text.slice(opening, opening + 3)) && text.indexOf('>', position) !== -1;
}

/** Leaves out tags at the edges of a found part (e.g. </whispering>): only readable text is picked. */
function withoutEdgeTags(text, { start, end }) {
    // Pieces are cut at quote marks and sentence ends, so an edge may land inside a tag
    if (insideTag(text, start)) {
        start = text.indexOf('>', start) + 1;
    }
    if (insideTag(text, end)) {
        end = text.lastIndexOf('<', end - 1);
    }
    if (end <= start) {
        return { start: Math.min(start, end), end: Math.max(start, end) };
    }
    let part = text.slice(start, end);
    for (let match = part.match(EDGE_TAG_START); match && match[0].length < part.length; match = part.match(EDGE_TAG_START)) {
        start += match[0].length;
        part = part.slice(match[0].length);
    }
    for (let match = part.match(EDGE_TAG_END); match && match[0].length < part.length; match = part.match(EDGE_TAG_END)) {
        end -= match[0].length;
        part = part.slice(0, -match[0].length);
    }
    const lead = part.length - part.trimStart().length;
    return { start: start + lead, end: end - (part.length - part.trimEnd().length) };
}

const QUOTE_PAIRS = [['「', '」'], ['『', '』'], ['“', '”'], ['（', '）'], ['(', ')']];
const OPENING_MARK = /["“「『(（[]/;
const CLOSING_MARK = /["”」』)）\]]/;

function lineBounds(text, position) {
    const start = text.lastIndexOf('\n', position - 1) + 1;
    const end = text.indexOf('\n', position);
    return { start, end: end === -1 ? text.length : end };
}

/** The opening quote mark of the quote that `position` sits in (same line), or -1. */
function openingQuoteBefore(text, position) {
    const line = lineBounds(text, position);
    const before = text.slice(line.start, position);
    const candidates = QUOTE_PAIRS.map(([open, close]) => (before.lastIndexOf(open) > before.lastIndexOf(close) ? before.lastIndexOf(open) : -1));
    // Straight quotes open and close alike: an odd count before means we're inside one
    if ((before.match(/"/g) ?? []).length % 2 === 1) {
        candidates.push(before.lastIndexOf('"'));
    }
    const nearest = Math.max(...candidates);
    return nearest === -1 ? -1 : line.start + nearest;
}

/** The closing quote mark of the quote that `position` sits in (same line), or -1. */
function closingQuoteAfter(text, position) {
    const line = lineBounds(text, position);
    const after = text.slice(position, line.end);
    const candidates = QUOTE_PAIRS.map(([open, close]) => {
        const closing = after.indexOf(close);
        const opening = after.indexOf(open);
        return closing !== -1 && (opening === -1 || closing < opening) ? closing : Infinity;
    });
    if ((text.slice(line.start, position).match(/"/g) ?? []).length % 2 === 1 && after.includes('"')) {
        candidates.push(after.indexOf('"'));
    }
    const nearest = Math.min(...candidates);
    return nearest === Infinity ? -1 : position + nearest;
}

/**
 * Quoted parts are matched by what's inside the quote marks. When the selection starts with an
 * opening quote mark, the found part starts at the opening mark of the quote it sits in (taking
 * along "…" or a first word split off by a comma); the same for a closing mark at the end.
 */
function includeQuoteMarks(selected, text, { start, end }) {
    if (OPENING_MARK.test(selected[0] ?? '')) {
        const opening = openingQuoteBefore(text, start);
        if (opening !== -1) {
            start = opening;
        }
    }
    if (CLOSING_MARK.test(selected.at(-1) ?? '')) {
        const closing = closingQuoteAfter(text, end);
        if (closing !== -1) {
            end = closing + 1;
        }
    }
    return { start, end };
}

// Letters and digits: what the proportional step counts (spaces and punctuation differ by language)
const CONTENT_CHAR = /[\p{L}\p{N}]/u;

function charClass(char) {
    if (/\s/.test(char)) {
        return 'space';
    }
    if (/\p{Script=Hiragana}/u.test(char)) {
        return 'hiragana';
    }
    if (/[\p{Script=Katakana}ー]/u.test(char)) {
        return 'katakana';
    }
    if (/\p{Script=Han}/u.test(char)) {
        return 'kanji';
    }
    return CONTENT_CHAR.test(char) || /['’-]/.test(char) ? 'word' : 'mark';
}

/**
 * The word at `position`, for picking a range by tapping: a word between spaces, a single
 * character in Japanese (no spaces to tell words apart), or punctuation (marks in a row, such
 * as …… or !?, count as one). Null on a space.
 * @returns {{ start: number, end: number }|null}
 */
export function wordAt(text, position) {
    const kind = charClass(text[position] ?? ' ');
    if (kind === 'space') {
        return null;
    }
    if (kind === 'mark') {
        const isMark = char => charClass(char) === 'mark';
        let start = position;
        let end = position + 1;
        while (start > 0 && isMark(text[start - 1])) {
            start--;
        }
        while (end < text.length && isMark(text[end])) {
            end++;
        }
        return { start, end };
    }
    if (['hiragana', 'katakana', 'kanji'].includes(kind)) {
        return { start: position, end: position + 1 };
    }
    const inWord = char => charClass(char) === 'word';
    let start = position;
    let end = position + 1;
    while (start > 0 && inWord(text[start - 1])) {
        start--;
    }
    while (end < text.length && inWord(text[end])) {
        end++;
    }
    return { start, end };
}

function lettersOf(text, { start, end }) {
    const positions = [];
    for (let index = start; index < end; index++) {
        if (CONTENT_CHAR.test(text[index])) {
            positions.push(index);
        }
    }
    return positions;
}

/**
 * Where a selection's edge lands in the other version, pinned by words both versions share
 * (anchors): inside an anchor, on that anchor's edge; right next to one (or at the unit's edge),
 * right there. Anywhere else the place can't be told: guessed by letter share, it goes wrong
 * whenever the word order changes (그는 잠시 … ↔ 少し考えてから、彼は…), so the edge goes out to
 * the anchors around it (none: the unit's own edge). A wider part to fix in beats a wrong one.
 */
// Set while mapping when an edge could only be widened, not pinned (see mapToMatchingPart)
let widened = false;

const CLAUSE_MARK = /[,，、;；.。!！?？…]/;

/** The edge of the clause a place lies in: a widened part ends where a clause does. */
function clauseEdge(text, unit, position, side) {
    if (side === 'end') {
        while (position < unit.end && !CLAUSE_MARK.test(text[position - 1] ?? '')) {
            position++;
        }
        return position;
    }
    while (position > unit.start && !CLAUSE_MARK.test(text[position - 1])) {
        position--;
    }
    return position;
}

function anchoredPoint(fromText, fromUnit, position, toText, toUnit, side) {
    const anchors = findAnchors(fromText, fromUnit, toText, toUnit);
    const inside = anchors.find(({ from }) => (side === 'start'
        ? from.start <= position && position < from.end
        : from.start < position && position <= from.end));
    if (inside) {
        return side === 'start' ? inside.to.start : inside.to.end;
    }
    const before = anchors.findLast(({ from }) => from.end <= position);
    const after = anchors.find(({ from }) => from.start >= position);
    const fromGap = { start: before?.from.end ?? fromUnit.start, end: after?.from.start ?? fromUnit.end };
    const toGap = { start: before?.to.end ?? toUnit.start, end: after?.to.start ?? toUnit.end };
    // Pinned only when the edge is right at an anchor (or the unit's edge); else it was widened
    const gapLetters = lettersOf(fromText, fromGap);
    const pinned = side === 'end' ? !gapLetters.some(index => index >= position) : !gapLetters.some(index => index < position);
    widened ||= !pinned;
    if (!pinned) {
        return clauseEdge(toText, toUnit, side === 'end' ? toGap.end : toGap.start, side);
    }
    if (side === 'end') {
        return toGap.end;
    }
    // Starting right after an anchor: a Japanese particle following it belongs to it (スリッパ|の|底 -> 底)
    const rightAfter = Boolean(before);
    const particle = rightAfter && toText.slice(toGap.start, toGap.end).match(/^\p{Script=Hiragana}{1,2}(?=[\p{Script=Han}\p{Script=Katakana}])/u);
    return toGap.start + (particle ? particle[0].length : 0);
}

/** Drops spaces and punctuation at the edges that the selection itself doesn't have. */
function trimEdges(text, { start, end }, selected) {
    const isLoose = char => ['space', 'mark'].includes(charClass(char));
    if (!isLoose(selected.at(0) ?? '')) {
        while (start < end && isLoose(text[start])) {
            start++;
        }
    }
    if (!isLoose(selected.at(-1) ?? '')) {
        while (end > start && isLoose(text[end - 1])) {
            end--;
        }
    }
    return { start, end };
}

/**
 * Whether a unit is written mostly in Latin letters (English etc.): its word order is far from
 * Korean, so a part of a sentence can't be placed by position, only the whole sentence / clause.
 */
function isLatinText(text, span) {
    const letters = lettersOf(text, span).map(index => text[index]);
    return letters.filter(char => /[A-Za-zÀ-ɏ]/.test(char)).length > letters.length / 2;
}

// Where an English clause splits into smaller ones ("I packed my bag | and waited for the bus"):
// Korean keeps the order of such joined parts, unlike the order of words inside them. Clauses
// with as / when / because come first in Korean, so they are no joint.
const LATIN_JOINT = /\s(?=(?:and|but|or|so|then|yet)\s)/gi;
// A part is picked only when the selection reaches this far (letter share) into it: the share
// is a rough estimate, a sliver over the edge doesn't count
const LATIN_PART_SLACK = 0.12;

/** The edge of the English part (see LATIN_JOINT) the selection starts / ends in. */
function latinPoint(fromText, fromUnit, position, toText, toUnit, side) {
    const joints = [...toText.slice(toUnit.start, toUnit.end).matchAll(LATIN_JOINT)].map(match => toUnit.start + match.index + 1);
    const edges = [toUnit.start, ...joints, toUnit.end];
    const fromLetters = lettersOf(fromText, fromUnit);
    const toLetters = lettersOf(toText, toUnit);
    if (joints.length === 0 || fromLetters.length === 0 || toLetters.length === 0) {
        return side === 'start' ? toUnit.start : toUnit.end;
    }
    const share = fromLetters.filter(index => index < position).length / fromLetters.length;
    const shareAt = edge => toLetters.filter(index => index < edge).length / toLetters.length;
    if (side === 'start') {
        return edges.findLast(edge => edge < toUnit.end && shareAt(edge) <= share + LATIN_PART_SLACK) ?? toUnit.start;
    }
    return edges.find(edge => edge > toUnit.start && shareAt(edge) >= share - LATIN_PART_SLACK) ?? toUnit.end;
}

/**
 * When only part of the matched units is selected, picks the same part of the other version: the
 * start within the first unit and the end within the last one, as far as words both versions
 * share pin them (see anchoredPoint); units in English keep their whole length.
 */
function narrowToSelectedPart(fromText, range, toText, toSpan, [[fromFirst, toFirst], [fromLast, toLast]]) {
    // (A part of an English sentence is only ever a guess by share; a whole one is not)
    const cutStart = lettersOf(fromText, fromFirst).some(index => index < range.start);
    const cutEnd = lettersOf(fromText, fromLast).some(index => index >= range.end);
    widened ||= (cutStart && isLatinText(toText, toFirst)) || (cutEnd && isLatinText(toText, toLast));
    const start = isLatinText(toText, toFirst)
        ? latinPoint(fromText, fromFirst, range.start, toText, toFirst, 'start')
        : anchoredPoint(fromText, fromFirst, range.start, toText, toFirst, 'start');
    const end = isLatinText(toText, toLast)
        ? latinPoint(fromText, fromLast, range.end, toText, toLast, 'end')
        : anchoredPoint(fromText, fromLast, range.end, toText, toLast, 'end');
    if (end <= start) {
        return toSpan;
    }
    const trimmed = trimEdges(toText, { start, end }, fromText.slice(range.start, range.end).trim());
    return trimmed.end > trimmed.start ? trimmed : { start, end };
}

/** Widens a range over markdown markers that wrap it exactly (e.g. *text*), so deleting leaves no stray markers. */
export function expandOverWrappers(source, { start, end }) {
    while (start > 0 && end < source.length && source[start - 1] === source[end] && WRAPPER_CHARS.includes(source[end])) {
        start--;
        end++;
    }
    return { start, end };
}

const MARKUP_TOKEN = /[*_~`]+|<\/?[A-Za-z][^<>]*>/g;
const VOID_TAG = /^<(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)(?![\w-])|\/>$/i;

/**
 * Joins the two sides of a cut, dropping markup that became an empty pair exactly at the
 * cut (e.g. `**` + `**`, `<i>` + `</i>`) and a doubled space. Nothing else is touched.
 */
function joinAtCut(before, after) {
    for (;;) {
        const markerBefore = before.match(/[*_~]+$/)?.[0];
        if (markerBefore && after.startsWith(markerBefore)) {
            before = before.slice(0, -markerBefore.length);
            after = after.slice(markerBefore.length);
            continue;
        }
        // (The whole name: <my-tag> is closed by </my-tag>)
        const openTag = before.match(/<([\w-]+)\b[^>]*>$/);
        if (openTag && after.startsWith(`</${openTag[1]}>`)) {
            before = before.slice(0, -openTag[0].length);
            after = after.slice(openTag[1].length + 3);
            continue;
        }
        break;
    }
    if (/ $/.test(before) && (/^[ \n.,!?]/.test(after) || after === '')) {
        before = before.slice(0, -1);
    }
    return before + after;
}

/** Markup tokens in a slice that have no partner inside it (they pair with text outside). */
function unbalancedMarkup(slice) {
    const stack = [];
    for (const token of slice.match(MARKUP_TOKEN) ?? []) {
        // (A tag with no closing one, like <br>, pairs with nothing outside: it goes with the text)
        if (VOID_TAG.test(token)) {
            continue;
        }
        const closeTag = token.match(/^<\/([\w-]+)/);
        const top = stack[stack.length - 1];
        // The whole name: </s> doesn't close <span>
        const closesTop = closeTag ? Boolean(top?.startsWith(`<${closeTag[1]}`)) && !/[\w-]/.test(top[closeTag[1].length + 1]) : top === token && !token.startsWith('<');
        closesTop ? stack.pop() : stack.push(token);
    }
    return stack.join('');
}

/**
 * Removes the text in a range. Markup that pairs with text outside the range is kept, so a
 * selection crossing **bold** or <tag> boundaries doesn't leave unbalanced markup behind.
 */
export function removeRange(source, { start, end }) {
    const keptMarkup = unbalancedMarkup(source.slice(start, end));
    return joinAtCut(source.slice(0, start), keptMarkup + source.slice(end));
}
