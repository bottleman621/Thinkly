// A small deterministic fallback. Only quote material supplied by the user or
// spoken in this session. Never present example experience as the user's own.
type CoachInput = {
  question: string
  profile: string
  transcript: string
  mode: string
  history: string
  hasImage: boolean
}

const speaker =
  /^(?:\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*)?(?:(you|me|them|interviewer|speaker \d+|candidate|other)\s*:\s*)?/i
const leadIn =
  /^(?:(?:well|all right|alright|okay|ok|right|great|yeah|yes|yep|sure|perfect|awesome|cool|nice|excellent|fantastic|wonderful|interesting|good(?: (?:morning|afternoon|evening))?|got it|gotcha|fair enough|i see(?! (?:what|why|how|where) (?!(?:do|does|did|is|are|was|were|will|would|can|could|should)\b))|makes sense|that makes sense|but|also|just|actually|basically|briefly|finally|lastly|next|first(?: off| of all)?|to (?:start|begin|kick)(?: us)?(?: off| with| things off)?|oh|hm+|mm-?hm+|i mean|let me (?:think|see)|so(?! far\b)|and|then|now|um+|uh+|hey|hi|hello|sorry|please|thanks|thank you|(?:(?:the |my |our |one |a )?(?:first|second|third|next|last|final|quick|other) (?:question|one|thing)(?: (?:for you|here|i have))?(?: is)?)|next question|(?:my|the) question is|a question i have is|one more thing|in your (?:opinion|view|experience)|(?:just |as )?(?:one |a )?(?:quick )?follow[ -]?up(?: question)?|i(?:['’]d| would) (?:like|love) you to)[\s,:—-]+)+/i
const request =
  /^(?:(?:tell|show|give|walk|talk|take) (?:me|us) .+|run (?:me|us) (?:through|by) .+|(?:update|remind) (?:me|us) (?:on|about|of|what|how|why|which|who|where) .+|introduce yourself|(?:say more|elaborate|expand) (?:on|about) .+|go into more detail|(?:share|outline) (?:a|an|your|the|how|what|some|one) .+|build (?:a|an|the|me|us) (?!team\b|culture\b).+|(?:describe|explain|compare|define|solve|implement|discuss|summarize|reverse|estimate) (?!it$|that$|the$|a$).+)/i
// Coding and design work is mostly given as a command: "merge two sorted lists".
const data = String.raw`(?:(?:sub)?(?:arrays?|strings?|lists?|trees?|sequences?)|graphs?|matri(?:x|ces)|numbers?|integers?|nodes?|queues?|stacks?|heaps?|dictionar(?:y|ies)|maps?|functions?|methods?|class(?:es)?|algorithms?|quer(?:y|ies)|tables?|scripts?|programs?|code|sql|json|palindromes?|parenthes[ei]s|brackets|zeros|anagrams?|permutations?|intervals?|characters?|vowels?|digits?|primes?|fibonacci|data structures?|duplicates?|cycles?|islands?|grids?|pairs?|subsets?|components?|schemas?|endpoints?|apis?|tests?|complexity|variables?|words in|(?:recursive|iterative) \w+)`
const tasks = [
  new RegExp(
    String.raw`^(?:find|return|check|count|sum|multiply|move|transpose|shuffle|split|search|evaluate|sort(?! of)|print|merge|detect|remove|delete|insert|convert|compute|calculate|determine|validate|parse|flatten|rotate|invert|swap|serialize|generate|group|traverse|create|add|estimate|choose|pick|write)(?! (?:your|my|yourself)\b)(?: [\w'’-]+){0,7}? ${data}\b(?!.*\b(?:is|are) (?:in|on|our|my|due)\b)`,
    'i',
  ),
  new RegExp(String.raw`^given (?:[\w'’-]+ ){1,6}?${data}\b.+`, 'i'),
  /^write (?:(?:me |us |out )?(?:a|an|the|two|three|both|how|what|one|your own)|(?:\w+ )?(?:code|pseudocode|sql|tests)) .+/i,
  /^find (?:a|the) (?:way|bug|bottleneck|root cause|problem|error|issue|mistake|shortest|longest|largest|smallest|fastest|kth|nth|first|last|top|missing)\b.+/i,
  /^(?:optimi[sz]e|refactor|rewrite|simplify|debug|trace(?: through)?|dry[ -]run|code(?: up)?|sketch(?: out)?|draw(?: out)?|whiteboard|architect) (?:it|that|this|the|a|an|your|me|us)\b.+/i,
  /^(?:do|write|make|code|try) (?:it|that|this|them) (?:without|with|using|in|for|as|so|work|run|handle|support|return|faster|thread|more|generic|async|recursive(?:ly)?|iterative(?:ly)?)\b.*/i,
  /^(?:(?:handle|extend|scale|fix) (?:it|that|this|the|your)|add (?:support|error handling|validation|caching|logging|retries|pagination)) .+/i,
  /^(?:let['’]s )?(?:walk|talk|go|run|dig|drill|dive|zoom)(?: (?:deeper|in|further))? (?:through|over|into|on) (?!the (?:\w+ )?(?:agenda|format|schedule|logistics|process|role|position|team|company|rules|structure|plan|interview|exercise|details|questions?|problem|part|section|next steps|one)\b)(?:the|your|how|what|why|that|a|an) .+/i,
  /^let['’]s start with (?:the|your)(?: [\w-]+)* (?:architecture|design|requirements|model|schema|api|background|resume|approach|solution)\b|^start with your (?:last|current|first|most recent)\b/i,
  // "Design reviews need a facilitator" describes work. "Design Twitter" asks for it.
  /^design (?!(?:reviews?|teams?|docs?|documents?|feedback|handoffs?|work|patterns?|systems?|thinking|meetings?|sprints?|leads?|partners?|skills?|changes?|principles?|language|process|decisions?|and|or|for|at|in|is|was|has|will|wise)\b|\w+s (?:a|an|the|our|us|into|well)\b)(?!.*\b(?:is|are|was|were|needs?|will|has|have|takes?|matters?|happens?|helps?|means?)\b)\S+.*/i,
  // "Suppose you have a huge log file, find the ten most common addresses"
  /^(?:imagine|suppose|assume|say|let['’]?s say|you(?:['’]re| are) given)\b.* (?:(?<!to )(?:find|return|write|design|implement|compute|count|determine)|(?:have|need|want|asked) to (?:build|design|implement|write|find|store|process|support)) (?:a|an|the|all|me|its|whether|how)\b.+/i,
]
// Requests that name no question word. "Give me a second" is not one of them.
const softRequest =
  /^(?:(?:(?:maybe|perhaps) (?:you )?(?:can|could|you)|(?:it would be (?:great|helpful|good|nice) )?if you (?:can|could)|you can(?= (?:start|begin))|feel free to)(?: (?:just|please|also|maybe|briefly))* (?:tell|walk|talk|describe|explain|give|introduce|share(?! (?:your|the) screen)|(?:start|begin) (?:with|by|from)) .+|you want to (?:tell|walk|talk|take) (?:me|us) .+|(?:share|start) (?:with me|with us|something|by telling|by describing|by walking|with your (?=last|current|most|first|background|resume|experience)) .+|(?:list|rate|rank) (?:your|yourself|the|three|two|some) .+|sell me .+|(?:convince|pitch) (?:me|us)\b.*|break down .+|(?:your|the) (?:biggest|greatest|proudest|best|worst|hardest|toughest|main|top)(?!.*\b(?:is|are|was|were|will|has|we|you can)\b)(?: [\w'’-]+){1,2}?(?: (?:you|that you|and|of|in|at|on|from|about|so|with|as)\b.*)?|(?:biggest|greatest) (?:strengths?|weakness(?:es)?|accomplishments?|achievements?|failures?)|(?:your )?(?:salary|compensation|pay) expectations?|(?:another|one more|an) example|(?:say|tell me) more|be more specific|go on|like what|for example|such as|in what sense|how (?:long|many|much|often)|which one|meaning what|for instance|with whom?|and you|and then what|the result|why (?:this|our|us|here|now)\b(?!.*\b(?:is|was|are|were)\b).*|what about (?:you|your|the) ?.*)$/i
const interrogative =
  /^(?:how|what|why|which|who|when|where|whose|can(?!['’]t)|could|would|should|will|do|does|did|have|has|had|is|are|was|were|any|(?:is|are|was|were|do|does|did|have|has|had|would|could|should|wo|ca)n['’]t (?:you|we|they|it|that|this|there|the|your|our|a|an|i|he|she))\b/i
const indirect =
  /^(?:i|we)(?:['’]d| would)(?: (?:just|also|really))? (?:like|love|be (?:curious|interested)) to (?:hear|know|learn|understand|see|get a sense of) (?:a (?:bit|little)(?: bit)? )?(?:(?:more )?about|more|what|how|why|if|whether|where|which|your) .+|^(?:i|we)(?:['’]d| would)? (?:like|love|want|need) to (?:know how you|understand the) .+|^(?:i wonder (?:how|what|why|where|which|(?:if|whether) you)|help (?:me|us) understand|curious (?:about|how|what|why|if|whether|to (?:hear|know))|let['’]s (?:talk|hear) (?:about|through) (?:a|an|your|how (?:you|we)(?:['’]\w+)?|what you|why you)|let['’]s (?:hear|get|see) your|(?:talk|speak) (?:to me )?(?:a (?:bit|little)(?: bit)? )?(?:about|through|to) (?:a|an|your|how|what|why)|(?:think of|name|recall|provide|pick|give) (?:a|an|one|two|three|some|your)(?! (?:time|slot|day|date|seat)\b(?! (?:when|where|you)\b))) .+|^what (?:i|we)(?:['’]d| would)?(?: really)? (?:like|love|want|need) to (?:know|hear|learn|understand) is (?:how|what|why|whether|if|where|which|who)\b.+/i
const followUp =
  /^(?:(?:your |any )?thoughts(?: on (?:that|this|it))?|how (?:so|come)|why (?!bother|yes|sure|of)[\w+#.-]+|what(?:['’]s)? (?:next|else|happened|changed|worked|failed)|anything else|anything you(?:['’]d| would| want to| wanted to)(?: [\w'’-]+){1,6}|in what way|anything else (?:to|you|we) .+|care to elaborate|any (?:other |more )?(?:questions|thoughts|feedback|ideas|downsides|drawbacks|risks|concerns|regrets|weaknesses|blockers|updates|progress|alternatives|examples|trade-?offs|edge cases)|why(?:['’]s| is) that)[.!]*$/i
// Speech recognition may omit punctuation. Match common question forms for
// the additional languages offered by the capture dialog.
const speechPrompts = [
  // Spanish
  /^(?:¿|(?:(?:a|con|de|en|para|desde|hasta|por) )?(?:cómo|cuál(?:es)?|quién(?:es)?|dónde|cuándo|cuánt[oa]s?|qué(?! (?:bien|buen[oa]?|interesante|genial|gusto|lástima|bonito|pena)(?: |,|$))) \S|(?:me |nos )?(?:puede|podría)s? (?!tomar|usar|que |ser)\S+ ?\S|(?:cuént[ae]|hábl[ae]|explíc[ae]|explíque|descríb[ae]|preséntat?[ae]?)(?:me|nos|se|te)(?: |$)|(?:dime|dígame|d[aeé]me|d[ea]nos) |describ[ae] (?:una?|tu|su|el|la|cómo|qué|algun[ao]?) |expli(?:que|ca) |alguna vez |(?:tiene|tienes) (?:alguna?|experiencia|preguntas)|has (?:usado|trabajado|liderado|tenido|hecho|estado) |(?:trabajas|prefieres|estarías|te gustaría|le gustaría) )/iu,
  // French
  /^(?:est-ce qu|qu['’]est-ce |pourquoi |où \S+ |quel(?:le)?s? (?:est|sont|était|a été|serait) |qui (?:a|est|était) |comment (?:vous|se|est|fonctionne)|(?!rendez|asseyez|installez|prenez)\S+-(?:vous|tu) |(?:comment|quand|combien|que|quel(?:le)?s?|dans quel(?:le)?s?|avec qui|d['’]où) .*\S-(?:vous|tu|nous|t-il|t-elle)(?: |$)|(?:parlez|racontez|dites|donnez|présentez|décrivez|expliquez)(?:[ -]|$))/iu,
  // German
  /^(?:(?:wie|warum|wieso|wo|wann|welche[rsnm]?|was|womit|woran|worin|worauf|wofür|mit wem) (?!gesagt|wir |ich |mir |mich |uns |sie )(?:\S+ ){1,4}?(?:sie|ihnen|ihre?[nmrs]?|du|dein\S*)(?: |$)|was (?:ist|sind|war|waren|würden|motiviert|bedeutet) |wie (?:ist|sind|war|waren|funktioniert|würden) |wer (?:hat|ist|war) |(?:können|könnten|würden|haben|hatten|sind|arbeiten|kennen|möchten|wären|waren) sie |(?:erzählen|beschreiben|erklären|nennen|stellen|geben) sie(?: |,))/iu,
  // Portuguese
  /^(?:(?:em |de |com |para |há )?(?:quais|qual|quant[oa]s?|onde|quem) \S|quando (?:você )?(?:pode|poderia|foi|começ)|como (?:você|vocês|é|foi|funciona|seria) |o que (?!nós |eu |a gente |fazemos )|por que |(?:você|vocês) (?:já|tem|prefere|estaria|consegue|teria|gosta|usa|conhece|trabalha) \S|(?:você )?(?:pode|poderia) (?:me |nos |você )?(?:falar|contar|explicar|descrever|dar|dizer|compartilhar|apresentar|se apresentar)|me (?:fal[ea]|cont[ea]|dê|diga|explique|descreva|mostre) |fal[ea] (?:sobre|um pouco) |cont[ea] (?:sobre|um pouco) |descreva |expli(?:que|ca) )/iu,
  // Chinese
  /^(?!.*(?:不知道|告诉你|没什么|什么都|无论|不管|来介绍|先介绍))(?:请(?:你|您)?(?:先|简单)?(?:做个?|来个?)?(?:自我)?(?:介绍|解释|说明|分享|描述|讲|谈|说|举)|(?:你|您)?(?:简单)?(?:介绍|解释|描述|说明|谈谈|讲讲|说说)(?:一下)?|举(?:个|一个)|什么(?:能|会|让).*你|.*(?:为什么|什么时候|有什么|是什么|做什么|如何|怎么|怎样|多少|多久|多长|哪些|哪个|哪里|哪儿|哪种|能否|能不能|有没有|会不会|几年|几个|是谁|还是.*(?:合作|好|呢$))|.*(?:吗|呢|什么|怎么样)[。 ]*$)|^(?:你|您)(?:喜欢|更|愿意|倾向).*还是/u,
  // Japanese
  /(?:(?:です|ます|でした|ました|ません|でしょう)か|(?:教えて|紹介して|説明して|話して|聞かせて|お聞かせ|述べて|挙げて)(?:ください|いただけますか)|(?:紹介|説明)を?お願い(?:します|いたします|できますか))[。 ]*$/u,
  // Korean
  /(?:입니까|습니까|십니까|나요|가요|까요|시겠어요|셨어요|(?:무엇|뭐|어떤|어떻게|언제|어디|누가|왜|얼마나|몇|어떨).*(?:요|죠)|(?:말씀|설명|소개|이야기|얘기)(?:을|를)?(?: ?해)? ?주(?:세요|십시오)|들어 ?주세요|부탁드립니다|부탁드려요)[. ]*$/u,
  // Hindi
  /^(?!(?:मैं|हम) (?!.*आप))(?:.*(?:^| )(?:क्या|क्यों|कैसे|कैसा|कहाँ|कहां|कब|कितन[ेाी]|कौन|किसने)(?: |$)|.*(?:बताइए|बताएं|समझाइए|समझाएं|कीजिए|दीजिए)|आप .* या )/u,
]
// The first four languages also show when a question was cut off mid-phrase.
const foreignEndings = [
  /\s(?:sobre|del?|la|el|las|los|sus?|tus?|una?|con|y|que|en|para)$/iu,
  /\s(?:des?|du|la|les?|votre|vos|une?|sur|avec|et|que|à)$/iu,
  /\s(?:über|von|ihr(?:e[nmrs]?)?|mir|etwas|eine[nmrs]?|ein|das|die|der|den|und)$/iu,
  /\s(?:sobre|d[aeo]|os?|as?|seus?|suas?|uma?|com|e|que|em|para)$/iu,
]
// Ordinary openings in those languages, and "can you hear me" checks.
const foreignLead =
  /^(?:(?:bueno|pues|vale|entonces|perfecto|muy bien|gracias|alors|bon|donc|d['’]accord|très bien|merci|gut|sehr gut|danke|und|dann|então|bom|certo|muito bem|obrigad[oa]|ठीक है|अच्छा|तो|धन्यवाद|네|그럼|좋습니다|감사합니다)[\s,।.]+|(?:好的?|那么?|嗯|谢谢|对)[\s，,]*(?=\S)|(?:では|それでは|じゃあ|はい)[、\s]*)+/iu
const foreignChecks = [
  // Requests for time and invitations to ask for clarification, not examples.
  String.raw`¿?(?:d[aée]me|dime|d[ií]game|denos|danos) (?:un (?:segundo|minuto|momento)(?: por favor)?|(?:cuando|si) (?:est[ée]s?|tienes?|tenga) (?:list[oa]|(?:alguna )?pregunta[s]?))`,
  String.raw`(?:donnez|dites)[ -]moi (?:une (?:seconde|minute)|un (?:instant|moment)|(?:si|quand|lorsque) vous (?:êtes|serez|avez|aurez)\b.*)(?: s['’]il vous plaît)?`,
  String.raw`(?:geben|sagen) sie mir (?:bitte )?(?:eine (?:sekunde|minute)|einen (?:moment|augenblick)|wenn sie (?:bereit|fertig|fragen|noch fragen)\b.*)(?: bitte)?`,
  String.raw`(?:me dê|dê[ -]me|me dá|me diga) (?:um (?:segundo|minuto|momento)(?: por favor)?|(?:se|quando) você (?:estiver|tiver|está)\b.*)`,
  String.raw`(?:如果|要是)?(?:你|您)?(?:有(?:什么|任何)?|任何)问题(?:的话)?[， ]*(?:都)?(?:可以)?随时(?:问|打断|提|告诉).*|(?:这[道个]题|这个问题)?没有(?:什么|唯一的?|固定的?)?标准答案`,
  String.raw`(?:何か)?(?:質問|ご質問|わからないこと)があれば(?:いつでも)?(?:聞いて|お聞き|質問して|言って)ください|(?:少し|ちょっと)?時間をください`,
  String.raw`(?:질문|궁금한 점)이? 있으면 (?:언제든지? )?(?:물어봐|말씀해|질문해) ?주세요|(?:잠시|잠깐) 시간을? 주세요`,
  String.raw`(?:कृपया )?(?:मुझे |हमें )?(?:एक|कुछ) (?:सेकंड|मिनट|वक़्त|समय) (?:दीजिए|दें)|(?:अगर )?कोई सवाल हो तो (?:कभी भी )?पूछ (?:लीजिए|सकते हैं)`,
  // Spanish
  String.raw`¿?(?:(?:me|nos) (?:escuchas?|escuchan|oyes?|oyen|ves?|ven|entiendes?)(?: bien)?|(?:cómo (?:está|estás|te va|le va)|qué tal|se (?:ve|escucha|oye)(?: bien)?(?: .*)?)|(?:(?:está|queda) )?(?:(?:todo|la pregunta|está|queda) )(?:clar[oa]|bien)(?: (?:hasta (?:aquí|ahora)|todo))?|tiene sentido(?: (?:hasta (?:aquí|ahora)|esto|eso))?|se entiende(?: (?:la pregunta|bien))?|(?:está |estás )?list[oa](?: para (?:empezar|comenzar|continuar|seguir))?|(?:empezamos|comenzamos|seguimos|continuamos))`,
  // French
  String.raw`(?:est-ce que )?(?:vous (?:m['’]entendez|voyez) ?.{0,15}|c['’]est (?:clair|bon|compris)(?: (?:pour vous|jusqu['’]ici))?|(?:ça|cela) (?:a du sens|fait sens|vous convient|vous va|va)|vous êtes prête?(?: à (?:commencer|continuer))?|tout (?:va bien|est clair)|on (?:commence|continue|y va)|on peut (?:commencer|continuer))|comment (?:allez-vous|ça va)|(?:m['’]entendez-vous|êtes-vous prête?)(?: bien| à (?:commencer|continuer))?|d['’]accord`,
  // German
  String.raw`(?:können|kannst) (?:sie|du) (?:mich|uns|meinen bildschirm) .*(?:hören|sehen|verstehen)|(?:hören|verstehen|sehen) sie (?:mich|uns)(?: gut)?|wie geht(?: es|['’]s) (?:ihnen|dir)|(?:ist (?:das|alles|die frage)|alles|soweit) (?:so ?weit )?(?:klar|verständlich|in ordnung|okay|gut)(?: (?:so ?weit|für sie))?|(?:ergibt|macht) das (?:so ?weit )?sinn|(?:sind sie|bist du) (?:bereit|so ?weit|noch da|fertig)|(?:können|sollen|wollen) wir (?:anfangen|beginnen|weitermachen|starten|loslegen)|passt das(?: für sie)?|haben sie (?:das|alles|die (?:frage|aufgabe)) verstanden`,
  // Portuguese
  String.raw`(?:você )?(?:está )?me (?:ouve|ouvindo|escuta|vê|entende)(?: bem)?|está me ouvindo|(?:vocês? )?(?:pode|consegue)m? me (?:ouvir|ver)(?: bem)?|como (?:você está|vai você)|(?:está|ficou|tudo) (?:claro|bem|certo)(?: (?:até aqui|para você|com você))?|(?:isso )?faz sentido(?: (?:até aqui|para você|isso))?|(?:você )?(?:está )?pront[oa](?: para (?:começar|continuar))?|(?:podemos|vamos) (?:começar|continuar)|(?:deu para entender|(?:você )?entendeu)(?: (?:a pergunta|tudo))?`,
  // Chinese
  String.raw`(?:你|您)?(?:能|可以)?(?:听到|听见|听得到|听得见|看到|看见|看得到|听得清楚?).{0,8}吗|(?:你|您|这样|都|(?:这个?|这道)?(?:问题|题目?)(?:都)?)?(?:准备好了?|明白了?|明白我的意思|理解了?|清楚了?|听懂了?|好|是|对|可以|行|没问题)吗|(?:我们)?(?:现在)?可以(?:开始|继续)了?吗|有问题吗`,
  // Japanese
  String.raw`(?:私の)?(?:声|音声|画面)?(?:は|が)?(?:聞こえ|見え)(?:てい)?ますか|(?:そう(?:なん)?|本当)ですか|.*お待ち(?:ください|いただけますか)|(?:準備は|ここまで(?:は)?)?(?:よろしい|いい|大丈夫)(?:です|でしょう)か|(?:ここまで(?:は)?|(?:質問|問題)(?:の意味)?は)?(?:わかり|分かり|理解でき)(?:ました|ます)か|(?:始めて|続けて)も(?:いい|よろしい|大丈夫)(?:です|でしょう)か`,
  // Korean
  String.raw`(?:.*(?:목소리|화면|소리|말).* ?)?(?:잘 )?(?:들리|보이)(?:시나요|세요|나요|십니까)|.*기다려 ?주(?:세요|십시오|시겠어요)|(?:천천히|편하게) .*|그렇습니까|그런가요|(?:다 |이제 |(?:질문|문제|내용)[이은] )?(?:준비|이해)(?:가 |는 )?(?:다 )?(?:되셨|됐|하셨)(?:나요|어요|습니까)|괜찮(?:으신가요|으세요|나요|습니까)|(?:이제 |그럼 )?(?:시작|계속)(?:할까요|해도 될까요)`,
  // Hindi
  String.raw`(?:क्या )?(?:आप )?(?:मुझे|(?:आपको )?मेरी आवाज़?) .{0,12}(?:सुन|आ) .{0,12}|(?:क्या )?(?:आप तैयार हैं|(?:आपको )?समझ (?:में )?(?:आया|आ गया|आ रहा है)|(?:यह |सब |सवाल |प्रश्न )?(?:स्पष्ट|साफ़?|ठीक) है|हम (?:शुरू|आगे) (?:करें|बढ़ें))`,
]
const foreignCheck = new RegExp('^(?:' + foreignChecks.join('|') + ')[。. ]*$', 'iu')
// Recognizers often return small talk, a setup and the question as one phrase
// without punctuation. These forms are questions wherever they start: English
// only inverts "would you" or "is the" when it asks something.
const notReported = String.raw`(?<!\b(?:they|he|she|it|people|candidates|customers|clients|users|folks|which|who|that|will|['’]ll|would|can|could|should|might|must|did|don['’]t|didn['’]t|doesn['’]t|(?<!\b(?:like|love|want|need|for) you )to) )`
const notNested = String.raw`(?<!\b(?:know|knows|explain|show|see|sees|understand|about|of|(?<!\b(?:move|moving|carry|carrying) )on|is|was|that['’]s|decide|discuss|cover|share|remember|sure|matter|always|into|(?:down|comes) to|(?:was|were|be) like|reason) )`
const onsets = [
  notReported +
    String.raw`(?:(?:tell|walk|talk|give|show) (?:me|us)|run (?:me|us)(?= through)) (?!(?:if|when|that) (?:you|i|we|it)|(?:a|one|just a) (?:sec|second|moment|minute|break|chance)\b|time\b)\w+`,
  String.raw`(?<!\b(?:how|what|why|where|when|which|who|(?<!\b(?:for|about|of|on) )that) )(?:can|could|would|will) you (?!(?:please )?(?:hear|see|mute|unmute|hold|wait|repeat|turn|hang|excuse|mind|believe|speak up|share (?:your|the) screen|give (?:me|us) (?:a|one|just a) (?:sec|second|moment|minute))\b)\w+`,
  notNested +
    String.raw`(?:how|what|why|where|when|which|who)(?: else| exactly| specifically| typically| usually)? (?:do|did|would|will|can|could|should|have|had|are|were) (?:you(?! today)(?!(?<=\bhow are you) doing)|we|they|i|your|people|someone)\b`,
  notNested +
    String.raw`(?:(?:how|what|why|where|when|who) (?:do|does|did|would|will|could|should|is|are|was|were|has)|(?:what|how|where|who)['’]s) (?:your|the|a|an|it|this|that|there|one)\b`,
  notNested + String.raw`(?:(?:how|why) (?:does|did|is|are|was|were)|what (?:does|did)) \w+ \w+`,
  notNested + String.raw`why not (?!to\b)\w+`,
  notNested +
    String.raw`what (?:happens|breaks|fails|matters|goes wrong)(?: (?:first|next|then|most|to .+))?$`,
  notNested + String.raw`what['’]s (?:blocking|holding|next|happening|left|missing|causing|stopping)\b`,
  notNested + String.raw`which (?:one|of (?:them|those)) \w+(?: \w+)?$`,
  String.raw`what made you (?!feel\b)\w+`,
  // "The array is sorted, can we do better" or "Priya, are we on track"
  String.raw`(?<!\b(?:only|nor|neither|so|then|as|than|how|what|why|where|when|which|who|that|and|we|if) )(?:can|could|should|do|did|are|have) we (?!(?:just )?(?:get (?:started|going)|start|begin|move on|continue|go ahead|jump|dive)\b)\w+ \w+`,
  String.raw`does (?:that|this|it) (?:change|mean|affect|still|scale|break|cause|handle|hold)\b`,
  String.raw`is (?:that|this|it) (?:always|still|(?:something|what|how|why) you|true|accurate)\b`,
  String.raw`(?<=^(?!(?:if|with|for|are|were|without|have|not|by|in|on|or|see|got|send|has|and|to|from|there|hardly) )\w+ )any (?:blockers?|updates?|thoughts|questions|concerns|risks|progress)\b`,
  String.raw`what about (?:your|you)\b`,
  String.raw`are you (?:okay|ok|fine|good) with\b`,
  String.raw`would (?:that|this|it) (?:be|work|cause)\b`,
  String.raw`what happened (?:there|next|then|after)\b`,
  String.raw`(?:(?:let['’]?s|(?:like|want) (?:us|you) to|task is to) (?:design|build(?! on\b)|implement|code|sketch|architect|whiteboard|debug|optimize)|(?:we['’]re|we are) (?:going to|gonna) (?:design|code|whiteboard)) (?!it\b|that\b|this\b|them\b)\S+`,
  String.raw`why (?:this|our) (?:company|team|role|job|position|industry|field)\b(?!.*\b(?:is|was)\b)`,
  String.raw`(?:what|which)(?! (?:i|we|you|they|he|she|it|the|this|that|our)\b)(?: [\w'’-]+){1,5} (?:do|did|would|will|can|could|should|have|are|were) you\b`,
  String.raw`(?:how (?:many|much|long|often|big|far|large|well|quickly|fast|soon|comfortable|familiar|confident|experienced)|what (?:kind|type|sort|kinds|types) of)(?: [\w'’-]+){0,5} (?:do|does|did|would|will|can|could|should|have|has|are|were|is|was) (?:you|your|we|they|it|i|the|that|this)\b`,
  String.raw`what (?:if (?:you|we|the|i|it|there|your|a|an)|(?:would|will|could) happen (?:if|when)|happens (?:if|when))\b`,
  String.raw`(?:do|did|have|are|were) you (?:ever|have|think|feel|see yourself|prefer|enjoy|use|used|worked|built|done|had|looking|comfortable|familiar|able|open|willing|interested|currently|legally|authorized|planning|considering|interviewing|agree|believe|consider|recall|know (?:how|what|why|about|of|any))\b`,
  String.raw`is there (?:anything|any|a (?:way|time|reason|particular)|something)\b`,
  String.raw`i(?:['’]m| am|['’]d be|['’]d also be) (?:just |really |also |very |always )?(?:curious|wondering|interested)(?! to see how (?:you|it|this|that) (?:do|does|go|goes)\b)(?: to (?:hear|know|learn|see|understand))?(?: in)?(?: more)?(?: about| to| what| how| why| if| whether| your| hearing| where| which)\b`,
  String.raw`i was (?:just )?(?:curious|wondering) (?:about|what|how|why|if|whether)\b`,
  String.raw`i(?:['’]d| would)? (?:just |also |really )?(?:like|love|want|wanted) (?:for you |you )?to (?:hear|know|learn|understand|see|get a (?:sense|feel)|get your|ask(?: you)?|dig into)(?: a (?:bit|little)(?: bit)?)?(?: more)?(?: about| what| how| why| of| if| whether| your| where| which| some)\b`,
  String.raw`(?:(?:i|we)(?:['’]\w+)?(?: \w+){0,3}? (?:like|love|want|need) you to|i(?:['’]\w+)?(?: \w+){0,3}? ask you to(?! \w+ some\b)|please|go ahead and) (?:describe|explain|design|write|implement|build|code|solve|compare|introduce|summarize|outline|reverse|define|talk|share(?! your screen| the screen)|name)\b`,
  String.raw`please (?:go over|walk through) (?:your|the)\b`,
  String.raw`(?<!\b(?:we|will|['’]ll|to|i|and|can|gonna|let['’]s|could|they) )(?:talk|speak) (?:to me |a (?:bit|little)(?: bit)? )?about (?:your|a time|how you|what you|why you)\b`,
  notReported +
    String.raw`(?<!\b(?:me|let['’]s|i|we|and|you|is|was|just|will|['’]ll|to|gonna)(?: (?:just|also|first|briefly|quickly|now|then|simply|further|better|really|actually|shortly)){0,4} )(?:describe|explain) (?:a|an|your|how|why|what|the|to me)\b`,
].map((source) => new RegExp(String.raw`(?:^|(?<=[\s,;:—-]))` + source, 'gi'))
// A setup belongs to its question: "imagine you have a large list, how would…"
const scenario =
  /(?:^|(?<=[\s,;:—-]))(?:imagine|suppose|let['’]?s (?:say|imagine|assume|pretend)|assume|assuming|pretend|picture this|given (?:a|an|that|the|this)|say you|if you (?:had|were|could|have)|you(?:['’]re| are) given|you have (?:a|an|two|three|to))\b/i

/** Where the first (or last) prompt starts inside a longer phrase, or -1. */
function promptOnset(text: string, last = false) {
  let found = -1
  for (const pattern of onsets) {
    pattern.lastIndex = 0
    for (let hit = pattern.exec(text); hit; hit = pattern.exec(text)) {
      if (found < 0 || (last ? hit.index > found : hit.index < found)) found = hit.index
      if (!last) break
      pattern.lastIndex = hit.index + 1
    }
  }
  return found
}

function embeddedPrompt(q: string) {
  let start = promptOnset(q)
  if (start < 0) return null
  if (
    /(?<!\b(?:(?:have|want|like|love|need|going|got) to|let me|can i|could i|may i|i['’]ll|i['’]m) )\b(?:ask(?:s|ed|ing)?|tells|told|says?|said|wonder(?:s|ed|ing)?|(?:question|matter|section) (?:of|on))(?: (?:me|us|them|him|her|you|people|\w+sel(?:f|ves)))?$/i.test(
      q.slice(0, start).trim(),
    )
  )
    return null
  const setup =
    /^(?:when|if|as|after|before|since|once|with|without|in|on|at|for (?:a|an|the|this|your|our)|from|between|under|by|to|of|out of|outside|instead|besides|apart|compared|regarding|looking back|using|given)\b/i.test(
      q,
    )
      ? 0
      : q.slice(0, start).search(scenario)
  if (setup >= 0) start = setup
  const prompt = q.slice(start).trim()
  if (prompt.split(' ').length < 3 || isCheck(prompt)) return null
  return /[?？]$/.test(prompt) || !interrogative.test(prompt) ? prompt : prompt.replace(/[.,!]+$/, '') + '?'
}

// "And the time complexity of that" has no verb, but it asks for one thing.
const elliptical = [
  /^(?:and|so|okay so|what about|how about)(?: (?:what|how) about)? (?:the |your |its |a |in )?(?:\w+ )?(?:time|space|runtime|memory|complexity|big o|trade[ -]?offs?|outcome|results?|impact|downsides?|upsides?|advantages?|disadvantages?|edge cases?|worst case|best case|average case|benefits?|drawbacks?|risks?|weakness(?:es)?|strengths?|salary expectations?|latency|cost|security|testing|monitoring|performance|scalability|notice period|availability|biggest \w+|hardest \w+)(?: (?:complexity|case|part|challenge|usage))?(?: (?:of|for|on|with|there|then|in) ?.{0,40})?[.?]?$/i,
  /^(?:(?:what['’]s |and )?(?:the )?(?:time|space|runtime|memory) (?:complexity|usage)|big o|trade[ -]?offs|edge cases|downsides)(?: (?:of|for|on|with|there) ?.{0,40})?[.?]?$/i,
  // "And if the list is empty", but not "and if we have time we'll continue"
  /^(?:and|but|or|so)(?: what)? if (?:it|there|the|that|one|two|all|none|nothing|both)(?:['’]s)?\b(?!.*\b(?:we|i|you|let|please|then|just)\b)(?: [\w'’-]+){1,7}[.?]?$/i,
]

// Checks, small talk and instructions never need an answer. They are tested
// without commas or final punctuation, and must not hide a real question:
// "is that clear" is a check, "is that clear from the logs" is not.
const gear = String.raw`(?:(?:shared |coding |code |text )?(?:screen|audio|sound|volume|voice|video|camera|mic|microphone|connection|picture|font|text|slides?|document|doc|editor|cursor|link|chat|image|whiteboard|page|notebook|tab|presentation|pad|message|problem statement|instructions))`
const state = String.raw`(?: (?:okay|ok|good|clear|clearly|fine|well|alright|all right|working|visible|coming through|showing|shared|on|off|loud|big|large|readable|breaking up|cutting out|enough|better|now|yet|today|still|properly|there|from there|for you|at all|moving|typing|on (?:your|my) (?:end|side|screen)))*`
const start = String.raw`(?:start|begin|get (?:started|going|into it)|go (?:on|ahead|any further)|move on|continue|proceed|dive in|jump in|kick (?:off|things off))`
// "Hold on, how does that scale" starts like a check but goes on to ask.
const another =
  /^.{4,}\b(?:(?:how|what|why|where|which|who|when) (?:do|does|did|is|are|was|were|would|will|can|could|should|about|if|happens|made)|(?<!\b(?:how|what)(?: \w+)? )(?:is|does|would) (?:that|this|it|the) (?!better|okay|ok|clear|good|fine|working|make|sound|work)\w+|(?:can|could|would) you|(?:tell|walk|talk) me|ask (?:you )?(?:about (?!that|this)|why|how|what|where|whether))\b/i
// A recognizer may put an entire greeting in one sentence, or return each
// clause separately. Match complete clauses only. A trailing question about
// the résumé must still make it through to the interviewer prompt detector.
const greetings = [
  String.raw`(?:(?:thanks|thank you) )?for (?:(?:(?:taking|making|finding) )?(?:(?:the|some|your) )?time(?: out of your (?:day|busy schedule))?(?: to (?:meet|chat|talk|speak|join))?|joining|coming in|being here)(?: (?:with |to )?(?:me|us))?`,
  String.raw`(?:i|we)(?:['’]?ve| have)? (?:just |already )?(?:had (?:a|the) chance to )?(?:read(?: through| over)?|review(?:ed)?|look(?:ed)? (?:through|over|at)|(?:gone|went) (?:through|over)|had a (?:quick )?look at) your (?:r[eé]sum[eé]|cv|application|portfolio|profile)`,
  String.raw`(?:(?:i(?:['’]?m| am)|we(?:['’]?re| are)) )?(?:really |very |so )?(?:excited|happy|glad|pleased|delighted) to (?:meet|chat|talk|speak|connect)(?: (?:with |to )?you)?`,
  String.raw`(?:it(?:['’]s| is) )?(?:(?:nice|good|great|lovely|a pleasure) )?to (?:finally )?(?:meet|see|speak to|chat with|talk to) you(?: again)?`,
].join('|')
const noise = [
  String.raw`(?:(?:and )?(?:` +
    greetings +
    String.raw`)(?: (?:today|tonight|this (?:morning|afternoon|evening)))?(?: |$)){1,4}`,
  // Meeting logistics can otherwise look like programming exercises.
  String.raw`(?:add|move|put|remove|delete|take|cross|check|mark) (?:it|that|this|the|an?)(?: (?:item|one|task|point|name))? (?:to|on|onto|from|off|in) (?:our|my|your|the|a|this|that) (?:\w+ )?(?:list|agenda|calendar|document|table|queue|backlog)\b.*`,
  String.raw`(?:check|read|review|print|share|send|update|create|write|move|find|add) (?:the|our|your|a|an|this|that) (?:list (?:of (?:requirements|attendees|things|topics|supplies|names|participants|tasks|items|questions|speakers)|in (?:the|your|our) (?:document|doc|email|chat))|(?:phone|meeting|contact|room|ticket|page|confirmation) number|(?:class|meeting) (?:schedule|list))\b.*`,
  String.raw`(?:pick|choose) a number(?: (?:please|at random|between \d+ and \d+|from \d+ to \d+))?`,
  // Sound, picture and connection
  String.raw`(?:(?:can|could|do|does|did|are|is) (?:you|everyone|everybody|anyone)(?: all| both| guys)?|(?:are|were) you able to)(?: still)? (?:hear(?:ing)?|see(?:ing)?|get(?:ting)?|open|access|find|join) (?:me|us|this|that|it|an echo|(?:the|my) (?:\w+ )?${gear}|the (?:question|problem|prompt|code)(?= on| now|$)|my \w+)(?: i (?:just )?(?:sent|shared|pasted|put up))?${state}`,
  String.raw`(?:do|does) (?:you|everyone|everybody) have (?:the|my|your) (?:\w+ )?${gear} (?:open|up|handy|ready|in front of you)|do you have [\w ]{2,30} (?:handy|nearby|in front of you)`,
  String.raw`is there (?:an? |any |some |much |a lot of )?(?:background )?(?:echo|noise|lag)${state}|did (?:my|the) ${gear} (?:cut|drop|freeze|go)\b.*`,
  String.raw`(?:is it|are you|do i|do you|can (?:i|we)|may i|would you|mind)\b.* (?:record(?:ing|ed)? (?:this|you|us|the (?:call|session|interview|meeting|conversation))|(?:(?:i|we|me|us) (?:recorded|record)|(?:me|us|to|if) record(?:ing)?))(?: today| now)?`,
  String.raw`(?:(?:is (?:that|this|it) )?(?:any |much )?better|(?:how|what) about)(?: now)?`,
  String.raw`(?:is|are) (?:my|the|your) (?:\w+ )?${gear}${state}`,
  String.raw`(?:is (?:it|that|this) (?:loading|showing|playing|sharing|coming through)|did (?:it|that|this) (?:come through|load|work (?:now|yet)))(?: up)?${state}`,
  String.raw`(?:can|could|would) you (?:please )?(?:(?:try )?(?:check|adjust|fix|change|switch|lower|raise|increase|unplug|reconnect|use|move closer to|get closer to|turning \w+)(?: \w+)? (?:your|the) (?:mic|microphone|camera|audio|speakers?|headphones|headset|volume)|(?:try )?(?:re)?join(?:ing)?(?: (?:the|our|this) (?:meeting|room|call|session|link))?(?: (?:again|now|please|first))?$).*`,
  String.raw`how(?:['’]s| is) (?:my|the) ${gear}${state}`,
  String.raw`(?:am i|i am) (?:coming through|audible|clear|on mute|muted|sharing|(?:going|talking|speaking|moving) too \w+)\b.*`,
  String.raw`(?:do you have |are you having |did you have )?any (?:trouble|issues?|problems?) (?:hearing|seeing|joining|connecting|finding|getting (?:in|on|here)|with the (?:audio|sound|link|connection|video)).*`,
  String.raw`(?:did you (?:get|receive|find)|was it (?:easy|hard|difficult) (?:to find|finding|getting to)) (?:the|our|my) (?:\w+ )?(?:link|invite|invitation|email|office|building|room|place|address|meeting)(?: i sent)?${state}`,
  String.raw`(?:(?:can|could|will|would) you )?(?:(?:please|just|maybe) )*(?:(?:hold|hang) on|hold that thought|bear with|excuse (?:me|us)|mind (?:muting|if i)|mute|unmute|speak (?:up|louder|slower)|turn (?:up|down|on|off|your) (?:your |the )?(?:mic|camera|microphone|video|volume|sound|audio|screen)|share (?:your|the) screen|(?:say|repeat) (?:that|it|the question|that last \w+|the last \w+)(?: (?:again|one more time|once more|for me|please))*$|(?:give|gimme) (?:me |us )?(?:just )?(?:a|one)(?: (?:quick|more|little))? (?:sec|second|moment|minute)(?: (?:to|while|as|please|here|there|more|first|for me)\b|$)).*`,
  String.raw`(?:can|could|may) i (?:just )?(?:add (?:something|one thing)|(?:stop|interrupt|pause) you|cut in)\b.*|is (?:everyone|everybody|anyone else) (?:here|on|in|ready|joining|coming)\b.*|are we (?:waiting (?:on|for)|missing) (?:any|some|every)\w+|(?:should|shall) we wait for (?:the others|others|every\w+|any\w+)`,
  String.raw`are you (?:okay|ok|good|fine|comfortable) with (?:that|this|the) (?:format|plan|structure|agenda|setup)`,
  String.raw`did i (?:cut you off|interrupt(?: you)?)|were you (?:saying|going to say|about to say|trying to say)\b.*|(?:do|did) you want to (?:add|say) (?:anything|something)(?: (?:else|more|before we (?:continue|move on|finish)))?`,
  // Following along, pace and readiness
  String.raw`(?:(?:is|are) (?:that|this|it|we|things)|am i) making (?:any |some )?sense(?: (?:so far|to you|now|here))*`,
  String.raw`(?:do|did) you (?:understand|get|catch|hear)(?: (?:that|it|me|the (?:question|problem|prompt|task)|what i (?:mean|meant|said)))?(?: so far)?`,
  String.raw`(?:(?:does|did|do) (?:all )?(?:that|this|it|all that|the (?:question|problem|prompt|task|scenario|setup))(?: all)? )?(?:makes? (?:any |total |complete |perfect )?sense|sounds? (?:good|great|okay|ok|right|fair|reasonable|alright|all right|like a plan))(?: (?:so far|to (?:you|me|everyone)|for you|now|at all|today))*`,
  String.raw`(?:does|did) (?:that|this|it) (?:work for you|help|clarify(?: (?:it|things))?|answer (?:your|that|the) questions?|clear (?:that|things|it) up)(?: (?:so far|now|at all|a bit))*`,
  String.raw`(?:is|was|are) (?:that|this|it|everything|all (?:of )?(?:that|this)|the (?:question|problem|prompt|task|scenario|setup|pace))(?: all)? (?:clear|okay|ok|alright|all right|fine|fair|understood)(?: enough)?(?: (?:so far|to (?:you|everyone)|with you|for you|now))*`,
  String.raw`(?:are you|you)(?: still| all| both)? (?:there|on mute|with (?:me|us)|following(?: me| along| this)?|good|all set|set|serious|okay|ready|(?:doing )?(?:okay|ok|alright|all right|good|well)|(?:all )?(?:done|finished)|(?:good|ready|okay|set|happy) (?:to (?:go|${start})|for (?:the next|this|another|me)\b.*|when you are))(?: (?:so far|now|today))*`,
  String.raw`(?:all|we|everything|everyone|are we)(?: all)? (?:good|set|okay|ok|clear|ready|fine|here)(?: (?:to (?:go|${start})|so far|there|here|on (?:that|this|your (?:end|side))|with you))*`,
  String.raw`(?:still (?:there|with me)|with me|ready|following|clear|correct|understood|cool|good|yes|yep|sure|fine|alright|so far|hello|got (?:it|that))(?: (?:so far|to (?:go|${start})|for (?:the next|this|another)\b.*|when you are|now))*`,
  String.raw`do(?:es)? (?:you|everyone|everybody) follow(?: me| along| that| so far)*`,
  String.raw`is (?:this|now|it)(?: still)? a (?:good|okay|bad) time(?: (?:to talk|for you|now))*`,
  String.raw`(?:do|did) you have (?:a|any)(?: few| quick)? (?:hard stop|minutes?|second|moment|water)(?: (?:to|for|at|left|now|before|handy|nearby)\b.*)?`,
  String.raw`how (?:are|['’]re) we (?:doing )?(?:on|for) time|do (?:we|you) have (?:enough )?time (?:for (?:one|a|another|more|some)\b.*|left)`,
  String.raw`before (?:we|i) ${start}(?: \w+)? (?:do you have |are there )?any .*questions.*`,
  String.raw`(?:(?:do you have|are there|have you got) )?(?:any (?:other )?(?:questions|concerns)|anything unclear)(?: for me| about (?:that|this|the (?:format|process|agenda)))? (?:so far|before (?:we|i) ${start})\b.*`,
  // Offers and moving on
  String.raw`(?:(?:do|did|would) you (?:want|like|need)|want|need) (?:me to\b.*|(?:(?:a|an|some|any|another|more|one|few|quick|couple|of|little|bit) )+(?:hints?|clues?|minutes?|moments?|seconds?|time(?! off| zone)|breaks?|water|coffee|clarification)\b.*|to (?:take (?:a (?:minute|moment|break|second)|some time|five|ten)\b.*|pause|go ahead|get started|turn (?:on|off|your)\b.*|share your screen.*))`,
  String.raw`(?:should|shall|can|could|may) (?:i|we)(?: (?:just|quickly))* (?:repeat|rephrase|slow down|speak (?:up|slower)|go over (?:it|that|this) again|say (?:it|that)|clarify|share (?:my|the) screen|tell you|give you a (?:hint|minute|second|moment)|get you|take a (?:break|minute|moment)|pause|${start}(?: (?:now|then|today|here|to the next\b.*|with the next\b.*|on))*$).*`,
  String.raw`(?:can|could|may) i (?:just|share|jump in|ask you to hold)\b.*`,
  String.raw`(?:can|could|may) (?:i|we)(?: \w+)? ask(?: you)?(?: (?:a|an|one|another|some|something|two|few|couple|of|more|quick|follow[ -]?up|personal|technical|questions?|things?|else|about that|real|instead))*`,
  String.raw`(?:do you mind|is it (?:ok|okay|alright|all right)|would it help) if (?:i|my|(?:one|some) of (?:my|our)|we (?:record|start|begin|move|take|switch|pause|go)\b).*`,
  String.raw`will you (?:be needing|need) (?:a|any|some)(?: (?:more|extra|few|short|quick))? (?:minutes?|moments?|breaks?|time|water|hints?)(?: (?:to think|to answer|before we start))?`,
  String.raw`did i lose you|can you do that(?: for me)?|you (?:want me to|did)|what (?:else )?should i tell you\b.*`,
  // Small talk
  String.raw`how(?:['’]s| is| are)? (?:it|everything|things|life|you|you all|everyone|everybody|we)(?: all)?(?: (?:going|doing|feeling|been|holding up))?(?: (?:today|tonight|so far|with you|this (?:morning|afternoon|evening)|lately))*`,
  String.raw`how have (?:you|things)(?: all| guys)? been(?: doing)?(?: (?:today|lately|keeping))*`,
  String.raw`how(?:['’]s| is| was| has| are| were) (?:your|the) (?:\w+ )?(?:day|week|weekend|morning|afternoon|evening|night|holidays?|trip|flight|commute|drive|journey|travels?|vacation|break|christmas|thanksgiving|new year|lunch|weather|traffic|summer|winter|family|kids|\w+day)(?: (?:in|been|going|so far|today|treating you|out there|over there|there|where you are|in \w+|off))*`,
  String.raw`how(?:['’]s| is| has| have) [\w ]{2,25} treating you\b.*|(?:how|what)(?:['’]s| is) the weather(?! (?:api|app|service|data|model))\b.*|are you having a \w+ (?:day|week|morning|afternoon)\b.*`,
  String.raw`(?:what did you|did you|are you|what are you|have you) (?:do|doing|done|get up to|up to)\b.*\b(?:weekend|holidays?|tonight|christmas|thanksgiving|new year['’]?s?)`,
  String.raw`(?:is it|has it been|was it) (?:raining|snowing|hot|cold|warm|sunny|cloudy|humid|early|late|(?:getting |pretty |very |really |still )+\w+)(?: (?:over|out|up|down))? (?:there|here|today|where you are|outside)\b.*`,
  String.raw`where (?:are|['’]re) you (?:calling|joining|dialing|zooming)(?: (?:in|us))?(?: from)?(?: today| right now)*`,
  String.raw`did you (?:have|enjoy) (?:a|your|the) (?:(?:good|nice|great|long|relaxing) )*(?:weekend|holidays?|trip|flight|break|vacation|lunch|thanksgiving|christmas|new year)(?: (?:so far|by the way|off))*|how did you sleep(?: last night| okay| well)?|did you (?:get|make it) (?:here|in|home) \w+|did you (?:find parking|travel far)|was the traffic \w+|have you had (?:your |any |some )?(?:coffee|tea|lunch|breakfast)\b.*`,
  String.raw`(?:is|are) (?:that|those) (?:your (?:dog|cat|kids?|guitar|books?)|[\w ]{2,20} (?:behind you|in the background))`,
  String.raw`(?:(?:do you have|got|have you got|are you doing) )?any(?:thing)?(?: (?:fun|big|exciting|good|nice|special|plans|going on|happening))+(?: (?:for|this|over|on|the|long|planned))* (?:weekend|holidays?|summer|evening|tonight|later|christmas|thanksgiving|new year|rest of (?:the|your) day)`,
  String.raw`did you (?:catch|watch|see) the (?:game|match|fight|news)\b.*`,
  String.raw`(?:would you like|can i (?:get|offer) you) (?:(?:some|a|any) (?:water|tea|coffee|drink)|(?:anything|something)(?: to drink)?)`,
  // Thinking aloud and remarks shaped like questions
  String.raw`where (?:was i|were we|do i even begin|should (?:we|i) (?:start|begin))`,
  String.raw`what (?:was i (?:saying|going to say).*|do i know|time is it(?: (?:over|there|for you|now|where you are))*|else (?:do i have|did i want).*|a (?:day|coincidence))`,
  String.raw`how (?:do|should) i (?:put|say|phrase) (?:this|it|that)|what['’]s the word.*`,
  String.raw`who (?:would have (?:thought|guessed|known|imagined)(?: (?:it|that))?|knew|knows)|why (?:am i|do i keep) (?:telling|asking|saying|mentioning|bringing)\b.*|who (?:doesn|wouldn|hasn)['’]t (?:love|like|want|enjoy)\b.*|how hard can (?:it|that) be|what['’]s not to (?:like|love)`,
  String.raw`(?:is|would)n['’]t (?:that|it) (?:be )?(?:the best|something|great|nice|funny|fun|wild|cool|amazing|crazy|lovely|the truth)|(?:can|would) you (?:believe\b.*|look at (?:that|this))|how (?:cool|funny|great|awesome|crazy|nice|amazing|wild|neat|weird|exciting) (?:is|was) that|how about that|how time flies`,
  String.raw`who am i kidding|who (?:has time for|could forget) \w+|what can i say|what do you know|what more could (?:you|we|i) \w+|where (?:does|did) the time go|am i right|don['’]t you (?:just )?(?:love|hate)\b.*`,
  String.raw`(?:is|are|was|were|do|does|did|have|has|can|will|would) (?:it|you|that|they|he|she|we)(?: really| now)?`,
  String.raw`how \w+ (?:of you|(?:you|we|they) are|it is|that is)`,
  String.raw`no kidding|(?:oh )?did you|is that so|is that right|any luck|see what i mean|you know what i mean`,
  String.raw`(?:you (?:know|there)|(?:can|could|would) you(?: please)?|do you know|any|right|okay|ok|yeah|really|sorry|what|why|how|who|where|when)`,
  // How to answer, not what to answer
  String.raw`(?:can you|would you|could you|please)? ?take (?:a|one)(?: short| quick)? (?:break|moment|second|minute)(?: to (?:think|read|answer|prepare)(?: about (?:it|that|this))?)?|for (?:that|sharing|the explanation)`,
  String.raw`(?:i|we)(?:['’]ll| will) give you (?:a|one|some|another|a few) (?:minutes?|moments?|seconds?|time)(?: to (?:think|read|answer|prepare)(?: about (?:it|that|this))?)?`,
  String.raw`(?:this|that)(?: isn['’]t| is not) a trick question|(?:i['’]m|i am|we['’]re|we are) not looking for (?:a |the )?(?:single |specific |particular |right |perfect )?answer`,
  String.raw`(?:let me|let['’]s|i['’]ll|we['’]ll|i will|we will|i['’]m (?:going to|gonna)|we['’]re (?:going to|gonna))(?: (?:just|also|first|briefly|quickly|now|then|simply|further|better|really|actually|shortly)){0,4} (?:explain|describe|go over|walk you through|summarize|introduce|show you|share)\b.*`,
  String.raw`(?:(?:there(?:['’]s| is) |we have )?no (?:right(?: or wrong)?|wrong|correct|perfect|single|one right) answer(?: (?:here|to (?:this|that)(?: one)?))? )?(?:(?:i|we)(?:['’]d| would)?(?: (?:just|only|really|mostly))* (?:want|like|love) to (?:see|know|understand|hear)|(?:i|we)(?:['’]m| am|['’]re| are)(?: just)? curious) how you (?:think|reason|approach (?:it|this|that|things|problems))(?: (?:here|about (?:it|this|that)))?`,
  String.raw`(?:there(?:['’]s| is) |we have )?no (?:rush|pressure|hurry|worries|problem|time limit|(?:right(?: or wrong)?|wrong|correct|perfect|single|one right) answer)(?: (?:here|at all|on (?:this|that)(?: one)?|to (?:this|that)(?: one)?))?`,
  String.raw`(?:take your time|take as much time as you (?:need|want|like)|feel free to (?:use|think|ask|take)|don['’]t worry|just ask|think (?:aloud|out loud)|(?:in the meantime|while you (?:think|work|do that)) (?:i|we|let me))\b.*|that (?:question|one) (?:is|was|can be|might be|may be) (?:a (?:bit|little) |quite |too |pretty )?(?:broad|vague|open[ -]ended|tricky|difficult|hard|tough)`,
  String.raw`(?:give|take) (?:me|us) (?:a (?:shout|call|break|ring|nod|wave|sign|(?:thumbs|heads)[ -]?up)\b.*|with a grain.*)`,
  String.raw`(?:tell|show|let) (?:me|us)(?: know)? (?:when(?:ever)?|once|if) ` +
    String.raw`(?:to (?:stop|start|continue|slow down|move on)|you(?:['’]re| are) (?:all )?(?:ready|done|finished|stuck|set|good|comfortable)|` +
    String.raw`you (?:have|need|want|get) (?:any |a |some |more )?(?:help|questions?|time|minutes?|moments?|hints?|break|clarification|water|trouble|issues?|stuck|anything|it)|` +
    String.raw`you (?:finish|can['’]t (?:hear|see)|see (?:it|me|my screen))|(?:i|we) (?:should|need to|have to) (?:repeat|clarify|slow down|speak up|stop|start|continue)|` +
    String.raw`(?:i|we)(?:['’]m|['’]re| am| are) (?:talking|going) too (?:fast|slow|quickly)|(?:anything|something)(?: is|['’]s)? (?:unclear|not clear|confusing|wrong|missing|comes up)|` +
    String.raw`(?:it|this|that)(?: is|['’]s)? (?:makes? sense|works for you|unclear|not clear|clear|confusing|too fast|okay|ok|looks good|sounds good|works))` +
    String.raw`(?: (?:please|now|here|for you|yet|to think|from me|at all|to start|to begin))?`,
  String.raw`(?:share|show (?:me|us)) (?:a|the|your) (?:link|screen|doc|document|calendar|availability)\b.*`,
  String.raw`(?:solve|implement|explain|describe|compare|define|discuss|answer|write|type|code|build|do|use|pick|choose|try|take|talk|walk|run|think|start|go|show|say|put|draw|keep|make|give)(?: (?:me|us|through|out|up|on|it|(?:that|this)(?: one| part)?|them|loud|aloud|ahead|your (?:own|best) \w+|some \w+))*(?: (?:in|with|to|by|for|about|and))* (?:(?:however|whenever)|(?:whatever|whichever)(?: \w+)?(?= (?:you(?:['’]d)? (?:like|want|need|prefer|feel|choose)|you(?:['’]re| are)|feels?|works?|makes?|is)\b))\b.*`,
  String.raw`(?:solve|implement|explain|describe|compare|define|discuss|answer|write|type|code|build|do|use|pick|choose|try|take|talk|walk|run|think|start|go|show|say|put|draw|keep|make|give)(?: (?:me|us|through|out|up))* (?:it|that|this|them|your (?:own|best) \w+|(?:some|any) \w+)\b.*?(?: (?:in any (?:language|order|way)|at your own pace|in your own (?:words|time)|as you (?:go|type|code|work|need)|no rush|when(?:ever)? you(?:['’]re| are) (?:ready|done)|in the (?:chat|shared|editor)|and get back to)\b.*| (?:if|as) (?:you(?:['’]d)? (?:like|want|need|prefer|wish|can)|it helps)(?: to| it| them)?)`,
  String.raw`(?:explain|describe|share|(?:walk|talk)(?: (?:me|us))? through|tell (?:me|us))(?: (?:your (?:thinking|reasoning|thought process|thoughts|logic|steps|work)|what you(?:['’]re| are) \w+))? (?:out loud|(?:\w+ )?(?:as|while) (?:you|we)\b).*|(?:write|type|put|paste) .* in the (?:chat|shared|editor|doc)\b.*|(?:do|give it|try) your best(?: \w+)?`,
].map((source) => new RegExp('^(?:' + source + ')$', 'i'))
const inverted = String.raw`(?:do|does|did|is|are|was|were|will|would|can|could|should|have|has|had)`
// Statements shaped like questions: "what we do is…", "which is why…", "would love that".
const statement = [
  /^was (?:wir|mir|mich|uns|sie|ich)\b|^do (?:outro|nosso|meu|seu|lado|ponto|in[ií]cio)(?: |$)/i,
  /^(?:what|how|why|where|when|who) (?:i|we|they|she|he|to(?! you\b))\b/i,
  /^(?:what|how|where|when|who) (?:the|this|that|these|those|our|my|their|his|her|its|it)\b/i,
  /^(?:what|how|why|where|when|who) you\b.*\b(?:is|are|was|were|will|depends|matters)\b/i,
  /^what (?:(?:really|usually|typically|often|actually|normally|generally|mostly) )?(?:(?:happen|matter|come|help|work|change|surprise|excite|attract|interest|impress|follow|count|stand|separate|bother|strike)(?:s|ed|d)|makes|made|came|sets|gets|got|keeps|kept|drives|drew|stood|struck|brings|brought|sold|tends)\b(?:(?!\b(?:when|while|if|once|after|before|(?<!\b(?:of|from|with|for) )that|which|who|where|you|your|and|or|do|does|did|would|will|can|could|should)\b).)*\b(?:is|was|are|were)\b/i,
  /^how (?:people|(?!(?:does|is|was|has)\b)\w+s) (?!(?:do|does|did|is|are|was|were|will|would|can|could|should|have|has)\b)\w+\b.*\b(?:is|are|depends|varies)\b/i,
  /^what (?:happens|comes) after (?:this|that) is\b/i,
  /^what (?:most|many|some|people|everyone|everybody|nobody|no one|customers|users|candidates|folks)\b(?!.*\b(?:do|does|did|would|could|should|are) (?:you|we|they|i)\b)/i,
  /^what(?:['’]s| is) (?!(?:the|your|a|an|it|that|this|their|our|his|her|one)\b)(?:(?!\b(?:when|if|that|who|you|your)\b).)*\b(?:is|are|was)\b/i,
  new RegExp(String.raw`^when (?!(?:(?:exactly|else|specifically) )?${inverted}\b)`, 'i'),
  new RegExp(
    String.raw`^(?:why|where) (?!(?:(?:exactly|else|not) )?${inverted}\b)(?!${inverted}n['’]t).*\b(?:is|was|are)\b`,
    'i',
  ),
  /^which (?:(?:is|are|was|were) (?!(?:the )?(?:better|best|worse|worst|faster|fastest|easier|cheaper|safer|right|correct|preferred|more)\b)|means? (?:that|we|i|it|you|they|the)\b|(?:makes?|made|gets?|got|tells?|shows?|allows?|helps?|lets?|keeps?|saves?|took|takes?) (?:it|us|them|sense|this|me|you|the|a|to|that|people)\b|(?:brings?|gives?|leads?|led|i|we|you|they|he|she|it|would be|will be)\b)/i,
  /^(?:what an? |how \w+ is that$|can imagine\b|(?:did|had|was|were|are|is) (?:the same|a|an|just|founded|what|exactly)\b)/i,
  /^(?:is|was|are|were|have|has|had|will|would|do|did|does|can|could|should) (?:also|been|going|like|love|be|done|make|to|not|just|say|send|have|let|take|feel|agree|note|imagine|confirm|come|call|check|keep|need|never|always|definitely|probably|already|do|recommend|suggest|follow|reach|get|find|see|mostly|mainly|pretty|fully|very|really|based|go (?:either|live|ahead|over|back|with)|flexible|depend)\b/i,
  /^do (?:it|that|this|your best)\b|^did (?:it|that|this) (?:for|at|in my|with|on my|myself|twice|once|before|too|because)\b/i,
  /^(?:have|has) (?!(?:you|they|we|i|it|he|she|that|this|these|those|the|your|our|their|there|any\w*|every\w*|people)\b)|^have your \w+ (?:handy|ready|open|nearby|up)\b/i,
  /^(?:was|were) \w+ing\b|^(?:is|are) (?:looking|hiring|growing|trying|working|planning|expanding|coming|getting|doing|hoping)\b/i,
  /^(?:can|could|will|would|should) (?:share|give|offer|provide|try|tell|show|leave|start|move|run|read|update|email|connect|schedule|explain|introduce)\b|^(?:do|does|did) (?:think|see|believe|want|know|wish|hope|appreciate|expect)\b/i,
  /^any (?!(?:\w+ )?(?:thoughts|ideas|questions|suggestions|objections|feedback|regrets|experience|concerns?|weaknesses|examples?|background|exposure|interest|edge cases|blockers?|downsides?|drawbacks?|updates?|risks?|issues?|problems?|trouble|gaps|trade-?offs|reasons?|reason|advice|tips)\b)|^any (?:(?!(?:we|you|i) )\w+ ){1,2}(?:you (?:have|need|get|want) )?(?:can|should|will|would|are|is|go|goes)\b/i,
]

function sentences(text: string) {
  return text
    .split(/\n+|(?<=[.!?])(?<!\b(?:vs|dr|mrs?|ms|e\.g|i\.e)\.)\s+|(?<=[。？！।])\s*/iu)
    .map((s) => s.trim())
    .filter(Boolean)
}

function cleanPrompt(line: string) {
  return line.replace(speaker, '').replace(/\s+/g, ' ').trim().replace(leadIn, '')
}

const fragmentEndings = [
  /\b(?:(?:experience|familiar|comfortable|deal|dealing|dealt) with|(?:advantages|disadvantages|benefits|downsides|kinds?|types?|sorts?|examples?|terms|parts?|difference|complexity|purpose|importance|impact|array|list|number|pair) of|(?:go|went|move|moved|switch|migrate) from|(?:system|service|way|project|something|function|feature|product|tool) that)$/i,
  /^(?:how|what|why|which|who|when|where|whose|what['’]s|how['’]s)$/i,
  /^(?:(?:how|what|why|which|when|where)(?: \w+)? )?(?:can|could|would|should|will|do|does|did|have|has|had|is|are|was|were)(?: (?:you|we|they|i)(?: please)?)?$/i,
  /(?<!\b(?:they|he|she|it|that|this) )\b(?:tell|show|give|walk|talk|take|run) (?:me|us)(?: through)?$/i,
  /\b(?:about|the|a|an|your|our|their|my|to|and|or|between|if|than|versus|because|what|which|whether|when|where|(?:a time|how|when|why|if|that) you)$/i,
  /\b(?:a time|an example of|your (?:biggest|greatest|most|last|previous|current)|your role in|explain (?:how|why)|you (?:would|could|had to))$/i,
  /^(?:(?:how |what )?(?:can|could|would|will) you (?:please )?)?(?:describe|explain|compare|define|introduce|share|tell|show|walk|give|talk|take|discuss|solve|design|handle|approach|address|manage)$/i,
  /\b(?:the|your) most (?:challenging|difficult|recent|important|successful|memorable)$/i,
]
// "Who do you report to" is complete. "What do you want to" is not.
const complete = [
  new RegExp(
    String.raw`\b(?:who|what|which|where)\b.* ${inverted} .*\b(?:report(?:ing|ed)?|appl(?:y|ied|ying)|migrat(?:e|ed|ing)|mov(?:e|ed|ing)|switch(?:ed|ing)?|belongs?|maps?|talk(?:ed|ing)?|speak(?:ing)?|listen(?:ing)?|look up|look(?:ing)? forward|connects?|escalated?|points?|refer|relate|compared?|sen[dt]|sell(?:ing)?|presented|(?:are|get) you used) to$`,
    'i',
  ),
  new RegExp(
    String.raw`\b(?:who|what|which)\b.*\b${inverted} .*\b(?:thinking|cared?|talk(?:ed|ing)?|worr(?:y|ied)|passionate|excited|nervous|curious|asking|writing|reading|learning|concerned|(?:that|this|the|your)(?: \w+){0,2}? (?:project|role|job|team|product|company|paper|thesis|talk|app|position|startup|service|meeting)|(?:was|is) (?:that|this)|was it) about$`,
    'i',
  ),
  /\b(?:we|you|i) should (?:think|worry|know|talk) about$|\bare you (?:used|up) to$/i,
]
const cutOff =
  /^(?:how|what|why|when|where) (?:would|could|should|did|do) you$|\b(?:the|an|our|their|your|your (?:biggest|greatest|most|last|previous|current)|a time(?: when)?(?: you)?|an example of|tell (?:me|us) about)$/i
const promptVerb =
  /^(?:tell|show|give|walk|talk|take|run|describe|explain|share|discuss|design|write|outline|compare|define|introduce|implement|solve|given|find|return|merge|build|create|sketch|optimi[sz]e|refactor)\b/i

/** True when a recognizer break leaves an unfinished prompt. */
export function isQuestionFragment(text: string): boolean {
  const line = sentences(text).at(-1) ?? ''
  const ending = line.slice(-200).replace(/[.,…-]+$/u, '')
  if (complete.some((pattern) => pattern.test(ending))) return false
  if (unfinished(line)) return true
  // "That's great, can you tell me about" is unfinished as well.
  const start = Math.max(promptOnset(line, true), line.search(/\b(?:can|could|would|will) you[^?]*$/i))
  return start > 0 && unfinished(line.slice(start))
}

function unfinished(text: string): boolean {
  const spoken = cleanPrompt(text)
  const q = spoken.replace(/[.,:…?？—-]+$/u, '').trim()
  if (!q || q.endsWith('!')) return false
  // Recognizers also put a question mark on a phrase that was cut off.
  if (/[?？]$/u.test(spoken)) return cutOff.test(q)
  if (
    /^(?:คุณช่วย|คุณคิดว่า|ทำไมคุณ(?:ถึง)?|อะไรคือ|ช่วย(?:เล่า|อธิบาย)(?:เรื่อง|เกี่ยวกับ|ให้ฟัง)?|เล่าเกี่ยวกับ)$/u.test(
      q.replace(/\s/g, ''),
    )
  )
    return true
  const foreign = q.replace(foreignLead, '')
  if (
    /^请(?:你|您)?(?:介绍|解释|说明|分享)(?:一下)?$|^(?:क्या )?आप(?: मुझे| अपने)+$/u.test(foreign) ||
    foreignEndings.some((ending, i) => ending.test(foreign) && speechPrompts[i].test(foreign))
  )
    return true
  if (!interrogative.test(q) && !promptVerb.test(q)) return false
  if (followUp.test(q) || /^(?:who|how|where) (?:are|were) you$|\byou (?:do|have)$/i.test(q)) return false
  return fragmentEndings.some((pattern) => pattern.test(q))
}

/** True for a line that only makes sense as the end of the previous question. */
export function isContinuation(text: string) {
  const line = text.trim()
  return (
    /^(?:and|or|but|including|especially|particularly|specifically|such as|like|with|without|using|assuming|given|for (?:example|instance)|in terms of|as well as|plus|if|when|while|because|so that|from|in|on|at|of)\b/i.test(
      line,
    ) &&
    !/^(?:and|but|or|so|if|when) (?:i|we|they|then|he|she|it|you|that['’]?s|this)\b/i.test(line) &&
    !isCheck(cleanPrompt(line)) &&
    !/\b(?:take your time|no (?:rush|pressure|hurry|worries|problem|time limit)|(?:right|wrong) answer|feel free|don['’]t worry|out loud|let me know|just ask|of course|like i said|that said|in the meantime|while you think|i['’](?:ll|m)|i will|we['’](?:ll|re)|we have)\b/i.test(
      line,
    ) &&
    !detectQuestion(line)
  )
}

/** Join adjacent speech chunks while preserving Thai word boundaries. */
export function joinSpeech(first: string, second: string) {
  const left = first
    .trim()
    .replace(/[.,:…?？—-]+$/u, '')
    .trimEnd()
  const right = second.trim()
  const noSpace = /[\u0E00-\u0E7F]$/u.test(left) && /^[\u0E00-\u0E7F]/u.test(right)
  if (noSpace) return right.startsWith(left) ? right : left + right
  // Recognizers sometimes repeat the start of a question after a pause.
  // Require a multi-word overlap so "that that" can still be transcribed.
  const before = left.split(/\s+/)
  const after = right.split(/\s+/)
  for (let n = Math.min(before.length, after.length, 10); n >= 2; n--) {
    if (before.slice(-n).join(' ').toLowerCase() === after.slice(0, n).join(' ').toLowerCase())
      return [...before, ...after.slice(n)].join(' ')
  }
  return (left + ' ' + right).trim()
}

// Conversation checks and indirect statements also end in ไหม or อะไร.
const thaiCheck = new RegExp(
  String.raw`^(?:คุณ)?(?:ได้ยิน|เห็น(?:หน้า)?จอ|เห็นสไลด์|เสียง(?:ดัง|ชัด)|สบายดี|สวัสดี|โอเค)` +
    String.raw`|^(?:คุณ)?(?:เข้าใจ|พร้อม(?:แล้ว)?|ใช่|จริง|ชัดเจน|ยังอยู่|ต้องการเวลา(?:คิด)?)(?:ไหม|มั้ย|หรือเปล่า|หรือไม่|หรือยัง)$` +
    String.raw`|^(?:ขอเวลา|(?:จะ)?ให้(?:ผม|เรา|ดิฉัน)?(?:ถาม|พูด)ซ้ำ|แล้วแต่|(?:ช่วย)?(?:เปิดกล้อง|เปิดไมค์|พูดดัง|รอสักครู่)|เดี๋ยว(?:ผม|เรา|ดิฉัน)?จะ(?:เล่า|อธิบาย|บอก))`,
  'u',
)
function bareThai(text: string) {
  return text
    .replace(/\s+/g, '')
    .replace(
      /^(?:(?:สวัสดี|ขอบคุณ(?:มาก)?|ดี(?:มาก)?)(?:ครับ|คะ|ค่ะ)|งั้น|โอเค(?:ครับ|คะ|ค่ะ)?(?!ไหม|มั้ย|หรือ|นะ|$))+/u,
      '',
    )
    .replace(/[.?!？]+$/u, '')
    .replace(/(?:นะ)?(?:ครับ|คะ|ค่ะ|ฮะ|จ๊ะ|จ้ะ)$/u, '')
}
function thaiQuestion(text: string) {
  const q = bareThai(text)
  if (
    !q ||
    thaiCheck.test(q) ||
    // "If a customer does not understand, what would you do" is a question.
    (!/^(?:ถ้า|หาก|เวลา|เมื่อ(?!กี้)|สมมติ)/u.test(q) &&
      /(?:ไม่รู้|ไม่ทราบ|ไม่แน่ใจ|ไม่เข้าใจ|ไม่มีอะไร|ไม่เป็นอะไร|รู้แล้วว่า|เข้าใจแล้วว่า|เคยถามว่า|เขาถามว่า|ถามผมว่า|บอกว่า)/u.test(
        q,
      ))
  )
    return false
  return (
    /[?？]$/u.test(text) ||
    /^(?:(?:คุณ)?(?:ช่วย|ลอง|กรุณา|รบกวน|โปรด)|อยากให้คุณ)?(?:แนะนำตัว|เล่าเกี่ยวกับ|เล่าถึง|อธิบาย|ยกตัวอย่าง|ขยายความ)/u.test(
      q,
    ) ||
    /^(?:ทำไม|เพราะอะไร|อะไรคือ|เพราะเหตุใด|คุณช่วยเล่า|ช่วยเล่า|คุณมีคำถาม$|(?:อะไร|ใคร)(?:เป็น|ทำให้|คือ)|คุณ(?:ชอบ|อยาก|ถนัด).*หรือ)/u.test(
      q,
    ) ||
    /(?:อะไร|ใคร|ที่ไหน|อย่างไร|ยังไง|กี่).*บ้าง$/u.test(q) ||
    /(?:อะไร|อย่างไร|ยังไง|แค่ไหน|ใคร|กี่(?:ปี|คน|เดือน|วัน|ครั้ง|ชั่วโมง|โปรเจกต์)|เมื่อไหร่|เมื่อไร|เท่าไหร่|เท่าไร|เพราะอะไร|เพราะเหตุใด|ที่ไหน|ตรงไหน|แบบไหน|อันไหน|ไหม|มั้ย|หรือเปล่า|หรือไม่|หรือยัง)(?:อีก)?(?:บ้าง|หน่อย)?$/u.test(
      q,
    )
  )
}

function promptIn(line: string): string | null {
  const q = cleanPrompt(line)
  if (/^why[?？]$/i.test(q)) return q
  if (!q || isCheck(q) || isQuestionFragment(line)) return null
  // A polite particle ends a Thai clause, so test each one but keep the whole line.
  if (/[ก-๛]/u.test(q)) return q.split(/(?<=ครับ|ค่ะ|คะ|โอเค)\s+/u).some(thaiQuestion) ? q : null
  if (q.length < 4) return null
  // "I asked how you prioritize" reports a question. A new one may still follow.
  if (
    /^(?:when )?(?:i|they|he|she|someone|the \w+)(?: just| already| once)? (?:asked|quoted|said|wondered)\b(?!.*\?$)/i.test(
      q,
    )
  )
    return embeddedPrompt(q)
  if (speechPrompts.some((re) => re.test(q.replace(foreignLead, '')))) return q
  // A second prompt inside the same sentence belongs to the first. Check the
  // opening clause separately because "Why us, and why are you leaving?" can
  // otherwise match the statement pattern for "why ... is/are ...".
  const first = q.split(/,?\s+(?:and|or|but)\s+/i, 1)[0]
  const direct = interrogative.test(q) && !statement.some((pattern) => pattern.test(q))
  const multipart =
    first !== q &&
    (followUp.test(first) ||
      softRequest.test(first) ||
      (interrogative.test(first) &&
        !statement.some((pattern) => pattern.test(first)) &&
        promptOnset(q.slice(first.length)) >= 0))
  if (request.test(q) || indirect.test(q) || tasks.some((pattern) => pattern.test(q))) return q
  if (/[?？]$/.test(q)) return direct || multipart ? q : (embeddedPrompt(q) ?? q)
  const question = q.replace(/[.,!]+$/, '') + '?'
  if (followUp.test(q)) return /^(?:why not|what else|what next)\.$/i.test(q) ? null : question
  if (softRequest.test(q)) return q
  const spoken = line.replace(speaker, '').trim()
  if (elliptical.some((pattern) => pattern.test(spoken) || pattern.test(q))) return question
  if (q.split(' ').length < 3) return null
  if (direct || multipart) return question
  return embeddedPrompt(q)
}

function isCheck(prompt: string) {
  const plain = prompt.replace(/,/g, '').replace(/[?.!？\s]+$/u, '')
  // "Why reinvent the wheel, right?"
  if (/^why\b[^?]*, right\??$/i.test(prompt)) return true
  if ([plain, plain.replace(foreignLead, '')].some((q) => foreignCheck.test(q))) return true
  return !another.test(plain) && noise.some((pattern) => pattern.test(plain))
}

/** Small talk and device checks that never need an answer. */
export function isNoise(text: string) {
  return sentences(text).every((line) => {
    const q = cleanPrompt(line)
    // Thai, Chinese and Japanese do not put spaces between words.
    const short = /[\u0E00-\u0E7F\u3040-\u30FF\u4E00-\u9FFF]/u.test(q) ? q.length < 5 : !/\S\s+\S/.test(q)
    return short || isCheck(q) || thaiCheck.test(bareThai(q))
  })
}

// "So what do we do? We build tools for hospitals." The speaker answers it.
function selfAnswered(question: string, next = '') {
  return (
    /^(?:(?:what|how|why) (?:do|did) (?:we|i)\b|(?:why|how) (?:do|does|did|is) (?:that|this|it)\b|what does (?:that|this|it) mean\b)/i.test(
      cleanPrompt(question),
    ) &&
    /^(?:well|because|it means|that means|(?:we|i)(?! (?:have|need|want|can|only|already)\b)|it['’]s (?:actually|pretty|really|just|basically|simple))\b/i.test(
      next,
    )
  )
}

/** Return the latest complete question or interview prompt in a final speech segment. */
export function detectQuestion(text: string): string | null {
  const lines = sentences(text.slice(-4000))
  for (let i = lines.length - 1; i >= 0; i--) {
    const question = promptIn(lines[i])
    if (!question || selfAnswered(lines[i], lines[i + 1])) continue
    // Keep the setup sentence with the question that depends on it.
    const setup = i > 0 ? cleanPrompt(lines[i - 1]) : ''
    return scenario.test(setup) && setup.search(scenario) === 0 && !promptIn(lines[i - 1])
      ? setup + ' ' + question
      : question
  }
  return null
}

function excerpt(text: string, limit = 130) {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > limit ? clean.slice(0, limit).replace(/\s+\S{0,20}$/, '') + '…' : clean
}

function turns(text: string, limit = 30000) {
  return text
    .slice(-limit)
    .split(/\n+/)
    .flatMap((line) => {
      const label = line.trim().match(speaker)?.[1] || ''
      const mine = /^(you|me|candidate)$/i.test(label)
      return sentences(line.trim().replace(speaker, '')).map((t) => ({ text: t, mine }))
    })
}

const day = '(?:mon|tues|wednes|thurs|fri|satur|sun)day'
const commitment = new RegExp(
  String.raw`\b(?:i|we|they)(?:['’]ll| will| need to| should| have to)\b|\b(?:next step|action item|by (?:tomorrow|${day}|next|the end)|follow up|due (?:on|by|date|tomorrow|next|${day}))\b`,
  'i',
)
const decision = /\b(?:decided|agreed|settled on|approved|confirmed|let['’]s|going with|chose)\b/i
const undecided =
  /\b(?:not|never|no|haven['’]t|hasn['’]t|hadn['’]t|didn['’]t) (?:\w+ )?(?:decided?|agreed?|settled?|approved?|confirm(?:ed)?|chosen?|choose)\b/i
const closing =
  /\b(?:thank(?:s| you)|bye|have a (?:great|good|nice)|wrap(?:ping)? up|let you (?:go|get)|(?:at|out of) time|nice (?:to meet|meeting|talking))\b|ขอบคุณ|สวัสดี|ลาก่อน/iu
function onlyClosing(text: string) {
  if (!closing.test(text)) return false
  // "Let's wrap up" alone is a farewell. "Wrap up billing by June" is work.
  const rest = text.replace(
    /\b(?:let['’]s|(?:we|i)(?:['’]ll| will| need to| should| have to)) (?:wrap up|let you go)(?=(?: (?:now|here|soon|everyone|folks|for today))*(?:[,.!]|$| thanks?))/gi,
    '',
  )
  return !decision.test(rest) && !commitment.test(rest)
}
/** Three words, or a similar length in a language written without spaces. */
function substantial(text: string) {
  return /[\u0E00-\u0E7F\u3040-\u30FF\u4E00-\u9FFF]/u.test(text)
    ? text.length >= 8
    : text.split(/\s+/).length >= 3
}

function recap(lines: string[]) {
  if (!lines.length)
    return 'There’s no transcript yet. Start listening or add a line of conversation, then ask for a recap.'
  const latest = [...new Set([...lines].reverse())]
  const question = latest.find((t) => detectQuestion(t))
  const statements = latest.filter(
    (t) => substantial(t) && !onlyClosing(t) && !isNoise(t) && !detectQuestion(t),
  )
  const decided = statements.find((t) => decision.test(t) && !undecided.test(t))
  const action = statements.find((t) => t !== decided && commitment.test(t))
  const topic = statements.find((t) => t !== decided && t !== action)
  const items = [
    topic && 'Discussion — ' + excerpt(topic),
    decided && 'Decision or proposal — ' + excerpt(decided),
    action && 'Next step mentioned — ' + excerpt(action),
    question && 'Last question — ' + excerpt(question),
  ].filter(Boolean)
  return items.length ? items.join('\n') : 'Most recent comment — ' + excerpt(latest[0] || '')
}

function profileDetails(profile: string, question: string) {
  const role = profile.match(/^Role:[ \t]*([^\n]+)/im)?.[1]?.trim()
  const background = profile.split(/^Instructions:/im)[0] || ''
  const facts = sentences(
    background
      .replace(/^(?:name|role):.*$/gim, '')
      .replace(/^background:\s*/im, '')
      // PDF text wraps a sentence over several lines.
      .replace(/([^\s.!?:;])\n(?=[a-z]|\d+(?:\.\d+)?%)/g, '$1 '),
  )
    .map((text) => text.replace(/^[-•*]\s*/, ''))
    // A pasted job description talks about "you" and "we".
    .filter(
      (t) =>
        t.length > 8 &&
        !/@|https?:|(?:\d[ ().+-]*){9}|^(?:you|your|we|our|about (?:the|this) (?:job|role))\b/i.test(t),
    )
  function keywords(text: string) {
    return new Set(
      (text.toLowerCase().match(/[a-z]{4,}/g) || []).map((w) => w.replace(/(?<=.{4})(?:ed|ing|s)$/, '')),
    )
  }
  const words = keywords(question)
  function score(fact: string) {
    const overlap = [...keywords(fact)].filter((w) => words.has(w)).length
    return (
      overlap * 2 +
      Number(
        /\d\s?%|\b\d[\d,.]*[kmx]?\+? (?:percent|users|customers)\b|\b(?:built|shipped|led|improved|reduced|launched|designed)\b/i.test(
          fact,
        ),
      )
    )
  }
  const best = facts
    .map((text) => ({ text, score: score(text) }))
    .filter((f) => f.score > 0)
    .sort((a, b) => b.score - a.score)[0]?.text
  return { role: role && excerpt(role, 65), fact: best && excerpt(best, 160) }
}

// Short, self-contained explanations for prompts that can be answered offline.
const concepts: [RegExp, string][] = [
  [
    /\b(?:react hooks?|usestate|useeffect)\b/i,
    'Hooks let React function components use features like state and effects. useState keeps a value between renders and offers a setter that schedules a new render. useEffect synchronizes the component with external systems, such as a connection you open on mount and close during cleanup.',
  ],
  [
    /\bvar\b.*\b(?:const|let)\b|\blet\b.*\bconst\b|\bconst\b.*\blet\b/i,
    'In JavaScript, let and const are block-scoped. Use let when the variable needs a new value, and const when the binding stays the same. A const object can still be mutated. Inside a function, var is scoped to the whole function, even if declared inside a block.',
  ],
  [
    /\b(?:promise|async|await)\b.*\b(?:javascript|js|async|await|promise)\b|\bjavascript promises?\b/i,
    'A promise represents a future result. An async function always returns a promise, and await pauses that function until a result is available while other work can continue. Use try/catch for a rejected promise, and Promise.all when independent requests can run together.',
  ],
  [
    /\bbinary search\b/i,
    'Binary search repeatedly halves a sorted search space. Compare the middle value to the target, discard the half that cannot contain it, and stop on a match or an empty range. It takes O(log n) time and O(1) extra space when implemented iteratively on an array.',
  ],
  [
    /\btwo sum\b/i,
    'Scan the array once with a map of earlier values to indices. For each value x, look up target − x. If it exists, return the two indices. Otherwise store x and its index. Looking up before inserting prevents reusing the same element. This takes O(n) expected time and O(n) space.',
  ],
  [
    /\breverse (?:a |the )?linked list\b/i,
    'Keep a previous node, initially null, and a current node at the head. Save the next pointer, point current back to previous, then advance both variables. When current is null, previous is the new head. This takes O(n) time and O(1) extra space.',
  ],
  [
    /\bstack\b.*\bqueue\b|\bqueue\b.*\bstack\b/i,
    'A stack removes the most recently added item first, like an undo history. A queue removes the oldest item first, like a line of print jobs. Use a stack for backtracking and a queue for breadth-first search.',
  ],
  [
    /\bhash (?:map|table)s?\b|\bhashmaps?\b/i,
    'A hash map stores key-value pairs. A hash function chooses a bucket for each key. Different keys can land in the same bucket, so the map also checks key equality. Lookup and insertion typically take O(1) time on average, with O(n) worst-case lookup in a simple implementation.',
  ],
  [
    /(?<!\b(?:to|deal|sales?|account) )\bclosures?\b/i,
    'A closure lets a function keep access to variables from the scope where it was created, even after that outer function returns. For example, a counter factory can return an increment function that remembers its own private count. Each call to the factory creates a separate count.',
  ],
  [
    /\b(?:inner|left|right|sql) (?:outer )?join\b/i,
    'An INNER JOIN returns matching pairs of rows. A LEFT JOIN also preserves every unmatched row on the left, with nulls for columns on the right. A RIGHT JOIN preserves the right side instead. To list every customer, including those without orders, start with customers and left join orders.',
  ],
  [
    /\b(?:restful|rest api|rest architecture)\b/i,
    'REST is a style for designing networked systems around resources. In an HTTP API, a URL can identify an order, GET can retrieve it, and DELETE can remove it. Each request carries the context needed to process it, which lets different servers handle successive requests.',
  ],
  [
    /\brecursion\b/i,
    'Recursion solves a problem by calling the same function on a smaller instance. A base case stops the calls, and each step must move toward it. For example, walking a tree recursively visits each child until a node has no children. The call stack grows with tree depth.',
  ],
  [
    /\b(?:a\/b|ab|split) test(?:s|ing)?\b/i,
    'Randomly assign eligible users to a control and a variant. Pick one primary outcome and guardrail metrics before starting, then decide how much data you need. Compare the effect and its uncertainty, check for side effects, and decide whether the improvement is meaningful enough to ship.',
  ],
]

function interviewFollowUps() {
  return [
    '• What would you want someone in this role to accomplish in their first three months?',
    '• What’s a recent decision the team made together?',
    '• What challenge would you want the new hire to take on first?',
  ].join('\n')
}

function salesReply(q: string) {
  if (/\b(?:cost|expensive|price|pricing|budget|discount)\b/i.test(q)) {
    return '“Before we talk numbers, which users and features should we include? I’d like to compare the full cost with what the current process costs your team.”\nUse only verified rates. Flag any pricing details you still need to confirm.'
  }
  if (/\b(?:competitor|compare|alternative|different|better than|switch)\b/i.test(q)) {
    return '“What’s working well in your current setup, and what would have to improve to make switching worthwhile?”\nOffer a side-by-side trial on that workflow and agree on one outcome the team can measure.'
  }
  if (/\b(?:implementation|rollout|onboarding|timeline|how long|integrate)\b/i.test(q)) {
    return '“Which systems need to work on day one, and who will own the rollout on your side?”\nConfirm the dependencies before proposing dates. Suggest a small pilot with clear success criteria.'
  }
  return '“Could you walk me through how you do this today and where it slows you down? What would a better result look like for your team?”\nUse their answer to pick one relevant example you can demonstrate.'
}

function persuasionReply(q: string, mode: string, profile: string) {
  // A design team can make logos, and latency can influence throughput.
  // Require an appeal, an audience, or an explicit request for a definition.
  const influence =
    /\b(?:influenc(?:e|ed|ing) (?:without|others|people|someone|stakeholders|leadership|management|a team|a decision|your team|your peers)|(?:you|we|i) (?:\w+ )?(?:influence|influenced)|(?:get|gain|build|win|secure) (?:\w+ )?buy[ -]?in)\b/i.test(
      q,
    )
  const persuasion = /\b(?:persua(?:sion|sive(?:ly)?|de[ds]?|ding)|convinc(?:e[ds]?|ing))\b/i.test(q)
  const definition = /^(?:what['’]s|what (?:is|does)|define|explain|compare|distinguish)\b/i.test(q)
  const appeals =
    /\b(?:rhetoric|rhetorical appeals?|rhetorical triangle|pathos)\b/i.test(q) ||
    (/\b(?:ethos|logos)\b/i.test(q) &&
      /\b(?:rhetorical|appeal|argument|persuasion|public speaking|ethos and logos)\b|^(?:what is|define|explain) (?:ethos|logos)[?.!]*$/i.test(
        q,
      ))
  if (
    mode === 'Interview' &&
    (persuasion || influence || appeals) &&
    /\b(?:a time|a situation|did you|you (?:persuaded|convinced|influenced)|example (?:of (?:how|when) you|from your))\b/i.test(
      q,
    )
  ) {
    const { fact } = profileDetails(profile, q)
    const detail = fact && /\b(?:persuad\w*|convinc\w*|influenc\w*|stakeholders?|buy[ -]?in)\b/i.test(fact)
    return (
      'Choose a real decision you helped shape. Name the stakeholder’s objection and the goal you shared. Explain what evidence you brought, how their feedback affected your proposal and what they ultimately decided.' +
      (detail ? '\nA detail from your background to consider — “' + fact + '”' : '')
    )
  }
  if (/\brhetorical questions?\b/i.test(q)) {
    return 'A rhetorical question makes a point without expecting an answer. “What good is a faster checkout if customers still can’t pay?” directs attention to successful payments. Follow it with evidence about failed transactions.'
  }
  if (/\b(?:rhetorical (?:devices?|techniques?)|anaphora)\b/i.test(q)) {
    return 'Anaphora repeats words at the start of successive clauses. “We need a clear owner. We need a deadline. We need a way to measure success.” The repetition gives each request equal weight. Parallelism gives the clauses the same grammatical structure.'
  }
  if (/\bkairos\b/i.test(q)) {
    return 'Kairos means choosing the opportune moment for an argument. A proposal to improve reliability is easier to assess during an incident review, when the team has the failure data and can still change the next release plan.'
  }
  if (appeals) {
    return 'Rhetoric is the art of shaping a message for an audience and a purpose. Ethos builds credibility, logos uses reasoning, and pathos appeals to emotion. To argue for a checkout fix, I’d show how I measured failures, explain why the evidence points to a timeout, and describe the frustration of a customer who can’t pay.'
  }
  if (!persuasion && !influence && !(definition && /\binfluence(?: mean)?[?.!]*$/i.test(q))) return
  // Leave the hiring pitch to the branch that uses the role and profile.
  if (mode === 'Interview' && /\b(?:hire you|good fit)\b/i.test(q)) return
  if (/\bmanipulat(?:e|ion|ive|ing)\b/i.test(q)) {
    return 'Ethical persuasion gives someone reasons they can evaluate and room to say no. Manipulation undermines that choice, for example by hiding a fee or inventing urgency. I’d disclose the full cost, compare alternatives fairly and invite questions before asking for a decision.'
  }
  if (definition && /\b(?:persuasion|influence)\b/i.test(q) && !/\b(?:how|without|your)\b/i.test(q)) {
    return 'Influence is the effect someone has on what others think or do. Persuasion is a deliberate attempt to change a belief or decision through communication. A teammate can influence how others review code simply by example. Making a case for a new review policy is persuasion.'
  }
  if (mode === 'Sales') {
    if (/\b(?:cost|expensive|price|pricing|budget|discount|competitor|switch)\b/i.test(q))
      return salesReply(q)
    return '“What would make a trial worthwhile for your team? Let’s pick one workflow, measure its current cost, then compare it with a pilot that includes training and setup time. Which result would justify switching?” Agree on the success criteria before offering a recommendation.'
  }
  if (mode === 'Technical') {
    if (
      !/\b(?:latency|faster|speed|scale|scaling|performance|throughput|migrat\w*|database|architecture)\b/i.test(
        q,
      )
    )
      return '“I’d bring a concrete failure case to the design review, compare how each option handles it and agree on an acceptance test. I’d document the trade-off and the rollback plan so the team knows when to revisit the decision.”'
    return '“I’d benchmark both options under the same load. Let’s compare p95 latency, the time within which 95% of requests finish, and use the error rate as a guardrail. How much faster would the new design need to be to justify its migration cost?”'
  }
  if (mode === 'Meeting') {
    return '“Which risk makes you hesitate? Let’s agree on the decision criteria, compare the proposal with our current approach and test the riskiest assumption in a small pilot. Who can own the test, and when should we review the results?”'
  }
  if (
    influence ||
    /\b(?:stakeholders?|team|colleagues?|peers?|manager|leadership|someone|others)\b/i.test(q)
  ) {
    return '“When I can’t mandate a decision, I’d ask what outcome the other person is responsible for. I’d restate their strongest objection and check that I understood it. If we disagree about the risk, I’d propose a reversible pilot and agree up front on what evidence would change either of our minds.”'
  }
  return 'Make one claim and give the evidence. The warrant explains why that evidence supports the claim. If a pilot cuts waiting time, show how its workload compares with normal demand. Acknowledge what the pilot couldn’t test and ask for a decision on the next step.'
}

function nextStep(lines: string[]) {
  const last = lines.at(-1)
  if (!last)
    return 'Try asking “What would make this conversation useful for you today?” Then confirm the main goal before getting into details.'
  const prompt = commitment.test(last)
    ? '“Who will own that next step, and when should we check back?”'
    : '“What would a good outcome look like, and what’s the biggest constraint right now?”'
  return 'Pick up on “' + excerpt(last, 110) + '”\n' + prompt
}

function screenHelp(hasImage: boolean) {
  return (
    (hasImage ? 'The local coach can’t read the shared image.' : 'I don’t have a screen image.') +
    ' Paste the question or describe what’s visible. For a chart, include the axes, units and two values to compare.'
  )
}

export function localAnswer(input: CoachInput): string {
  const { question, profile, mode, history, transcript, hasImage } = input
  const conversation = turns(transcript)
  const lines = conversation.map((t) => t.text)
  const others = conversation.filter((t) => !t.mine)
  // A microphone-only rehearsal labels the interviewer's prompts as "You".
  const remote = others.length ? others.map((t) => t.text) : lines
  const interview = /interview/i.test(mode)
  const ask = question.trim().slice(0, 4000)
  if (
    /\b(?:(?:my|the|this|shared|your) (?:screen(?:shot)?|image|picture|slide)|on screen|screen context)\b(?! (?:reader|deck|size))/i.test(
      ask,
    ) &&
    !/\byou (?:built|made|designed|created|shipped|worked)\b|\b(?:did|have) you\b/i.test(ask)
  )
    return screenHelp(hasImage)
  if (
    /^(?:(?:summari[sz]e|recap|give me a (?:summary|recap))(?!.*\byour\b)|meeting (?:notes|summary)|what did (?:we|i) (?:discuss|miss))/i.test(
      ask,
    )
  )
    return recap(turns(transcript, Infinity).map((t) => t.text))
  if (
    /^(?:suggest |give me (?:some )?|ask (?:a )?)?follow[ -]?up(?:s| questions?)?|^what (?:should|could|can) i ask/i.test(
      ask,
    )
  ) {
    if (interview) return interviewFollowUps()
    if (mode === 'Sales') return salesReply(remote.at(-1) || '')
    return nextStep(remote) + '\n“What would change your mind about this approach?”'
  }
  if (
    /^(?:shorten|make (?:that|it|this) (?:shorter|concise)|say (?:that|it) in one sentence)/i.test(ask) &&
    history.trim()
  ) {
    const previous =
      history
        .split(/^(?:assistant|answer|thinkly):\s*/im)
        .at(-1)
        ?.trim() || ''
    return excerpt(sentences(previous)[0] || previous, 150)
  }
  const auto =
    !ask ||
    /^(?:what (?:should|can|could|do) i say|how (?:should|can|do) i (?:respond|reply)|answer (?:their|the|that|this|last)|get (?:an )?answer|give me helpful information|help me (?:respond|answer))\b/i.test(
      ask,
    )
  // “What should I say to persuade the team?” already names the task.
  if (auto && ask) {
    const explicit = persuasionReply(ask, mode, profile)
    if (explicit) return explicit
  }
  const q = auto ? detectQuestion(remote.slice(-4).join('\n')) || (mode === 'Sales' && remote.at(-1)) : ask
  if (!q) return hasImage ? screenHelp(true) : nextStep(remote)
  if (
    interview &&
    /\b(?:questions for (?:me|us)|any (?:other |more )?questions|anything (?:you|you['’]d) (?:want|like) to ask)\b/i.test(
      q,
    )
  )
    return interviewFollowUps()
  const persuasion = persuasionReply(q, mode, profile)
  if (persuasion) return persuasion
  // "Tell me about a time you ran an A/B test" asks for a story, not a definition.
  const personal =
    /\b(?:did|have|had|were|are) you\b|\byou(?:['’]ve)? (?:ran|built|used|led|made|worked)\b|\byour\b(?! understanding)|\ba time\b/i.test(
      q,
    )
  const concept = !personal && concepts.find(([match]) => match.test(q))
  if (concept) return concept[1]
  if (mode === 'Sales') return salesReply(q)

  const { role, fact } = profileDetails(profile, q)
  const example = fact
    ? 'A detail from your background to consider — “' + fact + '”'
    : 'Pick one real example and include a specific result you can explain.'
  const target = role ? 'the ' + role + ' role' : 'this role'
  if (
    /\b(?:about yourself|introduce yourself|your background|your (?:resume|résumé|cv)|who are you)\b/i.test(
      q,
    )
  ) {
    return (
      'Open with your current focus and how it connects to ' +
      target +
      '.\n' +
      example +
      '\nClose with what you’d like to work on next and why it fits here.'
    )
  }
  if (/\b(?:weakness|weaknesses|need to improve|work on yourself|development area)\b/i.test(q)) {
    return 'Name a real skill you’re developing. Describe one time it affected your work, the habit you changed, and how you check whether that change is helping. Finish with a recent sign of progress.'
  }
  if (
    /\b(?:merge|git|rebase|version control) conflicts?\b|\bconflicts? (?:in git|(?:when|while) (?:merging|rebasing))\b/i.test(
      q,
    )
  ) {
    return 'I’d compare both changes with their common base, check the intended behavior, and reconcile the conflicting lines. Then I’d remove the conflict markers, run the relevant tests, review the diff, and stage the resolved files before completing the merge or rebase.'
  }
  if (
    /\b(?:failures?|faults?|outages?)\b/i.test(q) &&
    /\b(?:systems?|services?|servers?|nodes?|networks?|databases?|requests?|hardware|software|partial|distributed|transient|recovery|retries|resilience|tolerate|deployments?|infrastructure|production|cluster|replicas?|dependencies|circuit breakers?)\b/i.test(
      q,
    ) &&
    !/\b(?:tell me about a time|your biggest|personal|you experienced)\b/i.test(q)
  ) {
    return 'I’d first distinguish a temporary error from a permanent one. Set timeouts, retry safe operations with backoff and a limit, and isolate the failing dependency. Explain what users see during the outage and how you’d test recovery without losing or duplicating work.'
  }
  if (
    /\b(?:conflicts?|disagree|disagreed|disagreements?|difficult (?:person|customer|teammate)|pushback)\b/i.test(
      q,
    )
  ) {
    return 'Describe the shared goal and what each person wanted. Explain how you checked your understanding, which trade-off mattered most, and how you reached a decision. Close with the outcome and what changed in how you work together.'
  }
  if (
    /\b(?:(?:you|time|you['’]ve) (?:\w+ )?failed|failures?|mistakes?|went wrong|regret|differently)\b/i.test(
      q,
    )
  ) {
    return 'Choose a specific setback you can own. Explain the decision you made, its impact, and how you repaired it. Finish with one change you made to prevent a repeat and how you know it helped.'
  }
  if (
    /\b(?:why (?:do you|this|are you|us|should we)|interests? you|interested in|strengths?|good fit|hire you)\b/i.test(
      q,
    )
  ) {
    return (
      'Connect one concrete need in ' +
      target +
      ' to a skill you’ve used.\n' +
      example +
      '\nFinish with the contribution you’d like to make here.'
    )
  }
  if (/\b(?:salary|compensation|pay expectations)\b/i.test(q)) {
    return '“Could you share the budgeted range for this role and how the total package is structured? I’d like to understand the scope and expectations before giving a specific number.”'
  }
  if (
    /\b(?:tell (?:me|us)|time (?:when|you)|example|achievement|experience|project|challenge|proud|leadership)\b/i.test(
      q,
    )
  ) {
    return (
      'Set the scene in one sentence. Explain what you were responsible for, the choice you made and why. End with the result and one lesson.\n' +
      example
    )
  }
  if (
    !personal &&
    /\b(?:(?:design|architect|build) (?:a|an|the)\b(?! (?:process|team|review))|scal(?:e|ing) (?:a|an|the|this|to|up)|system design|architecture|scalable)|^design\b(?! (?:process|team|review))/i.test(
      q,
    )
  ) {
    return 'Clarify the main use case, traffic and acceptable latency first. Sketch the simplest data flow from client to storage. Identify the first likely bottleneck, then explain one way to address it and the cost that introduces. Include how you’d handle failure.'
  }
  if (
    /\b(?:implement|algorithm|array|function|write (?:a|some) code|coding|solve (?:this|the) (?:problem|exercise|puzzle))\b/i.test(
      q,
    )
  ) {
    return 'Restate the expected input and output. Walk through a small example, including an empty input or a duplicate. Explain a straightforward solution and its time and space costs, then identify the repeated work you can remove. Test the improved approach on the same example.'
  }
  if (
    /\b(?:how would|approach|prioriti[sz]e|strategy|(?:would|do|did) you (?:plan|improve)(?! to be))\b/i.test(
      q,
    )
  ) {
    return 'Start by clarifying the goal and the biggest constraint. Compare two options on impact, effort and risk. Recommend one, explain the trade-off, and name the smallest test that would tell you whether to continue.'
  }
  const term = ask.match(/^define (.+)/i)?.[1]
  if (term)
    return (
      'No offline definition for “' +
      excerpt(term.replace(/[.?!]+$/, ''), 60) +
      '”. Choose Regenerate answer when the assistant is connected.'
    )
  if (interview && fact)
    return (
      'Lead with a direct answer to “' +
      excerpt(q, 90) +
      '”\n' +
      example +
      '\nExplain your own contribution and connect the result to ' +
      target +
      '.'
    )
  return (
    'For “' +
    excerpt(q, 110) +
    '” give your main point first. Support it with one concrete example. If a detail is uncertain, say what you’d check and ask which part they’d like you to expand on.'
  )
}
