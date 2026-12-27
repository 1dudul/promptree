import { createNodeId, type FeatureNode, type SessionRecord } from '@promptree/core';

// Editable offline example. Creating it never opts a session into model calls.
export function openPlayerExample(session: SessionRecord, en: boolean) {
  const text = (zh: string, english: string) => en ? english : zh;
  function node(label: string, idea: string, prompt: string, children: FeatureNode[] = []): FeatureNode {
    return { id: createNodeId(), label, idea, originalIdea: idea, prompt, children, checked: true, expanded: true };
  }
  const seek = node(text('进度条', 'Seek bar'), text('暂停时也能拖动', 'Seek while paused'),
    text('允许在播放和暂停时拖动进度条。松手时跳转至目标时间，保留原有播放状态。', 'Allow seeking during playback and while paused. On release, jump to the target without changing the playback state.'));
  const lyrics = node(text('歌词', 'Lyrics'), text('像 KTV 那样逐字变色', 'Highlight each word like karaoke'),
    text('按照逐字时间标记依次高亮歌词，跳转后立即同步到新的播放位置。', 'Highlight each word as it is sung. After a seek, immediately update the highlighted word.'));
  lyrics.clarification = {
    status: 'pending', multiple: false,
    question: text('只有逐行时间信息时，歌词怎么显示？', 'What if only line timestamps are available?'),
    options: en ? ['Highlight the current line', 'Show plain lyrics'] : ['按行高亮', '只显示普通歌词'],
  };
  const suggestion=node(text('接着听','Resume later'),text('下次打开时，从上次听到的地方继续','Continue from the last position next time'),
    text('重新打开播放器时，允许从上次离开的曲目和位置继续播放。','Offer to resume the last track at the saved position when the player reopens.'));
  suggestion.checked=false;
  suggestion.pendingIdea='suggestion';
  suggestion.suggestionReason=text('长音频听到一半退出时，可以省去下次拖动查找的时间。','Useful when returning to a long recording after an interruption.');
  session.title = text('音乐播放器', 'Music player');
  session.rawInput = text('做一个本地音乐播放器', 'Build a local music player');
  session.language = en ? 'en' : 'zh';
  session.scenario = 'idea';
  session.layout = 'map';
  session.tree = [
    node(text('播放控制', 'Playback'), text('暂停、继续和跳转', 'Pause, resume and seek'),
      text('播放本地音乐，支持暂停和从当前位置继续播放。', 'Play local music with pause and resume from the current position.'), [seek]),
    node(text('曲库', 'Library'), text('文件夹里的歌都放在一起', 'All my local tracks together'),
      text('将用户选择的本地文件夹中的歌曲汇总为曲库。', 'Collect songs from the selected local folders into a single library.')),
    lyrics,
    suggestion,
    node(text('收藏', 'Favorites'), text('点爱心收藏喜欢的歌', 'Tap a heart to save a song'),
      text('点击歌曲旁的爱心将该歌曲加入收藏列表。', 'Add a song to favorites when its heart icon is clicked.')),
  ];
  session.relations = [{ id: createNodeId('rel'), fromId: seek.id, toId: lyrics.id, type: 'dataflow', label: text('播放位置', 'Position') }];
  session.treeDirty = true;
  session.updatedAt = Date.now();
}
