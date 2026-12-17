const attributes = ['Posture', 'Support', 'Placement', 'Orientation', 'Clothing', 'Action', 'Expression'];
export const sceneFields = ['environment', 'objects', 'contact',
    ...['user', 'character'].flatMap(role => attributes.map(key => role + key))];
export const confidenceLevels = ['established', 'tentative'];
export const factLimit = 300;

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validFact = fact => record(fact) && Object.keys(fact).length === 2 && confidenceLevels.includes(fact.confidence)
    && typeof fact.value === 'string' && fact.value.trim().length > 0 && fact.value.length <= factLimit;

export function validSceneState(state) {
    return record(state) && Object.entries(state).every(([field, fact]) => sceneFields.includes(field) && validFact(fact));
}

export function applySceneChanges(previous, update) {
    const invalid = new Error('Invalid physical scene update. No image request was sent.');
    if (!record(update) || Object.keys(update).length !== 2 || typeof update.reset !== 'boolean'
        || !Array.isArray(update.changes) || update.changes.length > sceneFields.length) throw invalid;
    const state = update.reset ? {} : { ...previous };
    const seen = new Set();
    for (const change of update.changes) {
        if (!record(change)) throw invalid;
        const { field, op, ...fact } = change;
        if (!sceneFields.includes(field) || seen.has(field)) throw invalid;
        seen.add(field);
        if (op === 'clear' && !Object.keys(fact).length) delete state[field];
        else if (op === 'set' && validFact(fact)) state[field] = fact;
        else throw invalid;
    }
    if (!validSceneState(state)) throw invalid;
    return state;
}
