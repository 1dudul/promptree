import { isGuidedLearning } from './skills.js';
import { splitBilingual } from './output-language.js';
import type { SessionRecord } from './types.js';

const genericLabel = /^(?:我的想法|我需要的帮助|先确认一下|原始目标|我的需求|my idea|kind of help|clarify first|original goal)$/i;

export function readMapTitle(value: unknown) {
  if (typeof value !== 'string') return;
  const title=value.trim();
  if (title && title.length<=64 && !genericLabel.test(title) && !/[\r\n{}<>]/.test(title)) return title;
}

/** Only the temporary purpose picker may be replaced wholesale. A regular
 * clarification belongs to its branch. Support untouched pre-upgrade pickers. */
export function openingAnswer(s: Pick<SessionRecord,'tree'|'relations'|'rawInput'|'scenario'|'mapSources'|'intake'|'dismissedIdeas'>) {
  if (s.scenario!=='idea' || s.tree.length!==2 || s.relations.length || s.mapSources?.length || s.intake || s.dismissedIdeas?.length) return;
  const [goal,choice]=s.tree, q=choice.clarification;
  if (!choice.openingQuestion && !(genericLabel.test(goal.label) && genericLabel.test(choice.label))) return;
  if (!q?.answer || q.status!=='answered' || goal.clarification || goal.confirmedIdea || goal.idea!==s.rawInput.trim() || choice.idea!==q.answer) return;
  if (s.tree.some(n=>!n.checked || n.pendingIdea || n.children.length || n.evidence || n.lastInstruction || n.criteria?.length || n.files?.length || (n.decision && n.decision!=='auto'))) return;
  return {question:q.question,answer:q.answer};
}

export const compositionGuide = [
  'Write the message the user will actually send. Turn meta requests such as “让 AI 看我的资料” or “get the AI to review my notes” into a direct request addressed to the recipient. Preserve quotations, third-party instructions and the author’s voice.',
  'For a multi-part need, compose the whole request first, then divide it into nonoverlapping editable clauses. The checked fragments in reading order must already sound like ONE finished prompt. Use each stated condition to change a recipient action, including how to start or respond when its outcome changes. A method can make an existing request actionable without adding a new deliverable. Do not choose an unrequested method for the user.',
  'Protect meaningful unknowns. Never turn an inferred preference, deadline, experience level, supplied file or exam topic into a fact. Use conditional wording where it helps. Do not run this process on a simple self-contained question, greeting, or exact transformation.',
].join(' ');

export function learningGuide(text:string, map:boolean):string {
  if (!isGuidedLearning(text)) return '';
  return [
    'Guided learning: distinguish planning, interactive tutoring and a specific explanation. Honour the selected mode. Missing classes does not establish zero knowledge. Anchor the first useful step in the named course and the learner’s own materials or scope when mentioned. If the TARGET tutor is to use materials later, the prompt can ask for missing material conditionally. Do not claim to have read anything. Do not infer a pass target or grade from wanting to revise. Do not invent dates, chapters, formulas or test formats.',
    'When the learner asks to be questioned first, make the interaction executable: pick an approachable starting question, pause for the learner’s answer before explaining, then use their reasoning to locate and teach the first missed step. Give a small hint if stuck. No questions with their own answers, fake quotes or fixed lesson script. Keep requests for plans or explanations in their own mode.',
    map ? 'Organize distinct facts and the requested teaching process into concrete branches. Split the first question and response into child steps when independently editable. Offer at most one specific useful extension (such as trying a changed condition) as an unchecked suggestion with a reason. Do not import it into the checked message. Omit generic directions. If the learner already specified the help, purpose is clear.' : 'A good rewrite lets the tutor start appropriately, respect the learner’s pace and adapt to the reply. Keep unrelated extensions in advice. Do not turn a fragment into a complete teaching plan.',
  ].join(' ');
}

export const mapWritingGuide = [
  'Supply mapTitle in the labels language naming the actual subject and goal (prefer <=16 Chinese characters or 7 English words). Labels must be scannable actions or decisions, e.g. 先问后讲 or CSV 去重, never 我的想法, 我需要的帮助, 需求, Context, or Step 1. Use a short idea to show what was said, and a polished prompt to show how to act on it.',
  'Let the content determine the number of branches. For rich requests group by independent constraints or decisions. Children carry substeps or cases. A lone simple question stays simple. Never add a heading-only node or mirror the hierarchy with redundant links. Do not link successive sentences in one conversation.',
].join(' ');

export function wantsQuestions(text:string){
  if (/(?:不要|不用|无需|不想|别|禁止|不必)[^。，,！.!?？\n]{0,5}(?:问|出题|考我)|\b(?:don't|do not|never|without) (?:ask|quiz|question)|\bno questions/i.test(text)) return false;
  return /先(?:提问|向我提问|问我|考我|出题)|等我(?:作?答|回)|边问边讲|一问一答|每次问我|ask me .{0,28}first|one question at a time|wait for my (?:answer|reply)/i.test(text);
}

/** Override edit-distance heuristics only for an explicit interactive lesson. */
export const tutorRevision = [
  'The author chose interactive tutoring. Operationalize the loop IN the candidate. Simply paraphrasing “ask me and then explain” or adding “wait” leaves a critical gap.',
  'Show how to choose an opening question using the stated learning goal. One diagnostic question means one small step. Avoid a bundle of subquestions or revealing the solution before waiting. Use the learner’s reasoning to find the first missing step and teach it with the supplied material if any. Include a different next move if the learner is right. Do not describe an improvement in the evaluation unless its words are actually present in the candidate.',
  'When ready, begin with just one short question on a single point. No recap, formulas or second subquestion before the learner’s first attempt. Keep existing limits on length and pace, named materials, course and prior experience. Add no syllabus, invented exercise, exam date, role biography or mandatory tests.',
].join(' ');

export function isPlaceholderMap(labels:string[]) {
  return labels.length>0 && labels.every(label=>genericLabel.test(label.trim()));
}

// Check operational promises, not the length or the presence of a particular lesson template.
export function tutoringGap(input:string, draft:string): string | undefined {
  if (!isGuidedLearning(input)) return;
  const missingClass=/没(?:有)?(?:听|上过?课)|缺课|missed (?:the |most |all )?(?:class|lecture)/i;
  const noKnowledge=/我(?:是|现在|目前|基本|完全|几乎|的基础是)*(?:零基础|没有(?:任何)?基础|什么都不会)|\bi (?:know nothing|have no (?:background|knowledge))/i;
  const parts=splitBilingual(draft);
  const versions=parts?[parts.zh,parts.en]:[draft];
  for(const p of versions){
    if(/考试|快考|备考|\bexam\b/i.test(input)) {
      for(const type of [/期末|\bfinal(?:s| exam)\b/i,/期中|\bmidterm\b/i,/补考|\bresit\b/i]) {
        if(type.test(p) && !type.test(input)) return 'Keep the exam type unspecified.';
      }
    }
    if(missingClass.test(input) && !noKnowledge.test(input) && noKnowledge.test(p)) return 'Missing classes is not a claim of zero knowledge.';
    if(!wantsQuestions(input)) continue;
    if(/让\s*(?:ai|人工智能)|(?:资料|范围|课件).{0,4}还没(?:有)?(?:发|给|提供给)我|\b(?:have|get|let) (?:the )?ai\b/i.test(p)) return 'Address the tutor directly.';
    if(!/问|出.{0,5}题|考我|提.{0,6}题|\b(?:ask|question|quiz|pose|problem)\b/i.test(p) ||
       !/等(?:待)?我|等到我|待我|我(?:作?答|回答|回复).{0,8}(?:再|之后|后)|收到我|\b(?:wait|pause|until I|after I|once I|after my|before explaining)\b/i.test(p)) return 'Ask a question, then wait for my reply before teaching.';
    if(/讲解|解释|explain/i.test(input) && !/讲|解释|分析|点拨|引导|纠正|指出|说明|explain|walk me|show|teach|guide|clarify/i.test(p)) return 'Use the learner’s reply to explain the first difficult step.';
    if(/资料|材料|课件|讲义|materials|notes/i.test(input) && !/资料|材料|讲义|教材|课件|笔记|materials?|notes|slides|handout|textbook|resources/i.test(p)) return 'Use my materials.';
    if(/考试范围|考纲|exam scope|syllabus/i.test(input) && !/范围|考纲|大纲|考试内容|考点|scope|syllabus|coverage|covered|exam topics|outline/i.test(p)) return 'Limit topic selection to the exam scope.';
  }
}
