import test from 'node:test';
import assert from 'node:assert/strict';
import { inferIntent, intents, isIntent, type Intent } from '../intent.js';

test('only the eight supported intent identifiers are accepted from a provider', () => {
  assert.equal(new Set(intents).size, 8);
  for (const id of intents) assert.ok(isIntent(id));
  for (const value of ['TASK', 'unknown', '', ['task'], null, 1, {}, undefined]) {
    assert.equal(isIntent(value), false);
  }
});

const examples: Record<Intent, string[]> = {
  task: ['帮我做一个番茄钟', '完成25年电赛E题', 'Build a timer with a pause button.'],
  knowledge: ['为什么人越长大，感觉时间过得越快？', '用日常例子解释一下{{概念}}', 'How do tides work?'],
  discussion: ['你觉得 AI 会取代程序员吗？', '我们是不是偏离目标了？', 'What’s your take on remote work?'],
  decision: ['你觉得我该换工作吗？', '预算有限，笔记本和台式机怎么选？', 'Should I rent or buy?'],
  creative: ['帮我想几个不落俗套的故事开头', '为这家店取个名字', 'Brainstorm names for a tiny bookshop.'],
  emotional: ['为什么我总是对什么事情都提不起兴趣？', '我今天很难过，陪我聊聊', 'I’m feeling overwhelmed.'],
  reflection: ['帮我了解自己真正想要什么', '为什么我总是拖到最后才开始？', 'Why do I keep avoiding conflict?'],
  casual: ['今天过得怎么样？', '随便聊聊吧', 'Hey, how’s it going?'],
};
for (const intent of intents) {
  test('local fallback recognizes ' + intent + ' in Chinese and English', () => {
    for (const prompt of examples[intent]) assert.equal(inferIntent(prompt), intent, prompt);
  });
}

test('the expected response matters more than the topic or quoted content', () => {
  assert.equal(inferIntent('帮我把“我今天有点孤独，先别给建议”翻译成英文，保留口语感。'),'task');
  assert.equal(inferIntent('潮汐是不是因为月亮把水吸走了？能不能给小学生讲讲？'),'knowledge');
  assert.equal(inferIntent('请写一篇关于如何面对孤独的文章'), 'task');
  assert.equal(inferIntent('你能帮我翻译“我最近很焦虑，别给我建议”吗？'), 'task');
  assert.equal(inferIntent('Please translate “I feel sad, just listen.”'), 'task');
  assert.equal(inferIntent('你怎么看待孤独？'), 'discussion');
  assert.equal(inferIntent('你好，孤独感是怎么形成的？'), 'knowledge');
  assert.equal(inferIntent('我觉得孤独，想请你帮我梳理自己的感受。'), 'reflection');
  assert.equal(inferIntent('我在犹豫要不要辞职，现在只想有人听我说。'), 'emotional');
  assert.equal(inferIntent('我想写一部短剧，有什么新鲜的点子？'), 'creative');
  assert.equal(inferIntent('Explain {{why do I}} to me.'), 'knowledge');
});

test('a vague question is not forced into a task or an assumed personal issue', () => {
  assert.equal(inferIntent('那然后呢？'), 'casual');
  assert.equal(inferIntent('  '), 'casual');
});
