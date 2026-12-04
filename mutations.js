// Helpers for watching lists that other code redraws.

// Its own elements whose inside it rewrites (a translation put in a label or a stand-in)
const OWN_INSIDE = ['stqa_tr_label', 'stqa_tr_standin'];
const ownClass = element => [...(element?.classList ?? [])].some(cls => cls.startsWith('stqa_'));
const isOwnNode = node => node.nodeType === Node.ELEMENT_NODE && (ownClass(node) || Boolean(node.id?.startsWith('stqa_')));

/** Whether a batch of changes only added / removed this extension's own elements (so watchers don't feed each other). */
export function onlyOwnChanges(records) {
    // (What changes inside one of its own elements, its text too, is its own as well)
    return records.every(record => (OWN_INSIDE.some(cls => record.target?.classList?.contains(cls)) || [...record.addedNodes, ...record.removedNodes].every(isOwnNode))
        && (record.addedNodes.length > 0 || record.removedNodes.length > 0));
}
