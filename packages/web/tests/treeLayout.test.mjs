// node --test packages/web/tests/treeLayout.test.mjs (Node 22.18+)
import assert from 'node:assert/strict';
import test from 'node:test';
import {computeHorizontalTreeLayout, computeMindMapLayout} from '../src/utils/treeLayout.ts';

const node = (label, idea=label, children=[]) => ({
  id:label, label, idea, prompt:idea, checked:true, expanded:true, children,
});
const title='《运动控制系统》备考';
const branches=[
  node('学习起点','课上几乎没听，需要先摸清我会什么。'),
  node('复习依据','从现有资料和考试范围入手',[
    node('用我的资料'), node('对照考试范围'),
  ]),
  node('怎么带学','根据我的回答决定讲什么',[
    node('先提问','每次只问一题，等我回答再继续。'),
    node('答错后再讲','找出我没理解的那一步，结合例子解释。'),
    {...node('换题自测'),checked:false,pendingIdea:'suggestion'},
  ]),
];

test('short thoughts only appear once and longer ideas have space for two lines',()=>{
  const {nodes}=computeHorizontalTreeLayout(title,branches);
  assert.equal(nodes[0].label,title);
  const lookup=label=>nodes.find(n=>n.label===label);
  assert.equal(lookup('用我的资料').preview,undefined);
  assert.equal(lookup('先提问').previewLines,2);
  assert.ok(lookup('先提问').height>lookup('用我的资料').height);
  assert.equal(lookup('换题自测').checked,false);
});

test('pending questions show the actual question and hide unconfirmed descendants',()=>{
  const q='Which section of the course should we start with?';
  const pending={...node('Study materials','placeholder',[node('hidden')]),checked:false,
    pendingIdea:'question',clarification:{question:q,status:'pending',options:[]}};
  const {nodes}=computeMindMapLayout('Motion control exam',[pending]);
  assert.equal(nodes.length,2);
  assert.equal(nodes[1].preview,q);
  assert.equal(nodes[1].previewLines,2);
  assert.equal(nodes[1].labelLines,2);
  assert.equal(nodes[1].hasChildren,false);
});

test('folding to one side preserves parentage and order on a narrow canvas',()=>{
  const wide=computeMindMapLayout(title,branches,{width:1380,height:670});
  const narrow=computeMindMapLayout(title,branches,{width:710,height:670});
  const portrait=computeMindMapLayout(title,branches,{width:330,height:570});
  assert.ok(wide.nodes.some(n=>n.left));
  assert.ok(!narrow.nodes.some(n=>n.left));
  assert.deepEqual(portrait.nodes.map(n=>n.id),wide.nodes.map(n=>n.id));
  assert.ok(portrait.nodes.every((n,i)=>!i || n.y>portrait.nodes[i-1].y));
  assert.ok(portrait.nodes.every(n=>n.x+n.width<=portrait.nodes[0].x+330));
  assert.deepEqual(narrow.nodes.map(n=>n.id),wide.nodes.map(n=>n.id));
  assert.deepEqual(narrow.edges.map(e=>e.id),wide.edges.map(e=>e.id));
  for(const {nodes,edges} of [wide,narrow,portrait]) {
    assert.equal(edges.length,nodes.length-1);
    for(const [i,a] of nodes.entries()) for(const b of nodes.slice(i+1)) {
      assert.ok(a.x+a.width<=b.x || b.x+b.width<=a.x || a.y+a.height<=b.y || b.y+b.height<=a.y,
        a.label+' overlaps '+b.label);
    }
  }
});
