/**
 * The landing demo in Italian: each question's help line and, for meaning
 * questions, its options (keyed by question id; lib/landing-demo-questions.ts).
 * Server only, like the pool. Same shape as landing-demo-questions-tr.ts.
 * Italian questions have no entry: a missing entry stays English.
 */

type DemoItalian = { hint: string; answer?: string; trap?: string; distractors?: [string, string] };

const MEANING = "Che cosa significa?";

export const DEMO_IT: Readonly<Record<string, DemoItalian>> = {
  "de-g01": { hint: "Ieri siamo andati al cinema." },
  "de-g02": { hint: "Aspetto l'autobus." },
  "de-g03": { hint: "Questa è la macchina di mio fratello." },
  "de-f01": { hint: "Oggi non ho voglia di cucinare." },
  "de-f02": { hint: "Se ho tempo, vengo anch'io." },
  "de-f03": { hint: "Ci vediamo davanti alla stazione." },
  "de-v01": { hint: MEANING, answer: "la fermata", trap: "l'atrio della stazione", distractors: ["il parcheggio", "l'incrocio"] },
  "de-v02": { hint: MEANING, answer: "ricevere, ottenere", trap: "diventare", distractors: ["tornare", "accogliere"] },
  "de-v03": { hint: MEANING, answer: "la chiave", trap: "la serratura", distractors: ["la porta", "la finestra"] },
  "de-i01": { hint: "Alla lettera: “Ti premo i pollici.” Che cosa significa?", answer: "Incrocio le dita per te!", trap: "Pollice in su, bravo!", distractors: ["Ti chiamo dopo!", "Tieniti forte!"] },
  "de-i02": { hint: "Alla lettera: “Per me è salsiccia.” Che cosa significa?", answer: "Non m'importa.", trap: "Ha un sapore ottimo.", distractors: ["È la cosa peggiore.", "Ho fame."] },
  "de-i03": { hint: "Alla lettera: “Capisco solo stazione.” Che cosa significa?", answer: "Non capisco niente.", trap: "Sono alla stazione.", distractors: ["Mi serve un treno.", "Parlo solo un po'."] },
  "en-g01": { hint: "Ieri siamo andati al cinema." },
  "en-g02": { hint: "Vive a Londra dal 2019." },
  "en-g03": { hint: "Non c'è latte in frigo." },
  "en-f01": { hint: "Non vedo l'ora di vederti." },
  "en-f02": { hint: "Studio inglese da sei mesi." },
  "en-f03": { hint: "Non sono molto bravo in matematica." },
  "en-v01": { hint: MEANING, answer: "la biblioteca", trap: "la libreria", distractors: ["l'elenco dei libri", "la copertina"] },
  "en-v02": { hint: MEANING, answer: "in realtà", trap: "attualmente", distractors: ["velocemente", "per caso"] },
  "en-v03": { hint: MEANING, answer: "assennato, ragionevole", trap: "sensibile", distractors: ["capace di provare dolore", "pieno di significato"] },
  "en-i01": { hint: "Si dice a un attore prima dello spettacolo. Che cosa significa?", answer: "In bocca al lupo!", trap: "Stai attento!", distractors: ["Sbrigati!", "Siediti!"] },
  "en-i02": { hint: "Alla lettera: “È un pezzo di torta.” Che cosa significa?", answer: "È facilissimo.", trap: "Ha un sapore ottimo.", distractors: ["È troppo piccolo.", "È il mio compleanno."] },
  "en-i03": { hint: "Alla lettera: “Sono sotto il tempo.” Che cosa significa?", answer: "Non sto molto bene.", trap: "Sono sotto la pioggia.", distractors: ["Sono molto occupato.", "Amo l'inverno."] },
  // Spanish
  "es-g01": { hint: "Ieri sono andato al cinema con i miei amici." },
  "es-g02": { hint: "La zuppa è fredda: scaldala, per favore." },
  "es-g03": { hint: "Mi piacciono molto i cani." },
  "es-f01": { hint: "Ho sete: voglio bere acqua." },
  "es-f02": { hint: "Questo regalo è per te." },
  "es-f03": { hint: "Vivo a Madrid da due anni." },
  "es-v01": { hint: MEANING, answer: "il successo", trap: "l'uscita", distractors: ["lo sforzo", "il fallimento"] },
  "es-v02": { hint: MEANING, answer: "incinta", trap: "imbarazzata", distractors: ["fidanzata", "sfinita"] },
  "es-v03": { hint: MEANING, answer: "la cartellina", trap: "il tappeto", distractors: ["la scatola", "lo scaffale"] },
  "es-i01": { hint: "Alla lettera: “È pane mangiato.” Che cosa significa?", answer: "È un gioco da ragazzi.", trap: "Non c'è più cibo.", distractors: ["È ora di pranzo.", "Ormai è troppo tardi."] },
  "es-i02": { hint: "Alla lettera: “Mi stai prendendo i capelli.” Che cosa significa?", answer: "Mi stai prendendo in giro.", trap: "Mi stai tagliando i capelli.", distractors: ["Mi stai facendo arrabbiare.", "Mi stai guardando."] },
  "es-i03": { hint: "Alla lettera: “Sono fatto polvere.” Che cosa significa?", answer: "Sono distrutto.", trap: "Sono sporchissimo.", distractors: ["Sto invecchiando.", "Sono arrabbiatissimo."] },
  // Danish
  "da-g01": { hint: "Ieri sono andato ad Aarhus in treno." },
  "da-g02": { hint: "È una casa grande." },
  "da-g03": { hint: "Peter lava la sua macchina." },
  "da-f01": { hint: "Ho sete. Vorrei qualcosa da bere." },
  "da-f02": { hint: "Abitiamo sull'isola di Fionia." },
  "da-f03": { hint: "Abito in Danimarca da due anni." },
  "da-v01": { hint: MEANING, answer: "promettere", trap: "amare", distractors: ["lodare", "permettere"] },
  "da-v02": { hint: MEANING, answer: "lo stipendio", trap: "il prestito", distractors: ["la tassa", "l'affitto"] },
  "da-v03": { hint: MEANING, answer: "un'ora", trap: "un tempo", distractors: ["un minuto", "una settimana"] },
  "da-i01": { hint: "Alla lettera: “Piovono ragazzi del calzolaio.” Che cosa significa?", answer: "Piove a catinelle.", trap: "I calzolai sono in sciopero.", distractors: ["C'è un po' di vento.", "Splende il sole."] },
  "da-i02": { hint: "Alla lettera: “Ha una volpe dietro l'orecchio.” Che cosa significa?", answer: "È furbo.", trap: "Ha una volpe come animale.", distractors: ["È sordo.", "Porta un cappello."] },
  "da-i03": { hint: "Non è “hold on”. Che cosa significa?", answer: "Smettila!", trap: "Aspetta!", distractors: ["Sbrigati!", "Vieni qui!"] },
  // French
  "fr-g01": { hint: "Ieri siamo andati al cinema." },
  "fr-g02": { hint: "È una bella casa." },
  "fr-g03": { hint: "Devi avere pazienza." },
  "fr-f01": { hint: "Ho sete: vorrei un bicchiere d'acqua." },
  "fr-f02": { hint: "Abito in Canada." },
  "fr-f03": { hint: "Studio il francese da due anni." },
  "fr-v01": { hint: MEANING, answer: "la libreria", trap: "la biblioteca", distractors: ["la panetteria", "la banca"] },
  "fr-v02": { hint: MEANING, answer: "rimanere", trap: "riposare", distractors: ["fermarsi", "tornare"] },
  "fr-v03": { hint: MEANING, answer: "attualmente", trap: "in realtà", distractors: ["finalmente", "di solito"] },
  "fr-i01": { hint: "Alla lettera: “Piovono corde.” Che cosa significa?", answer: "Piove a catinelle.", trap: "Piove un po'.", distractors: ["C'è molto vento.", "C'è il sole."] },
  "fr-i02": { hint: "Alla lettera: “Ha un pelo nella mano.” Che cosa significa?", answer: "È molto pigro.", trap: "Ha la mano pelosa.", distractors: ["È molto forte.", "È molto intelligente."] },
  "fr-i03": { hint: "Alla lettera: “Non è il mare da bere.” Che cosa significa?", answer: "Non è poi così difficile.", trap: "Non bere l'acqua del mare.", distractors: ["È troppo lontano.", "È molto salato."] },
};
