'use strict';
// Turn an analysis into a Markdown study sheet (for notes, or to paste into a proposal draft).

const li = (arr) => (arr && arr.length ? arr.map((x) => `- ${x}`).join('\n') : '- —');

function toMarkdown(a) {
  const o = a.overview || {};
  const p = a.plan || {};
  const ai = a.aiApproach || {};
  const out = [];
  out.push(`# ${a.title || 'Upwork job'}`);
  out.push(`_Analysed ${a.createdAt ? new Date(a.createdAt).toLocaleString() : ''} · explanation language: ${a.language || ''}_`);
  out.push('\n## What the client wants');
  out.push(o.plain_summary || '_not generated yet_');
  if (o.client_wants && o.client_wants.length) out.push('\n**Main demands**\n' + li(o.client_wants));
  if (o.deliverables && o.deliverables.length) out.push('\n**Deliverables**\n' + li(o.deliverables));
  if (o.budget_timeline) out.push(`\n**Budget / timeline:** ${o.budget_timeline}`);
  if (o.complexity) out.push(`**Complexity:** ${o.complexity.score}/5 — ${o.complexity.reason || ''}`);
  if (o.red_flags && o.red_flags.length) out.push('\n**Watch out**\n' + li(o.red_flags));
  if (o.questions_for_client && o.questions_for_client.length) out.push('\n**Questions to ask the client**\n' + li(o.questions_for_client));

  const pr = a.proposals;
  if (pr && pr.variants.length) {
    out.push('\n## Proposals');
    pr.variants.forEach((v, i) => out.push(`\n### ${v.title}${pr.selected === i ? ' (chosen)' : ''}\n\n${v.text}`));
  }

  out.push('\n## Keywords and lessons');
  for (const k of a.keywords || []) {
    const l = k.lesson || {};
    out.push(`\n### ${k.name}  _(${k.category || 'Other'})_`);
    if (l.what_is_it) out.push(l.what_is_it);
    if (l.analogy) out.push(`\n_Think of it like:_ ${l.analogy}`);
    if (l.role_in_job) out.push(`\n**Role in this job:** ${l.role_in_job}`);
    if (l.how_to_build && l.how_to_build.length) out.push('\n**How to build / use it**\n' + l.how_to_build.map((x, i) => `${i + 1}. ${x}`).join('\n'));
    const ex = l.tiny_example;
    if (ex && ex.code) out.push(`\n**Tiny example — ${ex.title || ''}**\n\`\`\`${ex.language || ''}\n${ex.code}\n\`\`\`\n${ex.explanation || ''}`);
    if (l.learn_next && l.learn_next.length) out.push('\n**Search for:** ' + l.learn_next.join(' · '));
  }

  out.push('\n## How to complete this job');
  if (p.approach_summary) out.push(p.approach_summary);
  for (const ph of p.phases || []) out.push(`\n### ${ph.name}${ph.time ? ` (${ph.time})` : ''}\n${ph.goal || ''}\n${li(ph.steps)}${ph.tools && ph.tools.length ? `\n_Tools:_ ${ph.tools.join(', ')}` : ''}`);
  if (p.testing_checklist && p.testing_checklist.length) out.push('\n**Testing checklist**\n' + li(p.testing_checklist));
  if (p.delivery_checklist && p.delivery_checklist.length) out.push('\n**Delivery checklist**\n' + li(p.delivery_checklist));

  out.push('\n## How AI (Gemini and others) can help');
  if (ai.summary) out.push(ai.summary);
  if (ai.ai_approach && ai.ai_approach.length) out.push('\n**How the AI would approach it**\n' + ai.ai_approach.map((x, i) => `${i + 1}. ${x}`).join('\n'));
  for (const c of ai.can_do || []) out.push(`\n- **${c.task}** — ${c.how}${c.prompt_example ? `\n  - Prompt: \`${c.prompt_example}\`` : ''}`);
  if (ai.human_must_check && ai.human_must_check.length) out.push('\n**You must check yourself**\n' + li(ai.human_must_check));

  out.push('\n---\n_Original job post_\n\n```\n' + (a.jobText || '') + '\n```');
  return out.join('\n') + '\n';
}

module.exports = { toMarkdown };
