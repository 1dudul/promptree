import { ref, shallowRef } from 'vue';
import { contextCandidates, memoryScope, readMemory, type MemoryItem, type PersonalContext, type SessionRecord } from '@promptree/core';
import {useSettings} from './useSettings';

const key = 'promptree_context_v1';
function load() {
  try { return readMemory(JSON.parse(localStorage.getItem(key) ?? '[]')); }
  catch { return []; }
}
export const memory = ref<MemoryItem[]>(load());
export const managing = ref(false);
export function saveMemory(items:MemoryItem[]) {
  const list=readMemory(items);
  if (list.length) localStorage.setItem(key,JSON.stringify(list));
  else localStorage.removeItem(key);
  memory.value=list;
}
export function forgetDraft(s: SessionRecord) {
  if (s.project?.root) return;
  const list=memory.value.filter(i=>i.scope!==memoryScope(s));
  if (list.length!==memory.value.length) saveMemory(list);
}
type Operation='map'|'optimize'|'explore'|'change';
export const contextRequest=shallowRef<{
  sessionId:string; revision:string; items:MemoryItem[]; purpose:Operation; count:number;
  finish:(value?:PersonalContext)=>void;
}>();
export async function requestContext(s:SessionRecord,purpose:Operation,revision:string,text=s.rawInput,count=1) {
  const {settings}=useSettings();
  if (contextRequest.value || revision!==settings.modelRevision) return;
  const items=contextCandidates(memory.value,s,text);
  if (!items.length) return {} as PersonalContext;
  return new Promise<PersonalContext|undefined>(resolve=>{
    const finish=(value?:PersonalContext)=>{
      if (contextRequest.value?.finish===finish) contextRequest.value=undefined;
      resolve(revision===settings.modelRevision ? value : undefined);
    };
    contextRequest.value={sessionId:s.id,revision,items,purpose,count,finish};
  });
}
