/**
 * British spelling for everything shown on screen: Fortis writes all its content in British English, while whisper
 * (and some planning documents) spell the American way ("tumor", "anemia", "pediatric", "hospitalized", "center").
 * Spelling only: words, punctuation, capitals and timing stay as they are. Names are left alone (only common words
 * are listed). See docs/house-style.md, "British English".
 */

/** Whole words (lower case), each with the forms it takes. */
const WORDS: Record<string, string> = {};
const add = (us: string, uk: string, forms: string[] = [""]) => forms.forEach((f) => (WORDS[us + f] = uk + f));

// -or → -our. Only these forms: "colorectal", "laboratory", "honorary" and "vaporise" keep their spelling in British.
for (const [us, uk] of [
  ["color", "colour"], ["behavior", "behaviour"], ["favor", "favour"], ["flavor", "flavour"], ["neighbor", "neighbour"],
  ["harbor", "harbour"], ["humor", "humour"], ["rumor", "rumour"], ["odor", "odour"], ["vapor", "vapour"],
  ["labor", "labour"], ["honor", "honour"], ["tumor", "tumour"], ["armor", "armour"], ["endeavor", "endeavour"],
  ["savior", "saviour"], ["clamor", "clamour"], ["glamor", "glamour"], ["valor", "valour"], ["vigor", "vigour"],
  ["rigor", "rigour"], ["parlor", "parlour"], ["splendor", "splendour"],
]) add(us, uk, ["", "s", "ed", "ing", "ful", "fully", "less", "al", "ally", "ite", "ites", "able", "ably", "hood", "hoods", "ly", "ism"]);

// -er → -re.
for (const [us, uk] of [
  ["center", "centre"], ["fiber", "fibre"], ["liter", "litre"], ["theater", "theatre"], ["millimeter", "millimetre"],
  ["centimeter", "centimetre"], ["kilometer", "kilometre"], ["milliliter", "millilitre"], ["caliber", "calibre"],
  ["somber", "sombre"], ["meager", "meagre"], ["luster", "lustre"], ["specter", "spectre"],
]) add(us, uk, ["", "s"]);
add("center", "centr", ["ed", "ing"]);
add("epicenter", "epicentre", ["", "s"]);

// Doubled l, single l, and the rest.
for (const [us, uk] of [
  ["counseling", "counselling"], ["counselor", "counsellor"], ["counselors", "counsellors"], ["counseled", "counselled"],
  ["traveled", "travelled"], ["traveling", "travelling"], ["traveler", "traveller"], ["travelers", "travellers"],
  ["canceled", "cancelled"], ["canceling", "cancelling"], ["labeled", "labelled"], ["labeling", "labelling"],
  ["modeled", "modelled"], ["modeling", "modelling"], ["fueled", "fuelled"], ["fueling", "fuelling"],
  ["signaled", "signalled"], ["signaling", "signalling"], ["totaled", "totalled"], ["leveled", "levelled"],
  ["channeled", "channelled"], ["marvelous", "marvellous"], ["jewelry", "jewellery"], ["woolen", "woollen"],
  ["fulfill", "fulfil"], ["fulfills", "fulfils"], ["fulfillment", "fulfilment"], ["enrollment", "enrolment"],
  ["enrollments", "enrolments"], ["installment", "instalment"], ["skillful", "skilful"], ["skillfully", "skilfully"],
  ["willful", "wilful"], ["gray", "grey"], ["grays", "greys"], ["grayish", "greyish"],
  ["program", "programme"], ["programs", "programmes"], ["aging", "ageing"], ["catalog", "catalogue"],
  ["catalogs", "catalogues"], ["dialog", "dialogue"], ["analog", "analogue"], ["mold", "mould"], ["molds", "moulds"],
  ["moldy", "mouldy"], ["defense", "defence"], ["defenses", "defences"], ["offense", "offence"], ["offenses", "offences"],
  ["pretense", "pretence"], ["aluminum", "aluminium"], ["maneuver", "manoeuvre"], ["maneuvers", "manoeuvres"],
  ["judgment", "judgement"], ["judgments", "judgements"], ["acknowledgment", "acknowledgement"],
  ["artifact", "artefact"], ["artifacts", "artefacts"], ["pajamas", "pyjamas"], ["cozy", "cosy"], ["plow", "plough"],
  ["mustache", "moustache"], ["sulfate", "sulphate"], ["esthetic", "aesthetic"], ["esthetics", "aesthetics"],
]) WORDS[us] = uk;

/**
 * Medical words with ae / oe ("anaemia", "paediatric", "oesophagus", "haemoglobin"), matched at the start of a word
 * so every form follows ("paediatrician", "anaesthetist", "haemorrhoids"). Each stem is specific enough not to catch
 * another word ("hemo" but not "hem": "hemisphere" stays).
 */
const STEMS: [string, string][] = [
  ["anemi", "anaemi"], ["anesth", "anaesth"], ["pediatr", "paediatr"], ["orthoped", "orthopaed"], ["gynec", "gynaec"],
  ["esophag", "oesophag"], ["estrogen", "oestrogen"], ["edema", "oedema"], ["diarrhea", "diarrhoea"],
  ["fetus", "foetus"], ["fetal", "foetal"], ["cesarean", "caesarean"], ["celiac", "coeliac"], ["hemo", "haemo"],
  ["hematol", "haematol"], ["hematom", "haematom"], ["hematur", "haematur"], ["hematopoie", "haematopoie"],
  ["hemorrh", "haemorrh"], ["hemangi", "haemangi"], ["hemato", "haemato"], ["leukemi", "leukaemi"],
  ["ischemi", "ischaemi"], ["septicemi", "septicaemi"], ["toxemi", "toxaemi"], ["hypoglycemi", "hypoglycaemi"],
  ["hyperglycemi", "hyperglycaemi"], ["glycemi", "glycaemi"], ["normoglycemi", "normoglycaemi"],
  ["hypoxemi", "hypoxaemi"], ["uremi", "uraemi"], ["hyperlipidemi", "hyperlipidaemi"], ["dyslipidemi", "dyslipidaemi"],
  ["hypercalcemi", "hypercalcaemi"], ["hypocalcemi", "hypocalcaemi"], ["hyperkalemi", "hyperkalaemi"],
  ["hypokalemi", "hypokalaemi"], ["hyponatremi", "hyponatraemi"], ["hypernatremi", "hypernatraemi"],
  ["bacteremi", "bacteraemi"], ["viremi", "viraemi"], ["apnea", "apnoea"], ["dyspnea", "dyspnoea"],
  ["orthopnea", "orthopnoea"], ["tachypnea", "tachypnoea"], ["ameb", "amoeb"], ["pedodont", "paedodont"],
  ["etiolog", "aetiolog"],
];

/** -ize words that are not -ise in British ("size", "seize", "prize", "capsize" …). */
const KEEP_IZE = /size|^seiz|^priz|^maize|^baize|^assiz|^citiz|^denizen|^beliz/;

/** One word (letters only) in British spelling, its capitals kept. */
function word(w: string): string {
  const lower = w.toLowerCase();
  let uk = WORDS[lower];
  if (!uk) {
    const stem = STEMS.find(([us]) => lower.startsWith(us));
    if (stem) uk = stem[1] + lower.slice(stem[0].length);
  }
  if (!uk && /^[a-z]{3,}iz(e|es|ed|ing|er|ers|ation|ations|ational)$/.test(lower) && !KEEP_IZE.test(lower)) {
    uk = lower.replace(/iz(e|es|ed|ing|er|ers|ation|ations|ational)$/, "is$1");
  }
  if (!uk && /yz(e|es|ed|ing|er|ers)$/.test(lower)) uk = lower.replace(/yz(e|es|ed|ing|er|ers)$/, "ys$1");
  if (!uk || uk === lower) return w;
  if (w === w.toUpperCase() && w.length > 1) return uk.toUpperCase();
  if (w[0] === w[0].toUpperCase()) return uk[0].toUpperCase() + uk.slice(1);
  return uk;
}

/** Text in British spelling ("The tumor center" → "The tumour centre"); punctuation and spacing untouched. */
export function british(text: string): string {
  return text.replace(/[A-Za-z]+/g, word);
}

/** Transcript words with their text in British spelling (times and everything else unchanged). */
export function britishWords<T extends { text: string }>(words: T[]): T[] {
  return words.map((w) => {
    const text = british(w.text);
    return text === w.text ? w : { ...w, text };
  });
}

/** A planning document's on-screen text (panels, keywords, bullets, title cards, the speaker's designation) in
 * British spelling. Slide labels stay as written: they are matched against the b-roll file names. */
export function britishPlan<T extends { blocks: { text: string; keywords: string[]; bullets: string[]; titleCard: string | null }[]; speaker: { designation: string | null } }>(plan: T): T {
  return {
    ...plan,
    speaker: britishSpeaker(plan.speaker),
    blocks: plan.blocks.map((b) => ({ ...b, text: british(b.text), keywords: b.keywords.map(british), bullets: b.bullets.map(british), titleCard: b.titleCard && british(b.titleCard) })),
  };
}

/** The speaker's designation in British spelling ("Pediatrician" → "Paediatrician"); the name as written. */
export const britishSpeaker = <T extends { designation: string | null }>(s: T): T => (s.designation ? { ...s, designation: british(s.designation) } : s);
