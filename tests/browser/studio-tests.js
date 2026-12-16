// Full shell with isolated files, cache and host. No live requests.
import { mountStudio, unmountStudio, openStCharacter } from '../../src/ui/app.js';
import { getStudioRuntime } from '../../src/st/studio-runtime.js';
import { createStorage } from '../../src/st/storage.js';
import { createProject, newCharacter, newLorebookArtifact } from '../../src/core/project.js';

const root = document.querySelector('#cs-root');
const f = window.fixture = { calls: [], unexpected: [], closed: 0, mode: 'server', files: new Map(), downloads: [], openStCharacter };
const ctx = f.ctx = { mainApi: 'openai', characters: [], extensionSettings: {}, getRequestHeaders: () => ({}),
    generateRaw: async args => { f.calls.push(args); return JSON.stringify(await f.answer(args)); } };
window.SillyTavern = { getContext: () => ctx };
window.fetch = async url => {
    if (url === '/api/users/me') return Response.json({ handle: 'fixture' });
    if (url.startsWith('/user/files/')) return new Response(null, { status: 404 });
    f.unexpected.push(url); throw Error('Unexpected request: ' + url);
};
const blobs = new Map(), create = URL.createObjectURL;
URL.createObjectURL = blob => { const url = create(blob); blobs.set(url, blob); return url; };
HTMLAnchorElement.prototype.click = function () { f.downloads.push(blobs.get(this.href)); };
const { env, store } = await getStudioRuntime();
const cache = new Map();
Object.assign(env.storage, createStorage({
    upload: async (name, data) => {
        if (f.mode !== 'server') throw Error('offline');
        f.files.set('user/files/' + name, Uint8Array.from(atob(data), c => c.charCodeAt(0)));
        return 'user/files/' + name;
    },
    fetch: async path => f.files.has(path) ? new Response(f.files.get(path)) : new Response(null, { status: 404 }),
    cache: { getItem: async k => structuredClone(cache.get(k)), setItem: async (k, v) => {
        if (f.mode === 'failed') throw Error('quota');
        cache.set(k, structuredClone(v));
    } },
}));
env.prompt = async () => 'Fresh';
const source = createProject('Harbor'), kit = newCharacter('Kit'), mira = newCharacter('Mira');
source.characters.push(kit, mira);
source.lorebooks.push(newLorebookArtifact('Shoals'));
for (const c of source.characters) c.links.lorebooks = [source.lorebooks[0].id];
mira.card.data.description = 'She survived a shipwreck.';
const other = createProject('Other');
await env.storage.saveProject(other);
store.reset(source);
await env.flush();
const mount = () => mountStudio(root, { onClose: () => { f.closed++; unmountStudio(root); } });
Object.assign(f, { env, store, source, other, kit, mira, mount, createProject });
await mount();
const tick = () => new Promise(resolve => setTimeout(resolve, 70));
const $ = selector => root.querySelector(selector);
const button = (text, selector = 'button') => [...root.querySelectorAll(selector)].find(b => b.textContent.trim().startsWith(text));
const check = (ok, message) => { if (!ok) throw Error(message); };
async function click(el) { (typeof el === 'string' ? button(el) : el).click(); await tick(); }
async function choose(name) { await click($('.cs-projsw-btn')); await click(button(name, '.cs-projsw-item')); }
async function switches() {
    await click(button('Mira', '.cs-character-tile'));
    const edit = notes => store.update(p => ({ ...p, notes, modified: new Date().toISOString() }));
    edit('keep'); f.mode = 'failed';
    const before = store.get();
    await choose('Other'); await click('Cancel');
    check(store.get() === before && store.canUndo() && $('.cs-main').textContent.includes('Mira'), 'lost selection or undo');
    await choose('Other'); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' })); await tick();
    check(!$('.cs-modal') && store.get() === before && !f.closed, 'dismissal');
    await choose('New project'); edit('later'); await click('Discard unsaved edits');
    check(store.get().notes === 'later', 'stale discard');
    const load = env.storage.loadProject;
    env.storage.loadProject = async () => { throw Error('broken'); };
    await choose('Other'); check(store.get().notes === 'later' && $('.cs-toast').textContent.includes('broken'), 'load failed');
    let release;
    env.storage.loadProject = () => new Promise(resolve => { release = resolve; });
    await choose('Other'); await choose('New project'); await click('Discard unsaved edits');
    release(other); await tick(); env.storage.loadProject = load;
    check(store.get().name === 'Fresh' && $('.cs-save').textContent.includes('Save failed'), 'initial save or stale open');
    await choose('Other'); f.mode = 'server'; await click('Retry');
    check(store.get().id === other.id && env.saveState().where === 'server', 'retry');
    edit('local'); f.mode = 'browser'; await choose('Harbor'); await click('Continue with browser copy');
    check(store.get().id === source.id && (await load(other.id)).notes === 'local', 'local continuation');
    edit('again'); f.mode = 'failed';
    const dt = new DataTransfer(); dt.items.add(new File([JSON.stringify(other)], 'project.studio.json'));
    $('.cs-studio').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt })); await tick(); await click('Cancel');
    check(store.get().notes === 'again' && store.canUndo(), 'cancelled drop');
    const list = env.storage.listProjects;
    env.storage.listProjects = () => new Promise(resolve => { release = resolve; });
    openStCharacter('late.png'); await click(button('Mira', '.cs-character-tile'));
    release([{ id: other.id, stAvatars: ['late.png'] }]); await tick(); env.storage.listProjects = list;
    check(store.get().id === source.id && !$('.cs-modal') && $('.cs-main').textContent.includes('Mira'), 'late shortcut');
}
async function bulk() {
    f.mode = 'server';
    const writes = [];
    const mixed = { ...source, qrSets: [{ id: 'q', data: { version: 2, name: 'Sail', qrList: [] } }] };
    store.reset(mixed); await tick(); await click('Home');
    let worlds = null;
    ctx.getWorldInfoNames = () => { if (!worlds) throw Error('lookup'); return worlds; };
    ctx.loadWorldInfo = async () => ({ entries: {}, marker: 'live' });
    ctx.saveWorldInfo = async name => writes.push(name);
    window.quickReplyApi = { listSets: () => ['Sail'], settingsUi: { importSingleQrSet: async () => { writes.push('qr'); throw Error('refused'); } } };
    await click('Use in SillyTavern');
    check(button('Run').disabled && $('.cs-modal').textContent.includes('Cannot verify'), 'unknown target');
    await click($('.cs-modal input')); check(!button('Run').disabled, 'exclude unknown');
    worlds = ['Shoals']; await click('Retry lookup'); await click($('.cs-modal input'));
    const text = $('.cs-modal').textContent;
    for (const word of ['Replace World Info', 'Restorable live backup', 'Create character Mira', 'Replace Quick Reply', 'No live backup']) check(text.includes(word), word);
    for (const box of root.querySelectorAll('.cs-modal input[aria-label^="Create character"]')) await click(box);
    const { saveSnapshot, listSnapshots } = env.storage;
    env.storage.saveSnapshot = async () => { throw Error('offline'); };
    await click('Run 2'); check(!writes.length && $('.cs-modal [role=alert]'), 'snapshot failure');
    env.storage.saveSnapshot = async () => ({ id: 'missing' });
    await click('Retry'); check(!writes.length && $('.cs-modal [role=alert]'), 'missing listing');
    env.storage.saveSnapshot = async () => { worlds = []; return { id: 'changed' }; };
    env.storage.listSnapshots = async () => [{ id: 'changed' }];
    await click('Retry'); check(!writes.length && $('.cs-modal [role=alert]').textContent.includes('targets'), 'changed target');
    worlds = ['Shoals']; env.storage.saveSnapshot = saveSnapshot; env.storage.listSnapshots = listSnapshots;
    await click('Retry');
    check(writes.join() === 'Shoals,qr' && store.get().liveBackups.at(-1).data.marker === 'live', 'live backup and selected writes');
    check(button('Run').disabled && $('.cs-modal').textContent.includes('refused'), 'partial failure cannot replay');
    await click(button('Close', '.cs-modal-foot button'));
    await click('Use in SillyTavern');
    env.storage.saveSnapshot = async () => { store.reset(other); return { id: 'late' }; };
    await click('Run'); check(writes.length === 2, 'project changed');
    env.storage.saveSnapshot = saveSnapshot;
    delete window.quickReplyApi;
}

async function backup() {
    store.reset(source); await tick();
    await click('Project details'); await click('Download private');
    const warning = $('.cs-modal').textContent;
    check(warning.includes('editing conversations') && warning.includes('World Info') && !f.downloads.length, 'privacy warning');
    await click(button('Close', '.cs-modal-foot button'));
    const history = store.get().history;
    store.update(p => ({ ...p, lorebooks: [...p.lorebooks, newLorebookArtifact('SHOALS')] })); await tick();
    await click('Download private'); await click('Build & download');
    check(!f.downloads.length && store.get().history === history && $('.cs-modal [role=alert]').textContent.includes('Rename'), 'collision wrote output');
    store.undo(); await tick(); await click('Build & download');
    await restoreDownload();
}

async function restoreDownload() {
    check(f.downloads.length === 1, 'private ZIP');
    await click(button('Close', '.cs-modal-foot button'));
    const dt = new DataTransfer(); dt.items.add(new File(f.downloads, 'backup.zip'));
    $('.cs-studio').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt })); await tick();
    check(store.get().id !== source.id && store.get().characters[1].id === mira.id, 'restored copy');
}

async function miraJourney() {
    const describe = () => store.get().characters[1].card.data.description;
    const entry = () => store.get().lorebooks[0].data.entries[0];
    const openMira = () => click(button('Mira', '.cs-character-tile'));
    const review = () => click($('.cs-tab[title="Adjust with AI"]'));
    function type(selector, value) {
        const field = $(selector);
        field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const story = 'Mira survived a shipwreck at Grey Shoals.';
    f.answer = () => ({ mode: 'move', reply: 'Review the move.', edits: [
        { target: 'description', text: 'Survivor' },
        { target: 'newEntry:0', comment: 'Wreck', key: ['shipwreck'], content: story },
    ] });
    await openMira();
    type('[data-card-field=description] textarea', story); await tick();
    await review();
    type('.cs-adjust textarea', 'Move the shipwreck into lore'); await tick();
    f.mode = 'failed';
    await click(button('Send', '.cs-adjust button'));
    check(button('Apply changes') && describe() === story && !entry(), 'premature change');
    await choose('Other');
    check(store.get().id === source.id && store.canUndo() && $('.cs-adjust-review'), 'lost review on save failure');
    f.mode = 'server'; await click(button('Retry', '.cs-modal button'));
    check(store.get().id === other.id, 'retry did not switch');
    await choose('Harbor');
    await click('Project details'); await click('Download private'); await click('Build & download');
    await restoreDownload();
    await openMira(); await review();
    check($('.cs-adjust-review').textContent.includes(story) && !entry(), 'missing restored review');
    await click('Apply changes');
    check(describe() === 'Survivor' && entry()?.content === story, 'partial approval');
    const original = await env.storage.loadProject(source.id);
    check(original.adjustmentChats[mira.id].preview && !original.lorebooks[0].data.entries[0], 'changed original');
    store.undo(); await tick();
    check(describe() === story && !entry() && !button('Apply changes'), 'partial undo or revived draft');
    ctx.getWorldInfoNames = () => [];
    ctx.saveWorldInfo = async () => f.unexpected.push('world write');
    await click('Home'); await click('Use in SillyTavern');
    f.mode = 'failed'; await click('Run');
    check($('.cs-modal [role=alert]')?.textContent.includes('Snapshot preflight stopped'), 'did not block apply');
    check(!f.unexpected.length && f.calls.length === 1 && f.calls[0].jsonSchema.name === 'character_adjustment', 'unexpected requests');
}

await tick();
f.ready = true;
if (location.search === '?mira') {
    await miraJourney();
    document.title = 'PASS';
}
if (location.search === '?test') {
    await switches();
    await bulk();
    await backup();
    check(!f.unexpected.length && !f.calls.length, 'unexpected host calls');
    document.title = 'PASS';
}
