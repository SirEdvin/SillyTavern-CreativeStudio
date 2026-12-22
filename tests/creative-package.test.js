import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/core/creative.js';
import * as P from '../src/core/creative-package.js';
const d={version:1,revision:1,name:'Tea',id:'p_tea',category:'Voice',text:'Kind'};
const species={version:1,revision:1,name:'Species',type:'Species',id:'p_s',refs:[C.pin(d)]};
const one={...species,id:'p_one',type:'Character',refs:[C.pin(species)]},two={...one,id:'p_two'};
const l=[d,species,one,two,{...d,id:'p_flat',text:'PRIVATE'}].reduce(C.put,C.emptyLibrary());
const pack=()=>P.pack(l,[C.pin(one),C.pin(two)]);
test('promotion closure, shared dependencies, independent copy and deletion',()=>{
    const a=P.install(C.emptyLibrary(),pack(),'a','copy');
    assert.equal(Object.keys(a.heads).length,4);
    assert.doesNotMatch(JSON.stringify(a),/PRIVATE|p_tea/);
    const keys=Object.values(a.heads);
    const voice=keys.find(k=>a.snapshots[k].category);
    assert.throws(()=>P.remove(a,voice),/required/);
    assert.equal(P.remove(l,l.heads.p_flat).heads.p_flat,undefined);
    const copy=P.install(C.emptyLibrary(),P.pack(a,[voice]),'p','copy');
    const local=Object.values(copy.snapshots)[0];
    C.save(copy,{...local,text:'different',revision:2});
    assert.equal(a.snapshots[voice].text,'Kind');
    assert.equal(P.install(l,pack(),'p','cancel'),l);
});
test('package conflict options, correct remapping and atomic validation',()=>{
    assert.deepEqual(P.install(l,pack(),'p'),l);
    const conflict=C.save(C.emptyLibrary(),{...d,text:'different'});
    const copied=P.install(conflict,pack(),'p');
    assert.equal(C.resolve(copied,copied.heads.p_one).facts[0].text,'Kind');
    assert.equal(Object.keys(copied.heads).length,5);
    const updated=P.install(conflict,pack(),'p','update');
    assert.equal(updated.snapshots[updated.heads.p_tea].revision,2);
    for(const bad of [{version:9},{script:'hi'},JSON.parse('{"__proto__":1}'),{refs:['https://example.invalid']},{text:'x'.repeat(2000000)}]) {
        const pkg=pack();pkg.items[pkg.items.length-1]={...pkg.items.at(-1),...bad};
        assert.throws(()=>P.install(conflict,pkg,'p'));
        assert.equal(Object.keys(conflict.heads).length,1);
    }
});
