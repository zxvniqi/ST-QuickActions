// The shortcuts' icon sets (바로가기 · 프롬프트 스위치): every button drawn anew in one manner, 32 × 32.
// The first three and the paws take the bar's own text colour (what is "paper" in them comes from
// --stqa_icon_paper); the others bring their colours. 은색 and the seasons are drawn as solid things and kept as pictures.
import { getSettings } from './settings.js';
import { dotted } from './shortcut-dots.js';

export const ICON_SETS = Object.freeze([
    { value: 'basic', label: '기본' },
    { value: 'thin', label: '얇은 선' },
    { value: 'cut', label: '종이' },
    { value: 'pixel', label: '도트' },
    { value: 'paw', label: '발바닥' },
    { value: 'cats', label: '고양이' },
    { value: 'jelly', label: '하늘 젤리' },
    { value: 'silver', label: '실버' },
    { value: 'angelcore', label: '엔젤' },
    { value: 'devilcore', label: '데빌' },
    { value: 'spring', label: '봄' },
    { value: 'summer', label: '여름' },
    { value: 'autumn', label: '가을' },
    { value: 'winter', label: '겨울' },
]);

// Sets in the text's colour: dimmed like the icons beside them
const PLAIN_SETS = Object.freeze(['thin', 'cut', 'pixel', 'paw']);

const K = 'currentColor';
const W = 'var(--stqa_icon_paper, #fbfaf6)';
const at = (f, s, w) => `fill="${f ?? 'none'}"${s ? ` stroke="${s}" stroke-width="${w ?? 1.6}" stroke-linecap="round" stroke-linejoin="round"` : ''}`;
const p = (d, f, s, w) => `<path d="${d}" ${at(f, s, w)}/>`;
const c = (x, y, r, f, s, w) => `<circle cx="${x}" cy="${y}" r="${r}" ${at(f, s, w)}/>`;
const e = (x, y, a, b, f, s, w, turn) => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" ${at(f, s, w)}${turn ? ` transform="rotate(${turn} ${x} ${y})"` : ''}/>`;
const r = (x, y, w, h, q, f, s, sw) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${q}" ${at(f, s, sw)}/>`;
const g = (t, ...m) => `<g transform="${t}">${m.join('')}</g>`;
const flip = m => g('matrix(1 0 0 -1 0 32)', m);
const fit = (m, k, x, y) => g(`translate(${x} ${y}) scale(${k}) translate(-16 -16)`, m);
const two = m => fit(m, .68, 16, 21.5) + fit(m, .68, 16, 9.5);
const ways = (one, pair = two(one)) => ({ top: pair, up: one, down: flip(one), bottom: flip(pair) });
const hash = (x, y, k, col, w) => g(`translate(${x} ${y}) scale(${k})`, p('M-2-6L-4 6M4-6L2 6M-6-2.3H6.5M-6.5 2.3H6', null, col, w));
// Holes: really open, so whatever is behind the bar shows (each mask has a name of its own)
let holes = 0;
const pierce = (ink, ...open) => {
    const id = `stqa_i_hole${++holes}`;
    return `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32"><rect width="32" height="32" fill="#fff"/>${open.join('')}</mask><g mask="url(#${id})">${ink}</g>`;
};
const X = '#000';

// ---- 얇은 선
const bubble = 'M16 4.5C8.8 4.5 3 9 3 14.8c0 2.7 1.3 5.1 3.4 6.9L5 27l6.2-2.6c1.5.4 3.1.6 4.8.6 7.2 0 13-4.5 13-10.2S23.2 4.5 16 4.5z';
const thin = {
    ...ways(p('M7 20L16 11L25 20', null, K, 1.9), p('M8 15.5L16 7.5L24 15.5M8 24.5L16 16.5L24 24.5', null, K, 1.9)),
    jump: hash(16, 16, 1.55, K, 1.25),
    hide: pierce(p(bubble, null, K, 1.9), p('M5 4L27 28', null, X, 5)) + p('M5 4L27 28', null, K, 1.9),
    names: r(7, 4, 18, 24, 3.5, null, K, 1.9) + p('M13.5 7.5h5M11 23.5c.4-2.8 2.4-4.2 5-4.2s4.6 1.4 5 4.2', null, K, 1.9) + c(16, 14.3, 2.8, null, K, 1.9),
    trash: p('M5 8.5h22M12 8V5.5a1.5 1.5 0 0 1 1.5-1.5h5A1.5 1.5 0 0 1 20 5.5V8M7.5 9l1.3 16.7a2.5 2.5 0 0 0 2.5 2.3h9.4a2.5 2.5 0 0 0 2.5-2.3L24.5 9M13.5 14v8.5M18.5 14v8.5', null, K, 1.9),
    swap: p('M12 8.5V7.5A3 3 0 0 1 15 4.5H25A3 3 0 0 1 28 7.5V17.5A3 3 0 0 1 25 20.5H23.5', null, K, 1.9) + r(4, 11.5, 16, 16, 3, null, K, 1.9),
    more: c(5.8, 16, 2.6, null, K, 1.9) + c(16, 16, 2.6, null, K, 1.9) + c(26.2, 16, 2.6, null, K, 1.9),
};

// ---- 종이 오리기: crooked angles, dots for shade
const cutArrow = p('M15 2.5L28.5 16.5L21.5 17.5L22.5 29L10.5 28L11 18L3.5 17z', K) + p('M15.3 7L22 14L18.3 14.5L19 25.5L14 25L14.3 14.8L9.5 14z', W) + p('M15.5 15h3.2l.4 10.5-5-.5z', 'url(#stqa_i_dot)');
const cut = {
    ...ways(cutArrow, p('M4 2.5L28 1.5L28.5 6L4.5 7z', K) + fit(cutArrow, .76, 16, 20)),
    jump: p('M13 2.5L21 3L27 8L29.5 15.5L27 23.5L20.5 28.5L12 29L5.5 24.5L2.5 16.5L5 8z', K) + p('M13 7.5L19.5 7.3L23.5 11.5L23.3 17.5L19 21.5L13 21L9 17L9.2 11.3z', W) + hash(16.2, 14.4, .78, K, 2.7),
    hide: p('M4.3 3.5L12 8.3L20 7.9L27.2 2.8L29.3 14.5L28.6 22.7L23 28L9 28.5L3.4 23.3L2.5 15z', K) + p('M6.6 16.7Q9.7 20.9 13 17.1M19 17Q22.3 20.7 25.2 16.4', null, W, 2.3) + p('M14.3 21.7L17.7 21.6L16 23.7z', W),
    names: p('M3.5 6.5L28.5 5.5L29 26.5L3 27.5z', K) + p('M6 9.2L26 8.5L26.3 23.8L5.6 24.7z', W)
        + fit(p('M4.3 3.5L12 8.3L20 7.9L27.2 2.8L29.3 14.5L28.6 22.7L23 28L9 28.5L3.4 23.3L2.5 15z', K), .41, 11.8, 16.7)
        + p('M20 13.3L24 13.1M20 17L24 16.8M20 20.6L22.5 20.5', null, K, 1.9),
    trash: p('M6 3L9.5 2.5L18.5 18L15 20.5zM26.5 3L23 2.5L13.5 18L17.2 20.5z', K) + p('M4 20.5L9 18.5L13.5 21L13.5 26.5L9.5 29.5L4.5 28L2.5 24z', K) + p('M28 20.5L23 18.5L18.5 21L18.5 26.5L22.5 29.5L27.5 28L29.5 24z', K) + p('M7 22.3L9.5 21.8L10.7 24.5L8.8 26.5L6.2 25z', W) + p('M25 22.3L22.5 21.8L21.3 24.5L23.2 26.5L25.8 25z', W) + c(16, 16.3, 1.2, W),
    swap: p('M12 2.5L29.5 4.5L27.5 22.5L10.5 20.5z', K) + p('M14.3 5.3L26.7 6.7L25.3 19.7L13 18.3z', W) + p('M14.3 5.3L26.7 6.7L25.3 19.7L13 18.3z', 'url(#stqa_i_dot)') + p('M2.5 11L19 9.5L21 28L4.5 29.5z', K) + p('M11.5 13.2L13.2 17L17.3 17.2L14.3 20L15.5 24.2L11.8 22L8.5 24.5L9.2 20.3L6 17.7L10.2 17z', W),
    more: p('M1.8 14L5.3 11.3L9.8 12.6L10.3 17.4L7 20.5L2.6 19.3z', K) + p('M12.3 12.8L16.8 11.2L20.3 14L19.7 18.8L15.3 20.6L11.8 17.8z', K) + p('M22.3 13.3L26.4 11.5L30.3 14.6L29.6 18.9L25.3 20.5L21.8 17.9z', K),
};

// ---- 도트: a row of letters a row of dots (# ink, - paper, + shade)
const bits = (rows) => {
    let out = '';
    rows.forEach((row, y) => {
        for (const run of row.matchAll(/(\S)\1*/g)) {
            const box = `x="${run.index * 2}" y="${y * 2}" width="${run[0].length * 2}" height="2"`;
            out += `<rect ${box} fill="${run[1] === '#' ? K : W}"/>${run[1] === '+' ? `<rect ${box} fill="${K}" opacity=".28"/>` : ''}`;
        }
    });
    return `<g shape-rendering="crispEdges">${out}</g>`;
};
const body = '     #----#     ';
const pixel = {
    ...ways(bits(['', '       ##       ', '      #--#      ', '     #----#     ', '    #------#    ', '   #--------#   ', '  #----------#  ', '  ####----####  ', body, body, '     #--++#     ', '     #--++#     ', '     #++++#     ', '     ######     ']),
    bits(['', '  ############  ', '  ############  ', '', '       ##       ', '      #--#      ', '     #----#     ', '    #------#    ', '   #--------#   ', '   ####--####   ', '      #--#      ', '      #-+#      ', '      #++#      ', '      ####      '])),
    jump: bits(['', '  ############  ', ' #------------# ', ' #----#--#----# ', ' #--########--# ', ' #----#--#----# ', ' #--########--# ', ' #----#--#----# ', ' #------------# ', ' #++++++++++++# ', '  ####--######  ', '     #--#       ', '     #-#        ', '     ##         ']),
    hide: bits(['', '   ###    ###   ', '  #---#  #---#  ', '  #-+-#  #-+-#  ', '  #-+-#  #-+-#  ', '  #---####---#  ', ' #------------# ', ' #------------# ', '#--------------#', '#--------------#', '#-###------###-#', '#--------------#', '#-++---##---++-#', ' #------------# ', ' ##----------## ', '   ##########   ']),
    names: bits(['', '      ####      ', '      #--#      ', '################', '#--------------#', '#---##---------#', '#--####--#####-#', '#--####--------#', '#---##---####--#', '#--####--------#', '#-######-#####-#', '#-######-------#', '#++++++++++++++#', '################']),
    trash: bits(['', '      ####      ', '  ############  ', '  #----------#  ', '  ############  ', '   #--------#   ', '   #-#-##-#+#   ', '   #-#-##-#+#   ', '   #-#-##-#+#   ', '   #-#-##-#+#   ', '   #-#-##-#+#   ', '   #-#-##-#+#   ', '   #------++#   ', '   ##########   ']),
    swap: bits(['      ###   ###','     #---# #---#','     #----#---+#','     #-------++#','     #------+++#','      #----+++#',' ###   ###-++#','##-## #####-#','#--########-','###########','###########',' #########','  #######','   #####','    ###','     #']),
    more: bits(['', '', '', '', '', '', ' ##    ##    ##', '#--#  #--#  #--#', '#--#  #--#  #--#', ' ##    ##    ##']),
};

// ---- 발바닥: paw prints up and down, the rest a cat's things
const pawOf = col => p('M16 15.5c4.2 0 8.8 4.8 8.8 8.9 0 3-2.6 4.2-4.9 3.7-1.5-.3-2.4-.6-3.9-.6s-2.4.3-3.9.6c-2.3.5-4.9-.7-4.9-3.7 0-4.1 4.6-8.9 8.8-8.9z', col) + e(6, 14.5, 2.9, 3.9, col, null, 0, -24) + e(12, 7.7, 3.1, 4.5, col, null, 0, -6) + e(20, 7.7, 3.1, 4.5, col, null, 0, 6) + e(26, 14.5, 2.9, 3.9, col, null, 0, 24);
const catHead = 'M6 4.5Q7.5 4 12 8Q16 7.2 20 8Q24.5 4 26 4.5Q28.5 8 28.8 14Q30 17 29.5 20Q28 28.5 16 28.5T2.5 20Q2 17 3.2 14Q3.5 8 6 4.5z';
const paw = {
    ...ways(pawOf(K), fit(pawOf(K), .6, 10.5, 21.5) + fit(pawOf(K), .6, 21.5, 10.5)),
    jump: pierce(p(catHead, K), hash(16, 18.2, 1.08, X, 2.1)),
    hide: pierce(p('M7 15.3V6Q7.4 4 9.3 5.2L13 8Q16 7.2 19 8L22.7 5.2Q24.6 4 25 6V15.3z', K) + p('M4.8 17.2L1.5 13.8M27.2 17.2L30.5 13.8', null, K, 2.3) + r(3.8, 16.8, 24.4, 12.4, 1.8, K),
        e(12, 11.9, 1.5, 1.9, X), e(20, 11.9, 1.5, 1.9, X), p('M13 21.5h6', null, X, 2)),
    names: pierce(r(2.5, 8.5, 27, 19.5, 3.6, K) + r(12, 4, 8, 6, 2, K), p('M14.5 7h3', null, X, 1.5), fit(p(catHead, X), .38, 10.4, 18), p('M18.8 15.3h6.2M18.8 20.7h4', null, X, 2.2)),
    trash: pierce(p('M3 16L9 9.5Q12.5 11.5 12.5 16Q12.5 20.5 9 22.5z', K) + p('M11.5 16H25M16 10.5V21.5M20.3 11.8V20.2', null, K, 2.7) + p('M23 16L29.5 9.8Q27.5 16 29.5 22.2z', K), c(8.3, 14.6, 1.2, X)),
    swap: r(1.5, 7.5, 29, 17, 8.5, null, K, 2.4) + fit(pawOf(K), .42, 21.7, 15.7) + c(9.8, 16, 2, K),
    more: fit(p(catHead, K), .34, 5.2, 16) + fit(p(catHead, K), .34, 16, 16) + fit(p(catHead, K), .34, 26.8, 16),
};

// ---- 고양이 표정
const Q = '#55504f';
// (Angular ears and cheeks. The top of the head bulges in front of the ears: its line runs on under
// them and fades, the ears stay light, and the shade gathers at the sides and below)
const head = 'M6.4 4.6L13 7Q16 6.6 19 7L25.6 4.6Q27.2 9 28 13.4Q29.9 16.8 29.6 20.2Q29 27.5 16 27.5T2.4 20.2Q2.1 16.8 4 13.4Q4.8 9 6.4 4.6Z';
const dome = p('M7.2 10.4Q10.6 6.7 13.5 6.4H18.5Q21.4 6.7 24.8 10.4Q21 8.1 16 8T7.2 10.4z', 'url(#stqa_i_dome)');
const solid = (d, skin, top = 0) => p(d, skin) + p(d, 'url(#stqa_i_dim)') + g(`translate(0 ${top})`, dome) + p(d, null, Q, 1.7);
const cat = (skin, face) => solid(head, skin) + face;
const mouth = (y = 20.5) => p(`M13.3 ${y}Q14.6 ${y + 2.2} 16 ${y}Q17.4 ${y + 2.2} 18.7 ${y}`, null, Q, 1.3);
const happy = p('M5.5 19Q7.1 16.2 8.7 19M23.3 19Q24.9 16.2 26.5 19', null, Q, 1.7) + mouth();
const lined = (d, col, w) => p(d, null, Q, w) + p(d, null, col, w - 3.2);
const cats = {
    up: lined('M6.5 20.5L16 11L25.5 20.5', '#ffc2d3', 8.6), down: lined('M6.5 11.5L16 21L25.5 11.5', '#bcd6fa', 8.6),
    top: lined('M7.5 26L16 17.5L24.5 26', '#ffc2d3', 7.3) + lined('M7.5 14.5L16 6L24.5 14.5', '#ffc2d3', 7.3),
    bottom: lined('M7.5 6L16 14.5L24.5 6', '#bcd6fa', 7.3) + lined('M7.5 17.5L16 26L24.5 17.5', '#bcd6fa', 7.3),
    jump: cat('#fff', c(7, 19.3, 1.7, Q) + c(25, 19.3, 1.7, Q) + e(16, 22.5, 1.7, 1.9, '#f7a5bb', Q, 1.1)) + c(24, 8, 7, '#ffd873', Q, 1.4) + hash(24, 8, .62, Q, 2.2),
    hide: fit(cat('#fff', p('M5.3 18.3Q7.3 21.1 9.3 18.3M22.7 18.3Q24.7 21.1 26.7 18.3', null, Q, 1.8) + e(16, 22.3, 1.3, 1.1, Q)), .9, 14.5, 18.3) + p('M22.3 2.2h6.7l-6.7 7h6.7', null, '#fff', 4.6) + p('M22.3 2.2h6.7l-6.7 7h6.7', null, '#7450c8', 2.5),
    names: fit(cat('#fff', happy), .8, 16, 12) + r(6, 21.5, 20, 8.5, 2.5, '#ffd9e3', Q, 1.5) + p('M10 25.8h8M21 25.8h1', null, Q, 1.7),
    trash: cat('url(#stqa_i_red)', p('M5.7 16.4L11.3 21.6M11.3 16.4L5.7 21.6M20.7 16.4L26.3 21.6M26.3 16.4L20.7 21.6', null, Q, 1.9)),
    swap: fit(cat('#ffdc9a', p('M22.8 18.5h3.6', null, Q, 1.8)), .72, 20.5, 11.5) + fit(cat('#fff', happy), .74, 11.8, 20),
    more: solid('M6.4 3.6L12.5 6.6H19.5L25.6 3.6Q27.3 7.5 28 11Q29.9 13.5 29.8 16.5Q29.5 25.5 16 25.5H12.5L6.8 29.5V24.3Q2.3 22 2.2 16.5Q2.1 13.5 4 11Q4.7 7.5 6.4 3.6z', '#fff', -.5) + c(9.3, 16.7, 2.1, Q) + c(16, 16.7, 2.1, Q) + c(22.7, 16.7, 2.1, Q),
};

// ---- 하늘 젤리
const shine = (x, y, a, b, t) => e(x, y, a, b, 'rgba(255,255,255,.85)', null, 0, t);
const chevJ = p('M6 21L16 10.5L26 21', null, '#5f97cf', 8.6) + p('M6 21L16 10.5L26 21', null, 'url(#stqa_i_j4)', 7.2) + p('M6.5 19.3L15.2 10.2', null, 'rgba(255,255,255,.85)', 1.7);
const starD = 'M16 3.5Q17.3 3.5 18 5L20.3 10.5L26.5 11.2Q29.5 11.7 27.3 14L23 18.2L24.2 24.3Q24.6 27.3 21.8 26L16 22.9L10.2 26Q7.4 27.3 7.8 24.3L9 18.2L4.7 14Q2.5 11.7 5.5 11.2L11.7 10.5L14 5Q14.7 3.5 16 3.5z';
const heartD = 'M16 27.5C7 21.5 3 17 3 11.5 3 7.5 6 5 9.3 5 12.3 5 14.7 6.7 16 9.2 17.3 6.7 19.7 5 22.7 5 26 5 29 7.5 29 11.5 29 17 25 21.5 16 27.5z';
const cloudD = 'M8.5 26C4.5 26 2 23.3 2 20c0-3 2-5.3 4.8-5.9C7 9.5 10.5 6 15.3 6c3.9 0 7 2.3 8.3 5.7C27.3 12 30 14.9 30 18.7 30 22.8 27 26 23 26z';
const jelly = {
    up: chevJ, down: g('translate(0 1)', p('M6 11L16 21.5L26 11', null, '#5f97cf', 8.6) + p('M6 11L16 21.5L26 11', null, 'url(#stqa_i_j4)', 7.2) + p('M5.8 10.3L10.5 15.2', null, 'rgba(255,255,255,.85)', 1.7)),
    top: fit(p(starD, 'url(#stqa_i_j3)', '#d9a53d', 1), .5, 16, 7) + fit(chevJ, .92, 16, 21.5),
    bottom: g('translate(0 -4.5)', fit(p('M6 11L16 21.5L26 11', null, '#5f97cf', 8.6) + p('M6 11L16 21.5L26 11', null, 'url(#stqa_i_j4)', 7.2) + p('M5.8 10.3L10.5 15.2', null, 'rgba(255,255,255,.85)', 1.7), .92, 16, 15)) + fit(p(starD, 'url(#stqa_i_j3)', '#d9a53d', 1), .5, 16, 25.5),
    jump: p(cloudD, 'url(#stqa_i_j2)', '#b9a3b5', 1) + shine(11, 10.5, 2.9, 1.5, -28) + hash(16, 17.7, .92, '#6ba4da', 2.5),
    hide: p('M19.5 3.5Q12.5 6.5 12.5 14T22 25Q26 25.5 29 23.5Q25 29.5 17.5 29.3Q5 28.5 4.5 16.5Q5 5 19.5 3.5z', 'url(#stqa_i_j1)', '#6a9fd3', 1) + shine(8.6, 12, 1.5, 3.9, 22) + fit(p(starD, 'url(#stqa_i_j2)', '#b9a3b5', 1.6), .4, 23.5, 12.5) + fit(p(starD, 'url(#stqa_i_j3)', '#d9a53d', 1.8), .27, 28, 5),
    names: r(3, 7, 26, 19.5, 4.5, 'url(#stqa_i_j1)', '#6a9fd3', 1) + r(13, 4.5, 6, 4.5, 2, 'url(#stqa_i_j2)', '#b9a3b5', 1) + fit(p(heartD, 'url(#stqa_i_j2)', '#b9a3b5', 1.3), .34, 10.5, 17.5) + p('M17.5 15h7.5M17.5 20h5', null, '#fff', 2.2) + shine(7.5, 10, 2.5, .8, -8),
    trash: p('M6.5 11h19l-1.7 15a3.5 3.5 0 0 1-3.4 3h-8.8a3.5 3.5 0 0 1-3.4-3z', 'url(#stqa_i_j1)', '#6a9fd3', 1) + r(4, 6.5, 24, 5.5, 2.7, 'url(#stqa_i_j2)', '#b9a3b5', 1) + r(12.5, 3, 7, 4, 2, 'url(#stqa_i_j2)', '#b9a3b5', 1) + fit(p(heartD, '#fff'), .27, 16, 20.5) + shine(9.7, 18, 1, 4, 4) + shine(8.5, 8.3, 2.5, .8, 0),
    swap: fit(p(heartD, 'url(#stqa_i_j2)', '#b9a3b5', 1.3) + shine(8.5, 9.5, 2.7, 1.7, -34), .68, 21, 11.5) + fit(p(heartD, 'url(#stqa_i_j1)', '#6a9fd3', 1.3) + shine(8.5, 9.5, 2.7, 1.7, -34), .74, 12, 20),
    more: c(5.7, 16, 4.5, 'url(#stqa_i_j1)', '#6a9fd3', 1) + shine(4.3, 14.2, 1.4, .9, -30) + c(16, 16, 4.5, 'url(#stqa_i_j2)', '#b9a3b5', 1) + shine(14.6, 14.2, 1.4, .9, -30) + c(26.3, 16, 4.5, 'url(#stqa_i_j1)', '#6a9fd3', 1) + shine(24.9, 14.2, 1.4, .9, -30),
};

const DRAWN = Object.freeze({ thin, cut, pixel, paw, cats, jelly });
// Sets kept as pictures (icons/<set>-<key>.png)
const PICTURED = Object.freeze(['silver', 'spring', 'summer', 'autumn', 'winter']);
const PICTURED_KEYS = Object.freeze(['top', 'up', 'down', 'bottom', 'jump', 'hide', 'names', 'trash', 'swap', 'more']);
const pictureAt = (set, key) => new URL(`./icons/${set}-${key}.png`, import.meta.url).href;

const DEFS = `<svg id="stqa_icon_defs" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <pattern id="stqa_i_dot" width="2.6" height="2.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="1.3" cy="1.3" r=".75" fill="currentColor"/></pattern>
    <radialGradient id="stqa_i_j1" cx=".34" cy=".24" r=".95"><stop offset="0" stop-color="#f2faff"/><stop offset=".3" stop-color="#bfe0f8"/><stop offset=".72" stop-color="#86bbe8"/><stop offset="1" stop-color="#6aa2d8"/></radialGradient>
    <radialGradient id="stqa_i_j2" cx=".34" cy=".24" r=".95"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#f7e9ef"/><stop offset="1" stop-color="#d9bfd0"/></radialGradient>
    <radialGradient id="stqa_i_j3" cx=".34" cy=".24" r=".95"><stop offset="0" stop-color="#fffbe0"/><stop offset=".5" stop-color="#ffe27a"/><stop offset="1" stop-color="#eab64a"/></radialGradient>
    <linearGradient id="stqa_i_j4" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d3ebfb"/><stop offset="1" stop-color="#79b0e3"/></linearGradient>
    <linearGradient id="stqa_i_red" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2555a"/><stop offset=".85" stop-color="#ffd9d6"/></linearGradient>
    <linearGradient id="stqa_i_dome" gradientUnits="userSpaceOnUse" x1="7.2" y1="0" x2="24.8" y2="0"><stop offset="0" stop-color="#4a3b46" stop-opacity="0"/><stop offset=".33" stop-color="#4a3b46" stop-opacity=".62"/><stop offset=".67" stop-color="#4a3b46" stop-opacity=".62"/><stop offset="1" stop-color="#4a3b46" stop-opacity="0"/></linearGradient>
    <radialGradient id="stqa_i_dim" cx=".5" cy=".3" r=".71"><stop offset=".62" stop-color="#4a3b46" stop-opacity="0"/><stop offset=".83" stop-color="#4a3b46" stop-opacity=".14"/><stop offset="1" stop-color="#4a3b46" stop-opacity=".48"/></radialGradient>
</defs></svg>`;

/** What a button's key in the shortcuts is called in the sets. */
const NAMED = Object.freeze({ deleteLast: 'trash', hideRange: 'hide', sharedPrompts: 'swap', toggle: 'more' });

/** The set a button's icon is from: its own choice, else the one chosen for all. */
export const setOf = key => getSettings().shortcutIconPicks?.[NAMED[key] ?? key] ?? getSettings().shortcutIcons;

/** Puts the chosen set's picture on a button (or takes it off again: the plain set keeps the button's own icon). */
export function dressIcon(element, key, set = setOf(key)) {
    if (!element || element.dataset.stqaDrawn === set) {
        return;
    }
    element.querySelector(':scope > .stqa_drawn_picture')?.remove();
    const markup = shortcutIcon(set, NAMED[key] ?? key);
    markup && element.insertAdjacentHTML('afterbegin', markup);
    element.dataset.stqaDrawn = set;
    element.classList.toggle('stqa_drawn', Boolean(markup));
    element.classList.toggle('stqa_drawn_coloured', Boolean(markup) && !PLAIN_SETS.includes(set));
}

/** "Paper" in the drawings: light under dark text, dark under light text. */
export function matchPaper(colour) {
    const [red = 0, green = 0, blue = 0] = (String(colour).match(/[\d.]+/g) ?? []).map(Number);
    // (color(srgb …) counts from 0 to 1)
    const light = (red * .3 + green * .59 + blue * .11) * (String(colour).startsWith('color(') ? 255 : 1) > 140;
    document.documentElement.style.setProperty('--stqa_icon_paper', light ? '#33363a' : '#f8f9f6');
    // (Black things on a dark bar: a thin light edge around them)
    document.documentElement.style.setProperty('--stqa_icon_edge', light ? 'drop-shadow(0 0 .7px #dfe3ee) drop-shadow(0 0 .7px #dfe3ee)' : 'none');
}

/** The picture of a button in a set, or null (the plain set, a button none was drawn for). */
function shortcutIcon(set, key) {
    if (PICTURED.includes(set) && PICTURED_KEYS.includes(key)) {
        return `<img class="stqa_drawn_picture${set === 'silver' && (key === 'hide' || key === 'swap') ? ' stqa_drawn_black' : ''}" src="${pictureAt(set, key)}" alt="" draggable="false">`;
    }
    const drawing = Object.hasOwn(DRAWN, set) ? DRAWN[set][key] : dotted(set, key);
    if (!drawing) {
        return null;
    }
    // (The colours several drawings share: on the page once)
    document.getElementById('stqa_icon_defs') ?? document.body.insertAdjacentHTML('beforeend', DEFS);
    // Holes named anew, as the same drawing may stand twice on a page
    const own = ++holes;
    return `<svg class="stqa_drawn_picture" viewBox="0 0 32 32" aria-hidden="true">${drawing.replace(/stqa_i_hole(\d+)/g, `stqa_i_hole$1_${own}`)}</svg>`;
}
