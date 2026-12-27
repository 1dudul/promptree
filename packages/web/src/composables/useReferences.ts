import { reactive } from 'vue';
import type { MapSource, SessionRecord } from '@promptree/core';

export type Attachment = {name:string; pages:MapSource[]; warning:string};
const createState = () => reactive({ files:[] as Attachment[], query:'', destination:'', online:false, busy:false, error:'', extra:'' });
// File text is intentionally session-scoped and never serialized with a backup.
const staging = new WeakMap<SessionRecord,ReturnType<typeof createState>>();
export function mapInputs(session: SessionRecord) {
  let value = staging.get(session);
  if (!value) {
    value = createState();
    staging.set(session,value);
  }
  return value;
}
export function inheritFiles(from:SessionRecord,to:SessionRecord) {
  const source = mapInputs(from);
  const target = mapInputs(to);
  target.files = [...source.files];
  target.extra = source.extra;
  target.destination = source.destination;
}

export const sourceBudget = 42000;
export function sizeOf(files:Attachment[]) {
  return files.flatMap(f=>f.pages).reduce((sum,p)=>sum+p.text.length,0);
}
export async function readAttachment(file: File, en:boolean, budget:number): Promise<Attachment> {
  if (file.size>16*1024*1024) throw Error(en?'Maximum 16 MB per file':'每份文件最大 16 MB');
  if (budget<=0) throw Error(en?'Text budget reached':'已达到资料字数上限');
  const name=file.name.slice(0,150);
  const pages:MapSource[]=[];
  let truncated=false, empty=0;
  const add=(text:string,title:string)=>{
    const clean=text.replace(/\0/g,'').trim();
    if(!clean){empty++;return;}
    if(clean.length>budget) truncated=true;
    const part=clean.slice(0,budget);
    if(part) pages.push({title,text:part});
    budget-=part.length;
  };
  if (/\.pdf$/i.test(file.name)) {
    const [pdfjs,worker] = await Promise.all([import('pdfjs-dist'),import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const task=pdfjs.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,disableFontFace:true});
    try {
      const doc=await task.promise;
      for(let i=1;i<=doc.numPages;i++) {
        if(i>100 || !budget){truncated=true;break;}
        const page=await doc.getPage(i);
        const {items}=await page.getTextContent();
        add(items.map(item=>'str' in item ? item.str+(item.hasEOL?'\n':'') : '').join(''),name+' · p.'+i);
        page.cleanup();
      }
    } catch {
      throw Error(en?'Cannot read this PDF. Check encryption or file integrity.':'无法读取 PDF，请检查是否加密或文件损坏。');
    } finally {await task.destroy();}
  } else if (/\.(txt|md|markdown|csv|json|log)$/i.test(file.name)) {
    const text=await file.text();
    if(text.includes('\0')||text.includes('\uFFFD')) throw Error(en?'Use UTF-8 text':'请使用 UTF-8 编码的文本');
    add(text,name);
  } else throw Error(en?'Use PDF, TXT, Markdown, CSV, JSON or LOG':'支持 PDF、TXT、Markdown、CSV、JSON 和 LOG');
  if(!pages.length) throw Error(en?'No text found. Run OCR on scanned PDFs first.':'未读到文字。扫描版 PDF 请先做 OCR 或粘贴原文。');
  return {name,pages,warning:[
    truncated?(en?'Truncated at text or page limit':'已达字数或页数上限，仅使用前部内容'):'',
    empty?(en?empty+' pages without text':empty+' 页无文字，已跳过'):'',
  ].filter(Boolean).join(' · ')};
}
