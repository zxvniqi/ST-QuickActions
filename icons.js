// Icons drawn as pictures (16 × 16, each drawn about its middle), for wherever an icon stands beside
// words. An icon font's glyph is not in the middle of its line, and how far off depends on the
// phone, so beside words it never sat level with them; a picture is exactly where its box is.
const LINE = 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';

const PICTURES = Object.freeze({
    grid: `<path ${LINE} style="stroke-width:1.4" d="M2.9 1.900h2.700a1 1 0 0 1 1 1v2.700a1 1 0 0 1-1 1H2.900a1 1 0 0 1-1-1V2.900a1 1 0 0 1 1-1zM10.400 1.900h2.700a1 1 0 0 1 1 1v2.700a1 1 0 0 1-1 1h-2.700a1 1 0 0 1-1-1V2.900a1 1 0 0 1 1-1zM2.900 9.400h2.700a1 1 0 0 1 1 1v2.700a1 1 0 0 1-1 1H2.900a1 1 0 0 1-1-1v-2.700a1 1 0 0 1 1-1zM10.400 9.400h2.700a1 1 0 0 1 1 1v2.700a1 1 0 0 1-1 1h-2.700a1 1 0 0 1-1-1v-2.700a1 1 0 0 1 1-1z"/>`,
    star: '<path d="M8 1.7l1.9 4.2 4.6.5-3.4 3.1 1 4.5L8 11.7 3.9 14l1-4.5-3.4-3.1 4.6-.5z" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>',
    group: '<circle cx="5.6" cy="5" r="2.6"/><path d="M1 13.4c0-2.6 2-4.3 4.6-4.3s4.6 1.7 4.6 4.3z"/><circle cx="11.7" cy="5.4" r="2.1"/><path d="M11.4 9c2.1 0 3.6 1.5 3.6 4.4h-3.3c0-1.7-.6-3.1-1.6-4 .4-.3.8-.4 1.3-.4z"/>',
    tag: '<path fill-rule="evenodd" d="M1.5 2.6a1.1 1.1 0 0 1 1.1-1.1h5a1.1 1.1 0 0 1 .8.3l5.9 5.9a1.1 1.1 0 0 1 0 1.6l-5 5a1.1 1.1 0 0 1-1.6 0L1.8 8.4a1.1 1.1 0 0 1-.3-.8zM4.7 3.5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z"/>',
    sort: `<path ${LINE} d="M4 2.5v11M1.6 11.1L4 13.5l2.4-2.4M9 4h5.5M9 8h4M9 12h2.5"/>`,
    down: `<path ${LINE} d="M3.5 5.8L8 10.3l4.5-4.5"/>`,
    right: `<path ${LINE} d="M5.8 3.5L10.3 8l-4.5 4.5"/>`,
    left: `<path ${LINE} d="M10.2 3.5L5.7 8l4.5 4.5"/>`,
    clock: `<circle ${LINE} cx="8" cy="8" r="6.3"/><path ${LINE} d="M8 4.4V8l2.500 1.700"/>`,
    search: `<circle ${LINE} cx="6.8" cy="6.8" r="4.6"/><path ${LINE} d="M10.4 10.4l4 4"/>`,
    list: `<circle cx="2.6" cy="3.5" r="1.2"/><circle cx="2.6" cy="8" r="1.2"/><circle cx="2.6" cy="12.5" r="1.2"/><path ${LINE} d="M6.2 3.5h8.3M6.2 8h8.3M6.2 12.5h8.3"/>`,
    checklist: `<path ${LINE} d="M1.5 4l1.4 1.4L5.4 2.8M1.5 11.2l1.4 1.4L5.4 10M8.3 4.2h6.2M8.3 11.4h6.2"/>`,
    checkbox: `<rect ${LINE} x="2" y="2" width="12" height="12" rx="2.6"/><path ${LINE} d="M5.1 8.2l2.1 2.1 3.8-4.4"/>`,
    dots: '<circle cx="2.8" cy="8" r="1.5"/><circle cx="8" cy="8" r="1.5"/><circle cx="13.2" cy="8" r="1.5"/>',
    vdots: '<circle cx="8" cy="2.8" r="1.6"/><circle cx="8" cy="8" r="1.6"/><circle cx="8" cy="13.2" r="1.6"/>',
    file: `<path ${LINE} d="M9.3 1.6H4.4a1.2 1.2 0 0 0-1.2 1.2v10.4a1.2 1.2 0 0 0 1.2 1.2h7.2a1.2 1.2 0 0 0 1.2-1.2V5.1zM9.3 1.6v3.5h3.5M5.9 8.4h4.2M5.9 11.2h4.2"/>`,
    download: `<path ${LINE} d="M8 1.8v8.4M4.6 7L8 10.4 11.4 7M2 11.4v1.4a1.4 1.4 0 0 0 1.4 1.4h9.2a1.4 1.4 0 0 0 1.4-1.4v-1.4"/>`,
    upload: `<path ${LINE} d="M8 10.4V2M4.6 5.2L8 1.8l3.4 3.4M2 11.4v1.4a1.4 1.4 0 0 0 1.4 1.4h9.2a1.4 1.4 0 0 0 1.4-1.4v-1.4"/>`,
    link: `<path ${LINE} d="M6.6 9.4a3 3 0 0 0 4.3 0l2.6-2.6a3 3 0 1 0-4.3-4.3L8 3.7M9.4 6.6a3 3 0 0 0-4.3 0L2.5 9.2a3 3 0 1 0 4.3 4.3L8 12.3"/>`,
    person: '<circle cx="6.4" cy="4.8" r="2.9"/><path d="M1.2 14c0-2.9 2.2-4.9 5.2-4.9s5.2 2 5.2 4.9z"/><path d="M12.9 3.4v4.8M10.5 5.8h4.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    hash: `<path ${LINE} d="M6.2 2L4.8 14M11.2 2L9.8 14M2.4 5.6h11.6M2 10.4h11.6"/>`,
    eyeoff: `<path ${LINE} d="M6.4 3.9A7 7 0 0 1 8 3.7c4 0 6.5 4.3 6.5 4.3a11 11 0 0 1-1.8 2.2M9.9 11.9a6 6 0 0 1-1.9.4C4 12.3 1.5 8 1.5 8a11 11 0 0 1 2.7-2.9M6.7 6.7a1.8 1.8 0 0 0 2.6 2.6M2.4 2.4l11.2 11.2"/>`,
    palette: '<path fill-rule="evenodd" d="M8 1.5a6.5 6.5 0 0 0 0 13c1 0 1.5-.7 1.5-1.5 0-.9-.7-1.2-.7-1.9 0-.6.5-1 1.2-1h1.6a2.9 2.9 0 0 0 2.9-2.9C14.5 4 11.6 1.5 8 1.5zM4.6 6.9a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zM6.3 3.8a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zM10 3.8A1.1 1.1 0 1 0 10 6a1.1 1.1 0 0 0 0-2.2z"/>',
    bell: `<path ${LINE} d="M8 1.9a4 4 0 0 1 4 4c0 3.300 1.300 4.600 1.300 4.600H2.700S4 9.200 4 5.900a4 4 0 0 1 4-4zM6.600 13.200a1.500 1.500 0 0 0 2.800 0"/>`,
    crown: '<path d="M2.200 12.600L1.300 4.700l3.700 2.600L8 2.600l3 4.700 3.700-2.600-.9 7.900z" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>',
    plus: `<path ${LINE} d="M8 2.6v10.8M2.6 8h10.8"/>`,
    close: `<path ${LINE} d="M3.4 3.4l9.2 9.2M12.6 3.4l-9.2 9.2"/>`,
    check: `<path ${LINE} d="M2.8 8.4l3.4 3.4 7-7.6"/>`,
    pen: `<path ${LINE} d="M10.6 2.4l3 3L5.4 13.6l-3.6.6.6-3.6zM8.9 4.1l3 3"/>`,
    copy: `<rect ${LINE} x="5.4" y="5.4" width="9" height="9" rx="1.8"/><path ${LINE} d="M10.6 5.2V3.4a1.8 1.8 0 0 0-1.8-1.8H3.4a1.8 1.8 0 0 0-1.8 1.8v5.4a1.8 1.8 0 0 0 1.8 1.8h1.8"/>`,
    trash: `<path ${LINE} d="M2.2 4.2h11.6M6 4V2.4a.8.8 0 0 1 .8-.8h2.4a.8.8 0 0 1 .8.8V4M3.6 4.4l.7 8.8a1.3 1.3 0 0 0 1.3 1.2h4.8a1.3 1.3 0 0 0 1.3-1.2l.7-8.8M6.5 7.2v4.2M9.5 7.2v4.2"/>`,
    world: `<circle ${LINE} cx="8" cy="8" r="6.3"/><path ${LINE} d="M1.8 8h12.4M8 1.8c2.2 2 2.9 4 2.9 6.2S10.200 12.200 8 14.200C5.800 12.200 5.100 10.200 5.100 8S5.800 3.800 8 1.800"/>`,
    camera: '<path fill-rule="evenodd" d="M5.700 2.600h4.600l1 1.700h1.600a1.600 1.600 0 0 1 1.600 1.600v5.900a1.600 1.600 0 0 1-1.600 1.600H3.100a1.600 1.600 0 0 1-1.600-1.600V5.900a1.600 1.600 0 0 1 1.600-1.600h1.600zM8 5.900a2.700 2.700 0 1 0 0 5.400 2.700 2.700 0 0 0 0-5.400z"/>',
    face: `<circle ${LINE} cx="8" cy="8" r="6.3"/><path ${LINE} d="M5.300 9.600c.6 1 1.600 1.500 2.700 1.500s2.100-.5 2.700-1.500M5.900 6.100v.4M10.100 6.100v.4"/>`,
    refresh: `<path ${LINE} d="M13.600 6.500A5.900 5.900 0 0 0 2.900 5.200M2.400 9.500a5.900 5.900 0 0 0 10.700 1.300M2.600 2v3.400H6M13.400 14v-3.400H10"/>`,
    home: `<path ${LINE} d="M1.900 7.500L8 2.200l6.100 5.300M3.700 6.500v6.300a1 1 0 0 0 1 1h6.600a1 1 0 0 0 1-1V6.500M6.500 13.600v-3.700h3v3.700"/>`,
    expand: `<path ${LINE} d="M9.800 2h4.200v4.200M6.200 14H2V9.800M14 2L9.400 6.600M2 14l4.600-4.600"/>`,
});

/** The picture's markup, or null when there is none of that name. */
export function picture(name) {
    return Object.hasOwn(PICTURES, name) ? `<svg class="stqa_svg" viewBox="0 0 16 16" aria-hidden="true">${PICTURES[name]}</svg>` : null;
}
