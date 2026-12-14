// Names show to other players (some of them children), so rude ones are refused and the default name is used.
// No word list covers every language or every spelling: add to the lists here when one gets through.

// English roots matched anywhere, even spaced out or stretched ("f u u c k")
const STRONG = /f+u+c+k+|n+i+g{2,}(e+r|a)|f+a+g{2,}o+t|c+u+n+t+|b+i+t+c+h+|a+s{2,}h+o+l+e|m+o+t+h+e+r+f|p+e+n+i+s|v+a+g+i+n+a|w+h+o+r+e/;

// Latin-script words: matched only as a whole word (or the whole name), so Dickens, Cassie and Yoshitaka pass
const WORDS = [
  'ass arse cock cum dick fag kkk nazi piss porn rape sex shit slut tit asses cocks dicks sluts tits shitty shithead', // English
  'mierda puta puto pendejo cabron coño joder verga chinga chingada culero maricon zorra gilipollas polla follar mamon', // Spanish
  'merde putain salope connard connasse encule bite couille nique pute bordel', // French
  'caralho porra buceta foda fodase viado cuzao puta merda arrombado punheta', // Portuguese
  'scheisse scheiße fotze hurensohn wichser arschloch schlampe schwuchtel ficken', // German
  'cazzo stronzo puttana troia vaffanculo minchia coglione figa porco', // Italian
  'kut klootzak hoer lul kanker godverdomme neuken eikel', // Dutch
  'kurwa chuj pizda jebac jebany skurwysyn pierdol pierdole cipa dziwka', // Polish
  'amk orospu sikeyim sikerim yarrak amcik ibne pezevenk gotveren', // Turkish
  'anjing bangsat kontol memek ngentot bajingan jancok pukimak puki lancau', // Indonesian / Malay
  'putangina tangina gago tarantado kantot burat puke', // Filipino
  'fitta kuk hora javla faen pikk fisse', // Swedish / Norwegian / Danish
  'vittu perkele kyrpa paska huora', // Finnish
  'pica kokot kurva piča pizdec curva fasz geci faszom basszus muie pula pizdă', // Czech / Slovak / Hungarian / Romanian
  'madarchod behenchod bhosdike chutiya gandu randi lund', // Hindi in Latin letters
  'kuma msenge mkundu malaya', // Swahili
  'dit djit cac lon buoi', // Vietnamese
  'sharmuta kuss zebi', // Arabic in Latin letters
];
// other scripts (mostly written without spaces): matched anywhere in the name
const SCRIPTS = [
  'хуй хуе пизд бляд блят ебат ебан сука мудак пидор гандон залупа шлюха', // Russian / Ukrainian / Bulgarian
  'πουτσα μουνι μαλακα γαμω πουστη', // Greek
  'كس امك شرموط زبي متناك عرص كير کیر کص جنده', // Arabic / Persian
  'בן זונה שרמוטה כוס אמק זין', // Hebrew
  'चूत चुत मादरचोद बहनचोद भोसड़ी गांडू रंडी लौड़ा', // Hindi
  'চোদ মাগী বাল গুদ', // Bengali
  'புண்டை தேவடியா சுன்னி', // Tamil
  'ควย เหี้ย เย็ด หี สัส', // Thai
  '操你 草泥马 傻逼 傻屄 他妈的 鸡巴 妓女 婊子 肏', // Chinese
  'くそ ちんこ ちんぽ まんこ 死ね クソ チンコ チンポ マンコ セックス', // Japanese
  '씨발 시발 개새끼 병신 좆 보지 자지 창녀 니미', // Korean
];

// accents and Arabic vowel marks are ignored; vowel signs that change a word (Hindi, Japanese, Thai) are kept
const norm = (s) => String(s).normalize('NFKD').replace(/[̀-ًͯ-ْ]/g, '').toLowerCase();
const list = (rows) => rows.flatMap(r => norm(r).split(' ')).filter(Boolean);
const words = new Set(list(WORDS)), anywhere = list(SCRIPTS);
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };

export function rudeName(name) {
  const plain = norm(name);
  return [plain, plain.replace(/[013457@$!]/g, c => LEET[c])].some(s => {
    const parts = s.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean), squashed = parts.join('');
    return STRONG.test(squashed) || words.has(squashed) || parts.some(w => words.has(w)) || anywhere.some(w => squashed.includes(w));
  });
}
