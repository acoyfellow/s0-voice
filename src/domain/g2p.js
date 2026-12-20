// Pure domain: heuristic English -> IPA for the 53 KB cartridge when no espeak/WASM G2P is loaded.
// This is a small lexicon plus spelling heuristics, NOT espeak. It covers common words and falls back
// to letter rules for anything else; unknown symbols are skipped by idsFromIpa (never mapped to PAD).

export const LEX = {
  "hello":"həlˈoʊ","world":"wˈɜːld","from":"fɹˈʌm","system":"sˈɪstəm","zero":"zˈɪɹoʊ","one":"wˈʌn","two":"tˈuː","three":"θɹˈiː",
  "four":"fˈɔːɹ","five":"fˈaɪv","six":"sˈɪks","seven":"sˈɛvən","eight":"ˈeɪt","nine":"nˈaɪn","ten":"tˈɛn","thirty":"θˈɜːɾi",
  "on":"ˈɑːn","the":"ðə","a":"ə","an":"æn","in":"ɪn","to":"tə","of":"ʌv","and":"ænd","or":"ɔːɹ","for":"fɔːɹ","with":"wɪð",
  "is":"ɪz","are":"ɑːɹ","was":"wʌz","be":"biː","it":"ɪt","this":"ðˈɪs","that":"ðˈæt","here":"hˈɪɹ","now":"nˈaʊ","live":"lˈaɪv",
  "dollar":"dˈɑːlɚ","handheld":"hˈændhɛld","thermal":"θˈɜːməl","safe":"sˈeɪf","allow":"əlˈaʊ","limit":"lˈɪmɪt","reached":"ɹˈiːtʃt",
  "abort":"əbˈɔːɹt","voice":"vˈɔɪs","offline":"ˈɔːflaɪn","tiny":"tˈaɪni","fast":"fˈæst","cool":"kˈuːl","ready":"ɹˈɛdi",
  "battery":"bˈæɾɚi","screen":"skɹˈiːn","spore":"spˈɔːɹ","maxwell":"mˈækswɛl","demon":"dˈiːmən","tokens":"tˈoʊkənz","test":"tˈɛst",
  "good":"ɡˈʊd","morning":"mˈɔːɹnɪŋ","night":"nˈaɪt","sleep":"slˈiːp","silent":"sˈaɪlənt","mode":"mˈoʊd","check":"tʃˈɛk",
  "all":"ˈɔːl","systems":"sˈɪstəmz","nominal":"nˈɑːmɪnəl","warning":"wˈɔːɹnɪŋ","critical":"kɹˈɪɾɪkəl","stop":"stˈɑːp","start":"stˈɑːɹt",
  "computer":"kəmpjˈuːɾɚ","device":"dɪvˈaɪs","running":"ɹˈʌnɪŋ","local":"lˈoʊkəl","edge":"ˈɛdʒ","cloud":"klˈaʊd","speak":"spˈiːk",
  "sentence":"sˈɛntəns","sound":"sˈaʊnd","free":"fɹˈiː","cost":"kˈɔːst","nothing":"nˈʌθɪŋ","browser":"bɹˈaʊzɚ","worker":"wˈɜːɹkɚ"
};
export function wordToIpa(w) {
  const clean = w.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!clean) return "";
  if (LEX[clean]) return LEX[clean];
  return clean
    .replace(/tion$/g, "ʃən").replace(/ing$/g, "ɪŋ").replace(/ight/g, "aɪt")
    .replace(/ee|ea/g, "iː").replace(/oo/g, "uː").replace(/ou|ow/g, "aʊ")
    .replace(/ai|ay/g, "eɪ").replace(/sh/g, "ʃ").replace(/ch/g, "tʃ")
    .replace(/th/g, "θ").replace(/ph/g, "f").replace(/ck/g, "k")
    .replace(/qu/g, "kw").replace(/c(?=[eiy])/g, "s").replace(/c/g, "k")
    .replace(/x/g, "ks").replace(/y$/g, "i").replace(/j/g, "dʒ")
    .replace(/r/g, "ɹ").replace(/a/g, "æ").replace(/e/g, "ɛ").replace(/i/g, "ɪ").replace(/o/g, "ɒ").replace(/u/g, "ʌ");
}
export function englishToIpa(text) {
  return text.trim().split(/\s+/).map(wordToIpa).filter(Boolean).join(" ");
}

/** Heuristic IPA for every word in a line of English text. */
export function ipaForText(text) {
  return englishToIpa(text);
}
