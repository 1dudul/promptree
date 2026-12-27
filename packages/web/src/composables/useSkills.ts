import { computed, ref, watch } from 'vue';
import { defaultSkillIds, isDomainSkill, isIntentSkill, skillsForIntent, type Intent, parseSkill, skillBudget, withSkills, type Skill, type SkillStage, type ChatMessage } from '@promptree/core';
import { useSettings } from './useSettings';

const { settings } = useSettings();
const rawSkills = import.meta.glob<string>('../../../../skills/*/SKILL.md', { eager: true, query: '?raw', import: 'default' });
const bundled = Object.entries(rawSkills).map(([path, raw]) => {
  const folder = path.split('/').at(-2)!;
  return parseSkill({ id: 'builtin:' + folder, folder, raw });
});
const builtins = bundled.filter(s => !isIntentSkill(s) && !isDomainSkill(s));
const priority = (s: Skill) => defaultSkillIds.includes(s.id) ? defaultSkillIds.indexOf(s.id) : defaultSkillIds.length;
builtins.sort((a,b) => priority(a) - priority(b));
const customKey = 'promptree_custom_skills_v1';
const selectionKey = 'promptree_skill_selection_v2';
function read(key: string) {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}
const custom = read(customKey);
const browser = ref<Skill[]>(Array.isArray(custom) ? custom.filter(s => typeof s?.content === 'string' && typeof s.name === 'string' && typeof s.id === 'string' && s.id.startsWith('local:')) : []);
const disk = ref<Skill[]>([]);
const available = computed(() => [...builtins, ...browser.value, ...disk.value]);
const saved = read(selectionKey);
const legacy = read('promptree_active_skills_v1');
const selected = ref<string[]>(Array.isArray(saved?.ids) ? saved.ids.filter((id: unknown) => typeof id === 'string' && (id.startsWith('builtin:') || saved.model === settings.modelRevision)) :
  Array.isArray(legacy) ? builtins.filter(s => legacy.includes(s.id)).map(s => s.id) : [...defaultSkillIds]);
export const activeSkills = computed(() => available.value.filter(s => selected.value.includes(s.id)));
const size = computed(() => activeSkills.value.reduce((n,s) => n + s.content.length, 0));
export const skillRevision = computed(() => JSON.stringify(activeSkills.value.map(s => s.id)));
const busy = ref(false);
const skipped = ref(0);
const notice = ref('');
const en = computed(() => settings.locale === 'en');
function select(ids: string[]) {
  selected.value = ids;
  try { localStorage.setItem(selectionKey, JSON.stringify({model: settings.modelRevision, ids})); }
  catch { notice.value = en.value ? 'Could not save selection' : '选择未能保存到本地'; }
}
watch(() => settings.modelRevision, () => {
  if (!selected.value.some(id => id.startsWith('local:'))) return;
  select(selected.value.filter(id => id.startsWith('builtin:')));
  notice.value = en.value ? 'Model changed. Re-enable local skills.' : '模型已切换，请重新勾选本地 Skills。';
}, {flush:'sync'});
async function refresh() {
  if (!window.promptree?.loadLocalSkills || busy.value) return;
  busy.value = true;
  try {
    const result = await window.promptree.loadLocalSkills();
    disk.value = result.files.map(parseSkill);
    skipped.value = result.skipped;
    if (activeSkills.value.length !== selected.value.length) {
      select(activeSkills.value.map(s => s.id));
      notice.value = en.value ? 'Missing or changed skills were disabled.' : '已停用被修改或移除的 Skills，请检查后重新勾选。';
    }
  } catch {
    disk.value = [];
    notice.value = en.value ? 'Failed to read local skills' : '读取失败，请刷新本地 Skills';
  } finally { busy.value = false; }
}
if (selected.value.some(id => id.startsWith('local:'))) void refresh();

export function skillMessages(messages: ChatMessage[], stage: SkillStage, intent?: Intent) {
  if (busy.value && activeSkills.value.length !== selected.value.length) throw Error('Loading Skills · 正在读取技能，请稍后重试');
  return withSkills(messages, skillsForIntent(activeSkills.value, bundled, intent, messages), stage);
}

export function useSkills() {
  function toggle(skill: Skill) {
    notice.value = '';
    if (selected.value.includes(skill.id)) return select(selected.value.filter(id => id !== skill.id));
    if (size.value + skill.content.length > skillBudget) {
      notice.value = en.value ? 'Selection exceeds 32,000 characters.' : '启用的规则合计不能超过 32,000 字符，请减少选择或精简正文。';
      return;
    }
    if (skill.content.trim()) select([...selected.value, skill.id]);
  }
  async function create(input: {name:string; description:string; content:string}) {
    let skill: Skill;
    if (window.promptree?.saveCustomSkill) {
      skill = parseSkill(await window.promptree.saveCustomSkill(input));
      disk.value.unshift(skill);
    } else {
      skill = { ...input, id: 'local:' + input.name };
      if (browser.value.some(s => s.id === skill.id)) throw Error('Duplicate');
      localStorage.setItem(customKey, JSON.stringify([skill, ...browser.value]));
      browser.value.unshift(skill);
    }
    return skill;
  }
  return { available, activeSkills, size, notice, skipped, busy, refresh, toggle, create };
}
