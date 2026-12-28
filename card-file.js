// A character card's file changed in the page: the further pictures (chat-photo.js) put in it as
// they are, or taken out. ST's server exports the card with only the pictures' places on this
// server, which lead nowhere on another one.

const KEY = 'stqa_photos';
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

let table = null;
function crc(bytes) {
    table ??= Array.from({ length: 256 }, (_, n) => {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
        }
        return c >>> 0;
    });
    let c = 0xFFFFFFFF;
    for (const byte of bytes) {
        c = table[(c ^ byte) & 255] ^ (c >>> 8);
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
}

const latin = bytes => {
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
        text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return text;
};
const bytesOf = text => Uint8Array.from(text, letter => letter.charCodeAt(0));

function chunk(type, data) {
    const out = new Uint8Array(data.length + 12);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set(bytesOf(type), 4);
    out.set(data, 8);
    view.setUint32(data.length + 8, crc(out.subarray(4, data.length + 8)));
    return out;
}

/** The card's own text with the pictures (data: URLs) in it, or (null) without any. */
export function putPictures(json, pictures) {
    const card = JSON.parse(json);
    const extensions = card.data?.extensions;
    if (pictures) {
        ((card.data ??= {}).extensions ??= {})[KEY] = pictures;
    } else if (extensions) {
        delete extensions[KEY];
    }
    return card;
}

/** The exported card (`png` or `json`) as a file with the pictures in it, or (null) without any. */
export async function withPictures(blob, format, pictures) {
    if (format === 'json') {
        return new Blob([JSON.stringify(putPictures(await blob.text(), pictures), null, 4)], { type: 'application/json' });
    }
    const file = new Uint8Array(await blob.arrayBuffer());
    if (SIGNATURE.some((byte, at) => file[at] !== byte)) {
        throw new Error('Not a PNG');
    }
    const view = new DataView(file.buffer);
    const parts = [file.subarray(0, 8)];
    let found = 0;
    for (let at = 8; at + 12 <= file.length;) {
        const length = view.getUint32(at);
        const type = latin(file.subarray(at + 4, at + 8));
        const whole = file.subarray(at, at + 12 + length);
        at += 12 + length;
        const data = whole.subarray(8, 8 + length);
        const end = type === 'tEXt' ? data.indexOf(0) : -1;
        const word = end > 0 ? latin(data.subarray(0, end)) : '';
        // The card twice over, as ST writes it: in the older form and the newer
        if (['chara', 'ccv3'].includes(word.toLowerCase())) {
            const text = new TextDecoder().decode(bytesOf(atob(latin(data.subarray(end + 1)))));
            const packed = btoa(latin(new TextEncoder().encode(JSON.stringify(putPictures(text, pictures)))));
            parts.push(chunk('tEXt', bytesOf(`${word}\0${packed}`)));
            found++;
        } else {
            parts.push(whole);
        }
    }
    if (!found) {
        throw new Error('No card in the picture');
    }
    return new Blob(parts, { type: 'image/png' });
}
