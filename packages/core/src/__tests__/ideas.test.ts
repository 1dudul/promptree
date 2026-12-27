import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyIdeaWording,
  canApplyDirectly,
  impactContext,
  impactMessages,
  applyMapChanges,
  buildDecomposeTreeMessages,
  mapMessages,
  parseMapChanges,
  parseTreeDecomposeOutput,
  preservesSections,
  previewPrompt,
  reconcileTree,
  type SessionRecord,
} from '../index.js';

const input = 'Design a music player';
const lyrics = {
  id: 'lyrics',
  label: 'Lyrics',
  idea: 'Show lyrics like karaoke',
  prompt: 'Highlight each word in {{song}} as it is sung.',
};
function sample() {
  const { nodes: tree, relations } = parseTreeDecomposeOutput(JSON.stringify({ nodes: [lyrics] }));
  return { tree, relations, rawInput: input, scenario: 'idea', language: 'en' } as SessionRecord;
}

test('one generation request asks for both texts, while output uses only the prompt', () => {
  const [system, user] = buildDecomposeTreeMessages({ rawInput: input, templateId: 'feature' });
  assert.match(system.content, /"idea":/);
  assert.match(system.content, /"prompt":/);
  assert.deepEqual(JSON.parse(user.content), { input });
  const s = sample();
  assert.equal(s.tree[0].originalIdea, lyrics.idea);
  assert.equal(s.tree[0].idea, lyrics.idea);
  assert.ok(previewPrompt(s).includes(lyrics.prompt));
  assert.ok(!previewPrompt(s).includes(lyrics.idea));
  const [guide, message] = mapMessages(s, 'Make the words blue', lyrics.id, true);
  assert.match(guide.content, /"idea"/);
  const context = JSON.parse(message.content).nodes[0];
  assert.equal(context.idea, lyrics.idea);
  assert.equal(context.prompt, lyrics.prompt);
});

test('only accepted changes update the thought and exact instruction, keeping the first version independent', () => {
  const s = sample();
  const n = s.tree[0];
  const instruction = 'I want blue, like on my TV.';
  const edit = {
    kind: 'edit', id: n.id, idea: 'Highlight in blue', prompt: 'Highlight each word in {{song}} in blue.',
    originalIdea: 'model cannot rewrite history', lastInstruction: 'never trust model metadata',
  };
  const add = { kind: 'add', id: n.id, label: 'Fallback', idea: 'Line by line', prompt: 'Fall back to line timing.' };
  const changes = parseMapChanges(JSON.stringify({ changes: [edit, add] }), s, n.id);
  assert.equal(n.idea, lyrics.idea);
  applyMapChanges(s, changes.slice(0, 1), instruction);
  assert.equal(n.children.length, 0);
  assert.equal(n.idea, edit.idea);
  assert.equal(n.originalIdea, lyrics.idea);
  assert.equal(n.lastInstruction, instruction);
  assert.equal(n.prompt, edit.prompt);
  assert.equal(n.originalPrompt, lyrics.prompt);
  const followup = 'When word timing is missing, use lines.';
  applyMapChanges(s, changes.slice(1), followup);
  assert.equal(n.children[0].originalIdea, add.idea);
  assert.equal(n.children[0].lastInstruction, followup);
  assert.ok(previewPrompt(s).includes(add.prompt));
  assert.ok(!previewPrompt(s).includes(followup));

  // Older providers and accepted linked changes can supply only the new prompt.
  applyMapChanges(s, [{ kind: 'edit', id: n.id, prompt: 'Refresh blue words after seeking in {{song}}.' }]);
  assert.equal(n.idea, n.prompt);
  assert.equal(n.originalIdea, lyrics.idea);
  assert.equal(n.originalPrompt, lyrics.prompt);
  assert.equal(n.lastInstruction, instruction);
});

test('confirmed ideas survive remapping without replacing the first wording', () => {
  const s = sample();
  const n = s.tree[0];
  n.clarification = { question: 'Color?', status: 'pending', options: ['Blue', 'Green'], multiple: false };
  const chosen = { kind: 'answer', id: n.id, idea: 'Blue lyrics', answer: 'Blue', prompt: 'Blue lyrics for {{song}}' };
  applyMapChanges(s, parseMapChanges(JSON.stringify({ changes: [chosen] }), s, n.id, true));
  const fresh = parseTreeDecomposeOutput(JSON.stringify({ nodes: [{ ...lyrics, idea: 'Green' }] }));
  const merged = reconcileTree(s.tree, s.relations, fresh).nodes[0];
  assert.equal(merged.originalIdea, lyrics.idea);
  assert.equal(merged.idea, chosen.idea);
  assert.equal(merged.prompt, chosen.prompt);
  assert.equal(merged.clarification?.answer, chosen.answer);
});

test('older idea responses stay readable, existing prompt splits stay verbatim', () => {
  const response = JSON.stringify({ nodes: [{ label: 'A', prompt: 'Source', children: ['fragment'] }] });
  const { nodes } = parseTreeDecomposeOutput(response);
  assert.equal(nodes[0].idea, 'Source');
  assert.equal(nodes[0].children[0].idea, 'fragment');
  const split = parseTreeDecomposeOutput(response, false);
  assert.ok(preservesSections('Source fragment', split.nodes));
  const s = { ...sample(), scenario: 'rewrite' as const, tree: split.nodes };
  applyMapChanges(s, [{ kind: 'edit', id: s.tree[0].id, idea: 'Ignored', prompt: 'Edited source' }]);
  assert.equal(s.tree[0].idea, undefined);
  assert.equal(s.tree[0].children[0].idea, undefined);
  assert.deepEqual(previewPrompt(s).split(/\s+/), ['Edited', 'source', 'fragment']);
});

test('one request may polish an eligible source even when the idea has no neighbors', () => {
  const s = sample(), n = s.tree[0];
  n.prompt = n.idea = 'Show {{song}} for 20 seconds, never upload it.';
  const input = n.idea;
  const ctx = impactContext(s, [{id:n.id, polish:true}])!;
  assert.ok(ctx);
  assert.match(impactMessages(ctx, true)[0].content, /wording/);
  const send = (prompt:string) => applyIdeaWording(JSON.stringify({wording:[{id:n.id,prompt}]}),s,ctx,[]);
  for (const bad of [input.replace('20','25'), input.replace('never ',''), input.replace('{{song}}','it'), input + ' Play it 3 times.']) {
    assert.equal(send(bad), 0);
    assert.equal(n.prompt, input);
  }
  const polished = 'Display {{song}} for 20 seconds. Never upload it.';
  n.decision = 'locked';
  assert.equal(send(polished),0);
  n.decision = 'auto';
  assert.equal(send(polished),1);
  assert.equal(n.idea,input);
  assert.equal(n.prompt,polished);
  assert.equal(send(input.replace('Show','Render')),0);
});

test('a review never overwrites the related node, pending choice, or explicitly drafted prompt', () => {
  const s = sample(), n = s.tree[0];
  n.idea = n.prompt = '播放歌曲';
  const other = {...n, id:'neighbor',label:'Other'};
  s.tree.push(other);
  const raw = JSON.stringify({wording:[n,other].map(x=>({id:x.id,prompt:'请播放歌曲。'}))});
  const inspect = impactContext(s,[{id:n.id,manual:true}])!;
  assert.equal(applyIdeaWording(raw,s,inspect,[]),0);
  const ctx = impactContext(s,[{id:n.id,polish:true}])!;
  n.clarification = {question:'哪首歌？',options:[],multiple:false,status:'pending'};
  assert.equal(applyIdeaWording(raw,s,ctx,[]),0);
  delete n.clarification;
  n.prompt = '用户手写的成稿';
  assert.equal(applyIdeaWording(raw,s,ctx,[]),0);
  assert.equal(other.prompt, '播放歌曲');
});

test('only an explicit single-node revision without constraint drift can skip review', () => {
  const s = sample(), n = s.tree[0];
  const edit = {kind:'edit' as const,id:n.id,idea:'Karaoke lyrics',prompt:'Highlight each word in {{song}} during playback.'};
  const raw = JSON.stringify({direct:true,changes:[edit]});
  assert.equal(canApplyDirectly(raw,s,n.id,[edit]),true);
  assert.equal(canApplyDirectly(raw,s,'other',[edit]),false);
  const injected={...edit,prompt:'Use React to highlight each word in {{song}}.'};
  assert.equal(canApplyDirectly(JSON.stringify({direct:true,changes:[injected]}),s,n.id,[injected]),false);
  assert.equal(canApplyDirectly(raw,s,n.id,[{...edit,prompt:'Add another 30 seconds.'}]),false);
  assert.equal(canApplyDirectly(raw,s,n.id,[{...edit,kind:'add',label:'New'}]),false);
  assert.equal(canApplyDirectly(JSON.stringify({direct:true,changes:[edit,edit]}),s,n.id,[edit]),false);
  assert.equal(canApplyDirectly(JSON.stringify({changes:[edit]}),s,n.id,[edit]),false);
});
