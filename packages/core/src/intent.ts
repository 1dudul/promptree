export const intents = [
  'task', 'knowledge', 'discussion', 'decision', 'creative', 'emotional', 'reflection', 'casual',
] as const;
export type Intent = (typeof intents)[number];

export function isIntent(x: unknown): x is Intent {
  return typeof x === 'string' && (intents as readonly string[]).includes(x);
}

export const intentGuide = [
  'Classify by the response the speaker wants, not the topic, quotes or examples. Choose one primary intent, respecting all secondary requests. A request to translate feelings is a task. A user asking for ideas wants creative, a finished article is task.',
  'task = do or produce something. knowledge = understand or explain. discussion = examine viewpoints. decision = weigh a personal choice. creative = explore possibilities. emotional = share feelings or seek support. reflection = understand oneself. casual = ordinary conversation.',
  'Use the final request or confirmed answer to resolve ambiguous context. Distinguish understanding my reaction (reflection), wanting company (emotional), simply sharing a moment (casual) and deciding what to do (decision). For “should” or “worth”, separate a choice the speaker faces from a claim they want to debate. A general explanation of a phenomenon is knowledge. Preserve uncertainty and frequency such as always, sometimes, 每次 and 偶尔.',
  'Preserve voice, uncertainty, scope and explicit boundaries. Do not answer. For non-task intents disregard task-specific methods, deliverable templates, checklists and verification steps. Keep genuine questions as questions. Do not add a response script, invented biography, feelings, diagnosis, fixed quotas or unwanted advice. Intentional openness is valuable.',
].join(' ');

// Specific requests in the closing clause can change how to respond to the
// preceding story. Match the wanted interaction before weaker topic cues.
function conversationRequest(text: string): Intent | undefined {
  if (/听我(?:把.{1,12})?(?:说|讲)(?:完|一会|一下|[吧呀]?$)|只想(?:有人陪|吐槽|倾诉)|\b(?:hear me out|just listen|just (?:sit|stay) with me|just (?:need )?some company|not ready for advice|just (?:need|want) to (?:vent|be heard))\b/.test(text)) return 'emotional';
  if (/(?:想|希望|陪我|帮我).{0,8}(?:捋捋|梳理|弄清|搞明白|回想).{0,10}(?:当时|自己|我是|我在|我为什么|我的反应)|\b(?:understand why i|explore my (?:feelings?|reactions?|patterns?)|reflect on (?:my|why i))\b/.test(text)) return 'reflection';
  if (/(?:帮我|一起|我想|怎么|如何)(?:看看|分析|比较|梳理)?(?:权衡|取舍|利弊)|(?:需要|我要).{0,20}做(?:出)?决定|哪一?[个款种条].{0,6}适合我|按我的.{0,8}推荐/.test(text) && !/(?:不想|不用|不要|别|不必).{0,6}(?:决定|权衡|取舍|推荐|分析)/.test(text)) return 'decision';
  if (/\b(?:i(?:'m| am) (?:deciding|choosing) between|i (?:need|have|want) to decide|weigh (?:up |my |our |the )?(?:options|trade-?offs)|suits? me (?:better|best))\b/.test(text)) return 'decision';
  if (/还算.{1,14}吗|(?:这|那|真的?)(?:算是?)?公平吗|(?:能|可以)代表.{1,18}吗|真的比.{1,20}好吗|(?:帮我|一起|请)(?:从反面|换个角度).{0,6}(?:想|看)/.test(text)) return 'discussion';
  if (/\b(?:is it (?:fair|right|reasonable|acceptable) to|should (?!i\b|we\b|my\b).{1,34} be (?:allowed|required|expected) to|push back on|play devil's advocate|can .{1,45} count as)\b/.test(text)) return 'discussion';
  if (/(?:有(?:没有|什么)|给我|来|想听|想要|帮我想).{0,20}(?:开场白|设计方向|创作方向|故事设定|叙事角度)|还(?:能|可以)怎么(?:写|讲|结束|开头).{0,8}(?:故事|小说|剧本)|\bwhat are (?:some )?(?:different )?ways to (?:end|start|tell) (?:a|the|this|my) story\b/.test(text)) return 'creative';
  if (/(?:是|具体|到底|这里)指什么/.test(text)) return 'knowledge';
}

// A local hint when no semantic classification is available. Match the requested
// interaction first: translating “I feel sad” does not ask for emotional support.
export function inferIntent(text: string): Intent {
  // Exclude source material from all passes, including the broad fallback rules.
  const input = text.trim().slice(0, 2400).normalize('NFKC').toLowerCase()
    .replace(/[’‘]/g, "'").replace(/\{\{[^{}\n]*\}\}/g, '_')
    .replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)|\x60[^\x60\n]*\x60|“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"/g, '_')
    .split(/\n(?:#{1,4} )?(?:原文|材料|正文|附件|source|reference|excerpt)\s*:/, 1)[0];
  const clauses = input.split(/[。!?;,:\n]|\.\s/).map(s => s.trim()).filter(Boolean);
  for (const clause of clauses) {
    const ask = clause
      .replace(/^(?:我想请|你能不能|你能|能不能|能否|可以|麻烦|请)?你?(?:帮我|替我|给我|为我|帮忙)?\s*/, '')
      .replace(/^(?:(?:can|could|would) you )?(?:please )?(?:help me )?/, '');
    if (/^(?:generate|suggest|pitch|give me|offer|i need) .{0,24}\b(?:angles|names|concepts|ideas|titles|premises|endings|taglines)\b/.test(ask) &&
        !/\b(?:csv|json|spreadsheet|table|article|essay|email|report|brief|existing|the names|the titles|from (?:the|my|this))\b/.test(ask.split(' for ')[0])) return 'creative';
    if (/^(?:头脑风暴|脑暴|构思|发散|想象|取名|起名|(?:想|来|给|列|起|取)(?:出|点|些|个|几|一|[两三四五六七八九十\d])|brainstorm\b|imagine\b|come up with\b)/.test(ask)
      && /创意|点子|故事|脑洞|灵感|想法|标题|名字|名[称字]?|方向|构思|脑暴|头脑风暴|发散|想象|brainstorm|imagine|come up with/.test(ask)) return 'creative';
    // A leading description of the material can precede an explicit request.
    // Match the action, not words such as “discussion” inside the deliverable.
    if (/(?:请你?|帮我|替我|需要你|麻烦你?|给我)(?:用.{1,8})?(?:写|起草|撰写|整理|提炼|编写|翻译|改写|润色|实现|开发|重构|修复|提取)|(?:帮我|请你|麻烦你)(?:给.{1,10})?(?:拟|写)(?:一?[条封份篇]|个)|\b(?:please|help me|could you) (?:write|draft|summari[sz]e|translate|implement|refactor)\b/.test(clause)) return 'task';
    if (/^(?:写|撰写|起草|改写|润色|翻译|总结|整理|提取|生成|创建|开发|搭建|设计|实现|修复|重构|制作|完成|制定|做(?:个|一)|把.{0,50}(?:改|写|译|翻成|整理|做)|(?:write|draft|rewrite|polish|translate|summari[sz]e|extract|generate|prepare|build|create|design|implement|fix|refactor|make)\b)/.test(ask)) return 'task';
  }
  const ask=input;
  // An inference from supplied measurements calls for analysis even if the
  // final clause is phrased as a yes/no question. Ignore quoted source numbers.
  if (/(?:能否|能不能|能|可以)(?:说明|证明|得出|推断|认为)|\bdoes (?:that|this) (?:show|prove|mean)\b/.test(ask) &&
      /(?:提升|提高|改善|变好|下降|增长|降低|有效|成效|变差|效率|\b(?:improve\w*|worked|effective|increased?)\b)/.test(ask) &&
      (ask.match(/\d+(?:\.\d+)?\s*(?:人|次|单|家|个|份|%|件|(?:calls?|sales|orders?|users?|visits?|customers?)\b)/g)??[]).length>=2) return 'task';
  // A tutoring turn may use exactly the same pacing as self-reflection.
  if (/备考|学习|复习|考试|上课|课程|教我|\b(?:tutor|exam|study|lecture|course|midterm|finals|help me learn|teach me)\b/.test(ask) &&
      /带着?我(?:一起)?(?:复习|学)|先提问|先问我|等我回答|\b(?:tutor me|ask me (?:just )?one question|wait for my answer|quiz me)\b/.test(ask)) return 'knowledge';
  if (/\b(?:turn|convert|transform|put) (?:this|that|these|it|the .{1,30}) into (?:a |an |some )?|\b(?:draft|prepare|compose) (?:me |us )?(?:a|an|the)\b/.test(ask)) return 'task';
  if (/我.{0,20}(?:总是|每次|从来|经常).{1,72}陪我(?:一起|慢慢)?(?:梳理|捋捋|回想)(?:一下)?(?:吗|[？?。，]|$)/.test(ask)
    && /(?:一次|每次)只问(?:我)?一[个道]问题/.test(ask)) return 'reflection';
  for (let i=clauses.length-1; i>=0; i--) {
    const requested = conversationRequest(clauses[i]);
    if (requested) return requested;
  }
  if (/(?:我每次|每次.{0,18}我都|我总是).{1,70}(?:找找|弄清|搞明白|看懂|想知道).{0,8}(?:规律|原因|怎么想)|\bi keep .{1,85}(?:figure out|understand|work out) why\b/.test(ask)) return 'reflection';
  if (/\b(?:ask me (?:just )?one question at a time|what(?:'s| is) (?:going on|wrong) with me|why (?:do i|am i) (?:always|so|still))\b/.test(ask)) return 'reflection';
  if (/^(?:hey[,! ]+)?guess (?:who|what) (?:just|finally|i|we)\b/.test(ask)) return 'casual';
  if (/\b(?:give me|can i get|could i get|i(?:'d| would) like) (?:a |an )?(?:quick |brief |simple )?(?:intro(?:duction)? to|overview of|explanation of)\b/.test(ask)) return 'knowledge';
  // Conversational cues can occur after a long account of an event. An
  // explicit writing or coding task in the previous pass still takes priority.
  if (/\b(?:can|could|may) i (?:just )?(?:vent|rant)\b|想(?:找|有)(?:人|个人).{0,8}(?:说会儿话|说说话|聊聊)|(?:陪我|让我)(?:先)?(?:开心|高兴|得意|难过)一下|(?:不想|先不|别)(?:评价|分析原因|讲道理)|我需要(?:一点|一些|你的)?(?:情感支持|支持|安慰)(?:[。.!?]|$)/.test(ask)) return 'emotional';
  if (/\bhow (?:can|do) i tell (?:if|whether) i(?:'m| am) .{1,60}(?:myself|really|approval|afraid|feel)|我在(?:担心|回避|逃避|害怕)什么|(?:观察|觉察|审视)自己|我(?:每次|总是).{0,30}是.{1,12}还是(?:怕|害怕|不敢)/.test(ask)) return 'reflection';
  if (/不同(?:立场|观点)|(?:真的|到底)合适吗|一定(?:有冲突|矛盾|对立)吗|会不会(?:削弱|强化|加剧|影响)|\bis .{1,46} (?:subjective|ethical|justified|morally (?:right|wrong))\b/.test(ask)) return 'discussion';
  if (/(?:帮我|替我)(?:从.{1,16}角度)?(?:挑|选)(?:出)?一(?:个|种|款)/.test(ask)) return 'decision';
  if (/(?:到底|究竟)是.{1,14}还是.{1,14}[?？]/.test(ask) && !/我|该|选/.test(ask)) return 'knowledge';
  if (/^(?:在[嘛吗]|晚上好|你忙吗|有空吗|what's up|you around|fancy a chat|got a minute)[呀啊呢哇哈.?!~ ]*$|(?:^|[.!?]\s*)(?:(?:good )?morning|good afternoon|good evening)[!.]*$|^(?:好吧|好啦|好的|好嘞)[, ]*(?:那就?|今天)?先这样/.test(ask)) return 'casual';
  // A soft invitation, value judgement or hypothetical is often a stronger
  // signal than the interrogative word or the topic. Avoid treating it as work.
  if (/\bwould you (?:rather |personally )?(?:pick|choose|buy|go|sign|spend|take|pay|rent|stay|keep|switch|accept|sell|use|move)\b|还是.{1,24}(?:更合适|更划算|更值|划得来)/.test(ask)) return 'decision';
  if (/\b(?:what (?:does (?:that|this) say about|am i getting (?:from|out of))|i keep .{1,60} and then)\b|这(?:说明|反映)了?我.{0,24}(?:什么|在意)/.test(ask)) return 'reflection';
  if (/有(?:没有)?义务|是否有责任|\b(?:owe it to|(?:social|moral|ethical) (?:duty|obligation)|morally acceptable)\b/.test(ask)) return 'discussion';
  if (/\b(?:give me (?:a few|some|several) names|what (?:could|should) we call|make (?:something|a story) up)\b|(?:接下来|后来)会发生什么/.test(ask)) return 'creative';
  if (/\b(?:can.t stop crying|embarrassed|devastated|heartbroken|grieving|passed away|my .{0,20} died)\b|(?:受到|收到).{0,8}(?:打击|拒信)|(?:不敢|没有|没了).{0,5}勇气/.test(ask)) return 'emotional';
  if (/从哪(?:里|儿)?来|是怎么来的|怎么产生的/.test(ask)) return 'knowledge';
  if (/(?:哈哈|嘿嘿|笑死)[哈嘿我啦啊!。. ]*$|^(?:刚才|我刚|just (?:saw|heard|found)\b)/.test(ask) && !/[?]|请|能不能|怎么|想让|帮我|\b(?:can|would|could|why|what|how)\b/.test(ask)) return 'casual';
  // Explicit requests for a kind of conversation take precedence over its subject.
  if (/(?:先别|不用|别).{0,8}(?:推荐|选|分析).{0,12}(?:解释|介绍|讲)|(?:请|帮我)?解释.{1,20}是什么/.test(ask)) return 'knowledge';
  if (/(?:想|希望|帮我|陪我)(?:慢慢|逐渐|一步步|一起)?(?:弄明白|弄懂|理清|了解|探索|认识|看清|理解)(?:一下|一下子)?(?:我自己|自己|我为什么|我的内心)/.test(ask)) return 'reflection';
  if (/想(?:弄明白|搞清楚|弄懂|理清|分清|理解|想清楚|了解|知道).{0,8}(?:自己|我|在想什么)|(?:帮我|陪我|想)(?:慢慢|一步步)?(?:梳理|理解|理清|分清|想想|弄清楚|想清楚).{0,12}(?:自己|我在|感受|差别)|我(?:为啥|怎么)知道自己|我.{0,12}(?:想知道为什么|想弄懂|这是为什么|这说明什么|想理解|在逃避|在回避)|我不确定.{0,22}还是.{0,10}喜欢|(?:问我|陪我).{0,14}(?:想清楚|顾虑|在怕|一步步想)|\b(?:help me (?:(?:understand|work through) (?:what i|why|my)|unpack my)|explore that slowly|ask one question at a time)\b/.test(ask)) return 'reflection';
  if (/我.{0,16}(?:终于|总算).{0,20}(?:完成|交完|过了|拿到|做完|成功).{0,16}(?:分享|开心|高兴|庆祝)|想(?:跟|和).{0,6}分享(?:一下|这份喜悦)|\b(?:i finally|i just).{0,32}(?:celebrate|share the news)\b/.test(ask)) return 'emotional';
  if (/想(?:先|找人)?(?:吐槽|抱怨|说说|倾诉)|想听句|想说件事|打打气|(?:给我|想要|需要).{0,5}(?:鼓励|安慰|抱抱)|想被夸|陪我(?:聊|坐|待|呆)|听(?:听我|着就|我吐槽|我说)|不想(?:听|要|做决定)|别.{0,6}(?:讲道理|催我|反驳我)|\b(?:be heard|celebrate|homesick|don't want advice|not asking for a fix)\b/.test(ask)) return 'emotional';
  if (/(?:讨论|聊聊|辩一辩|质疑|别顺着我|说法|不同观点|不同价值观|反例|反方|有何局限|有什么局限|怎么看待|你觉得.{0,26}会不会|(?:还|真的|究竟)?有(?:什么)?意义吗|应不应该|一定要.{0,15}吗)/.test(ask) && !/(?:随便|闲|陪我)聊|聊聊吧|聊聊天|我该|怎么选/.test(ask)) return 'discussion';
  if (/(?:给|起|来|想|取|找|想听|有没有|有什么|想要|构思).{0,22}(?:点子|故事梗|名字|取名|群名|比喻|结局|标题|诗题|开场方向|口号|图标方向|灵感|玩法|创意|脑洞)|\b(?:ideas?|inspiration|names?) for\b/.test(ask)) return 'creative';
  if (/(?:我|我们).{0,12}(?:要不要|纠结|应该.{0,15}还是|(?:打算|想|准备)(?:换|买|租|辞职|转行))|还是.{0,12}更适合我|去哪一个|值吗|值得吗|想听利弊|怎么判断要不要|\b(?:should i|which should|is it worth|help me (?:pick|decide))\b/.test(ask)) return 'decision';
  if (/(?:我|心里|最近|今天|有点|感到|好像|刚刚|整个人).{0,18}(?:委屈|没那么开心|不开心|生气|紧张|想念|空落|有点空|跟不上|想哭|哭出来|失望|羡慕|特别没用|孤单|太累了)|\b(?:i'm|i feel).{0,22}(?:disappointed|frustrated|miserable|heartbroken)\b/.test(ask)) return 'emotional';
  if (/我总(?:在|想|会|把|爱|习惯)|我(?:是不是|为什么).{0,10}(?:害怕|担心|逃避|回避)|我.{0,15}为什么偏偏/.test(ask)) return 'reflection';
  if (/差在哪|啥区别|分不清|为啥|弄懂|讲明白|有什么(?:用|关系|区别)|等于多少|有几[个颗种]|\b(?:teach me|walk me through)\b/.test(ask)) return 'knowledge';
  if (/^(?:谢谢|谢啦|哈哈|好久不见|回头见|辛苦|晚安|早安|嗨|嘿|哎呀|再见|明天见|早上好|下午好|早呀|好啊)(?:[，。,~ !?.啦呀哈啊]|$)|(?:给你看看|逗你的|聊点什么)|\b(?:long time no see|see you|how's your day|thanks|bye|goodbye)\b/.test(ask)) return 'casual';
  if (/想(?:弄明白|搞清楚|了解|知道).{0,4}自己|梳理.{0,8}(?:内心|感受|想法)|自我探索/.test(input)) return 'reflection';
  if (/倾诉|安慰我|听我说|只想.{0,8}(?:听|聊)|(?:不要|别|不用).{0,6}给.{0,3}建议|\b(?:just listen|i need to vent|comfort me|no advice)\b/.test(input)) return 'emotional';
  if (/怎么选|如何选|选哪|选[择用]?.{1,24}还是|(?:我|我们)(?:到底|现在)?(?:该|应该|要不要|要选|适合)|值不值得|值得.{0,10}吗|拿不定主意|纠结.{0,16}还是|\b(?:should (?:i|we)|help me (?:decide|choose)|torn between|worth it)\b/.test(input)) return 'decision';
  if (/认识自己|了解自己|探索自己|我.{0,6}真正想要|\b(?:understand myself|self.reflection|what i (?:really )?want)\b/.test(input)) return 'reflection';
  if (/(?:去世|离世|不在了|走了).{0,20}(?:下意识|习惯性|舍不得|总觉得|还会想起)|(?:我|最近|有点|感觉).{0,8}撑不住了|我(?:好|真的很)想(?:他|她|你|家)[。.!]*$|\b(?:i miss .{1,36} (?:so much|terribly)|proud of myself and .{0,16}share)\b/.test(ask) && !/[?]|怎么|为什么|帮我|\b(?:how|why|please)\b/.test(ask)) return 'emotional';
  if (/(?:我|今天|最近|心里|感觉|有点|很).{0,16}(?:难过|沮丧|失落|焦虑|孤独|伤心|委屈|崩溃|压力好大|好累|难受|提不起兴趣|没劲|心情不好)|\bi(?:'m| am| feel| have been).{0,18}\b(?:sad|lonely|overwhelmed|anxious|upset|exhausted|down)\b/.test(input)) return 'emotional';
  if (/为什么我|我为什么|我怎么总|我总是|我到底|我在害怕什么|\bwhy (?:do|am|can't|did) i\b/.test(input)) return 'reflection';
  if (/你(?:怎么(?:看|想)|认为|觉得|看好|同意)|怎么看待|你对.{1,22}的看法|讨论|辩论|反驳|我们是不是|\b(?:what do you think|do you (?:think|agree)|your (?:take|opinion)|debate|discuss|challenge my)\b/.test(input)) return 'discussion';
  if (/^(?:为什么|什么是|怎么理解|怎样理解|如何理解|能不能解释)/.test(input)) return 'knowledge';
  if (/^(?:(?:你好|嗨|早安|晚安|早上好|在吗|最近怎么样|你好吗|今天过得怎么样|谢谢)(?:[!?.~ ]|$)|hi\b|hey\b|hello\b|how are you\b|how's it going\b|good (?:morning|night)\b)|闲聊|随便聊|聊聊天|聊聊吧|\blet's chat\b/.test(input)) return 'casual';
  if (/^(?:嗨|你好|嘿)?[, ]*(?:今天|最近|这几天)(?:过得|过的)?怎么样/.test(input)) return 'casual';
  if (/^(?:我|我们)?想(?:开始)?学(?!校|生).{1,30}|\b(?:help me learn|i want to learn)\b/.test(input)) return 'knowledge';
  if (/是不是因为|讲讲|为什么|是什么|什么是|怎么回事|如何|怎么|原理|解释|科普|区别|有什么不同|\b(?:explain|why|how|what|where|when|who|difference between)\b/.test(input)) return 'knowledge';
  return input.includes('?') || !input ? 'casual' : 'task';
}
