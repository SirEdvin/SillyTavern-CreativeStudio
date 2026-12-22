import { precedingFields } from '../core/field-context.js';
import { stableStringify, hashString } from '../core/bytes.js';
import { authoringContent } from '../core/content.js';
import { partsFor } from './authoring-library.js';
import { controls, answers } from './authoring-parameters.js';
import { selectEntries } from './authoring-references.js';
import { applies } from './authoring-validation.js';

export function resolveAuthoring(map, assignment, level, choices = {}, draw = Math.random) {
    const parts = partsFor(map,assignment.id);
    const profile = parts.at(-1);
    const content = authoringContent(level,profile.rating);
    const list = controls(parts);
    const values = answers(list,assignment.values);
    const sections = parts.flatMap(p => p.sections ?? []);
    return { parts, profile, content, list, values, sections, choices, draw, manual:assignment.manual ?? {}, revision:hashString(stableStringify(parts)) };
}

export function contributions(ctx, stage, targets, input) {
    const out = [];
    const active = ctx.list.filter(c => Object.hasOwn(ctx.values,c.key) && applies(c,stage,targets));
    const cues = [input,...active.map(c => ctx.values[c.key])].join('\n');
    for (const p of ctx.parts) {
        const lines = [p.general, p.stages?.[stage]];
        if (stage === 'blueprint') for (const s of p.sections ?? []) lines.push(`${s.key} (${s.name}): ${s.instruction}`);
        for (const f of new Set(targets)) if (p.fields?.[f]) lines.push(`${f}: ${p.fields[f]}`);
        for (const c of active.filter(c => c.owner === p.id)) lines.push(`Parameter ${c.label}: ${JSON.stringify(ctx.values[c.key])} ${c.guidance ?? ''}`);
        for (const g of p.groups ?? []) {
            if (!applies(g,stage,targets)) continue;
            const id = `${p.id}/${g.key}`;
            const keys = g.strategy === 'keyword' ? selectEntries(g,cues) :
                ctx.choices[id] ??= selectEntries(g,cues,ctx.manual[id],ctx.draw);
            if (!keys.length) continue;
            const selected = keys.map(key => {
                const e = g.entries.find(e => e.key === key);
                if (!e) throw new Error(`Missing selection in ${g.name}. Start a new run.`);
                return e.text;
            });
            const label = g.kind === 'example' ? 'Illustrative examples (not facts; do not copy)' : 'Knowledge (reference only)';
            const block = `${label} — ${g.name}: ${g.guidance ?? ''}\n${JSON.stringify(selected)}`;
            if (block.length > 12000) throw new Error(`Reduce group ${g.name} to 12000 characters including labels.`);
            lines.push(block);
        }
        if (lines.some(Boolean)) out.push(`${p === ctx.profile ? 'Profile' : 'Module'} — ${p.name}:\n${lines.filter(Boolean).join('\n')}`);
        if (out.join('\n').length > 32000) throw new Error(`Reduce guidance or groups in ${p.name} (${(p.groups ?? []).map(g => g.name).join(', ')}): 32000 characters total.`);
    }
    return out.join('\n\n');
}

export function planBasis(ch, writer) {
    return hashString(stableStringify([ch.id,ch.card.data,ch.voiceDirection,ch.concept,ch.authoring,ch.remix,writer.revision,writer.values,writer.content]));
}

export function compatiblePlan(ch, writer, args = {}) {
    if (!ch?.plan || ch.plan.basis !== planBasis(ch,writer)) return null;
    if (args.field && args.field !== 'alternate_greetings') return null;
    if (args.contextFields && precedingFields('alternate_greetings').some(([key]) => !args.contextFields.includes(key))) return null;
    return ch.plan;
}
