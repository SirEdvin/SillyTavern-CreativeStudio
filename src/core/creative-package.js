import { uid } from './bytes.js';
import { check, keys, idOf, pin, snapshot, resolve, emptyLibrary, save, validate } from './creative.js';

// Store only the chosen closure, never the account catalog or its discovery pointers.
export function withAccountSnapshot(lib, account, key) {
    const snapshots={...lib.snapshots};
    const copy=k=>{
        if(snapshots[k]) return;
        const d=snapshot(account,k);
        snapshots[k]=d;
        for(const child of [...d.refs??[],...d.requires??[],...d.decisions?.map(r=>r.use).filter(Boolean)??[],d.base].filter(Boolean)) copy(child);
    };
    copy(key);
    return {...lib,snapshots};
}
export function linkAccount(lib, account, key) {
    const root=snapshot(account,key);
    return save(withAccountSnapshot(lib,account,key),{version:1,id:uid('p'),revision:1,name:root.name,type:root.type??'Custom',refs:[key]});
}

export const entries = lib => Object.values(lib.heads).map(k=>snapshot(lib,k));
export const dependents = (lib,id) => entries(lib).filter(d=>d.id!==id && resolve(lib,pin(d)).paths[id]);
export function remove(lib,key) {
    const {id} = snapshot(lib,key), heads={...lib.heads};
    check(heads[id]===key,'Stale selection');
    const uses=dependents(lib,id);
    check(!uses.length,`Still required by ${uses.map(d=>d.name).join(', ')}`);
    delete heads[id];
    return {...lib,heads}; // keep historical snapshots for pinned cards
}

// Materialize just effective edges: never carry an excluded source or private ancestry.
export function pack(lib, roots) {
    const items=new Map();
    const selected=roots.map(key=>{
        const {nodes}=resolve(lib,key);
        const ids=new Set(nodes.map(d=>d.id));
        const visit=(k,rules)=>{
            const id=idOf(k);
            if(rules.has(id)) {
                k=rules.get(id);
                if(!k) return null;
                if(idOf(k)!==id) return visit(k,rules);
            }
            const {base,decisions,...d}=snapshot(lib,k);
            const next=new Map(rules);
            for(const r of decisions??[]) if(!next.has(r.target)) next.set(r.target,r.use);
            for(const field of ['refs','requires']) if(d[field]) d[field]=d[field].map(x=>visit(x,next)).filter(Boolean);
            if(decisions) d.decisions=[];
            if(d.incompatible) d.incompatible=d.incompatible.filter(x=>ids.has(x));
            const out=pin(d);
            items.set(out,d);
            return out;
        };
        return visit(key,new Map());
    });
    const pkg={version:1,roots:selected,items:[...items.values()]};
    unpack(pkg);
    return pkg;
}

function unpack(pkg) {
    keys(pkg,['version','roots','items']);
    check(pkg.version===1 && [pkg.items,pkg.roots].every(a=>Array.isArray(a)&&a.length&&a.length<=256) && new TextEncoder().encode(JSON.stringify(pkg)).length<=1000000,'Invalid or oversized package');
    const lib=emptyLibrary();
    for(const d of pkg.items) {
        validate(d);
        check(!d.base && !d.decisions?.length && !lib.snapshots[pin(d)],'Unexpected ancestry or duplicate');
        lib.snapshots[pin(d)]=d;
    }
    const used=new Set(pkg.roots.flatMap(k=>resolve(lib,k).nodes.map(pin)));
    check(used.size===pkg.items.length,'Unexpected unrelated material');
    return lib;
}

export function install(lib,pkg,scope,mode='reuse') {
    if(mode==='cancel') return lib;
    check(['p','a'].includes(scope) && ['reuse','copy','update'].includes(mode),'Choose destination');
    const source=unpack(pkg), mapped=new Map();
    let next=lib;
    function add(k) {
        if(mapped.has(k)) return mapped.get(k);
        const d={...snapshot(source,k)};
        for(const field of ['refs','requires']) if(d[field]) d[field]=d[field].map(add);
        const old=next.heads[d.id];
        if(mode==='copy'||d.id[0]!==scope||(old && old!==pin(d) && mode!=='update')) {
            d.id=uid(scope);d.revision=1;
        } else if(old && old!==pin(d)) d.revision=snapshot(next,old).revision+1;
        next=save(next,d);
        mapped.set(k,pin(d));
        return pin(d);
    }
    pkg.roots.forEach(add);
    return next;
}
