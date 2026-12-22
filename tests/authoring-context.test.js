import { test } from 'node:test';
import assert from 'node:assert/strict';

import { registry, changeLibrary } from '../src/ai/authoring-library.js';
import { resolveAuthoring, contributions } from '../src/ai/authoring-context.js';
const shared = {id:'module:shared',name:'Shared',version:1,general:'SECOND',fields:{ mes_example:'EXAMPLES',first_mes:'HELLO' }};
const profile = name => ({id:'profile:'+name,name,version:1,modules:['module:studio-craft',shared.id],general:'LAST'});
test('ordered shared links, scope, edit, dependency guard and unlink', () => {
    const one=profile('One'), two=profile('Two'), items=[shared,one,two];
    const request = (lib,p) => contributions(resolveAuthoring(registry(lib),p,'sfw'),'rewrite-field',['first_mes'],'');
    assert.match(request(items,one),/Craft[\s\S]*SECOND[\s\S]*HELLO[\s\S]*LAST/);
    assert.doesNotMatch(request(items,one),/EXAMPLES/);
    const updated=changeLibrary(items,{...shared,general:'REVISED'});
    for (const p of [one,two]) assert.match(request(updated,p),/REVISED/);
    assert.throws(() => changeLibrary(items,shared,true),/One.*Two/);
    assert.throws(() => registry([{...one,modules:[shared.id,shared.id]},shared]));
    assert.doesNotMatch(request([{...one,modules:[]}],one),/Craft|SECOND/);
});
