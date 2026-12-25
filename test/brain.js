'use strict';
// Scripted "AI" used by tests and the end-to-end run: answers each prompt type with valid JSON.
const fakeai = require('./fakeai');

function lessonFor(name) {
  return { name, what_is_it: `${name} is explained simply.`, analogy: 'like a kitchen', role_in_job: `Used for ${name} here.`, how_to_build: ['Install it', 'Configure it', 'Test it'], tiny_example: { title: 'Hello', language: 'js', code: "console.log('hi')", explanation: 'prints hi' }, difficulty: 'beginner', time_to_learn: '2 days', learn_next: [`${name} tutorial`], common_mistakes: ['skipping tests'] };
}

function brain(calls) {
  return (model, body) => {
    const text = body.contents[0].parts[0].text;
    calls.push(model);
    if (/Write three Upwork proposals/.test(text)) {
      const filler = 'I read your brief about the theme and the lead workflow. I would build the theme first, then connect the form to n8n so every lead is summarised, scored, saved in Airtable and posted to Slack. I test each step with sample leads before handover and leave you short notes on how to change things. ';
      return fakeai.gemOk(JSON.stringify({ client_rules: [{ type: 'other', text: 'Share similar work.' }], proposals: ['short', 'solver', 'friendly'].map((id) => ({ id, text: filler + filler + 'Can we talk this week?' })) }));
    }
    if (/<selected_text>/.test(text)) return fakeai.gemOk('## In one line\nIt connects apps.\n\n## Example\n```html\n<form action="/webhook"></form>\n```\n\n## Real-life example\nLike a doorbell.');
    if (/list every technical keyword/.test(text)) {
      return fakeai.gemOk(JSON.stringify({ job_title: 'WordPress theme + n8n AI automation', job_type: 'WordPress and automation', keywords: [
        { name: 'WordPress Theme', category: 'Web & CMS', importance: 3, why: 'the main deliverable', github_query: 'wordpress theme' },
        { name: 'AI automation', category: 'AI & Automation', importance: 3, why: 'lead enrichment', github_query: 'ai automation' },
        { name: 'n8n', category: 'AI & Automation', importance: 3, why: 'runs the workflow', github_query: 'n8n' },
        { name: 'RAG', category: 'AI & Automation', importance: 2, why: 'answers from PDFs', github_query: 'rag' },
        { name: 'Zorblax Framework', category: 'Other', importance: 1, why: 'invented by the AI', github_query: 'zorblax' },
      ] }));
    }
    if (/Teach me these keywords/.test(text)) {
      const names = [...text.matchAll(/^\d+\. (.+?)(?: \(in this job.*)?$/gm)].map((m) => m[1]);
      return fakeai.gemOk(JSON.stringify({ lessons: names.map(lessonFor) }));
    }
    if (/explain the whole job/.test(text)) return fakeai.gemOk(JSON.stringify({ overview: { plain_summary: 'The client wants a theme and a lead workflow.', client_wants: ['Custom theme', 'n8n workflow'], deliverables: ['Theme zip'], must_have_skills: ['PHP'], nice_to_have: [], budget_timeline: '$600 fixed, 3 weeks', experience_level: 'intermediate', complexity: { score: 3, reason: 'two systems' }, estimated_hours: { min: 20, max: 35, note: 'assumes design supplied' }, red_flags: ['No design files mentioned'], questions_for_client: ['Do you have a design?'], proposal_tips: ['Show a theme'] }, plan: { approach_summary: 'Build theme then workflow.', phases: [{ name: '1. Theme', goal: 'Build it', steps: ['Set up local WP'], tools: ['WordPress'], time: '1 week' }], testing_checklist: ['Mobile'], delivery_checklist: ['Zip'], risks: [{ risk: 'Scope creep', fix: 'Fixed list' }] } }));
    if (/how a free AI model/.test(text)) return fakeai.gemOk(JSON.stringify({ summary: 'AI speeds up the boring parts.', ai_approach: ['Read the brief', 'Generate scaffolding'], can_do: [{ task: 'Theme scaffold', how: 'Ask Gemini for template files', prompt_example: 'Create a WordPress theme skeleton...' }], workflow: ['Plan', 'Generate', 'Review'], free_tier_tips: ['Batch prompts'], human_must_check: ['Security'], limits: ['No design taste'], best_ai_for: 'Gemini free for scaffolding' }));
    if (/Explain this project for learning/.test(text)) return fakeai.gemOk(JSON.stringify({ purpose: 'A tiny demo project that prints text.', level: 'Beginner', who_for: 'Absolute beginners', how_it_works: ['Reads the entry file', 'Prints a message'], read_in_order: [{ file: 'README.md', why: 'Start here' }, { file: 'src/index.js', why: 'The whole program' }], skills_you_learn: ['JavaScript basics'], try_first: 'Run node src/index.js' }));
    return fakeai.gemOk('{}');
  };
}

module.exports = { brain, lessonFor };
