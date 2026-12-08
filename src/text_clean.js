/**
 * Heal PDF text-extraction kerning artifacts where spaces appear inside words
 * (e.g. "P ost-game" -> "Post-game", "P ELTING" -> "PELTING", "W erth-es q ue" -> "Werth-esque",
 * "collector ’ s" -> "collector's") while preserving valid single-letter words ("A", "I", "a").
 */
function cleanPdfSpacing(input) {
  if (input == null) return '';
  let s = String(input);
  // Fix apostrophes split by spaces: "collector ’ s" -> "collector’s"
  s = s.replace(/([A-Za-z])\s+([’'])\s+([A-Za-z])/g, '$1$2$3');
  // Fix capital letter split from lowercase word (excluding "A" and "I"): "P ost-game" -> "Post-game"
  s = s.replace(/\b([B-HJ-Z])\s+([a-z]{2,})/g, '$1$2');
  // Fix capital letter split from ALL-CAPS word (excluding "A" and "I"): "P ELTING" -> "PELTING"
  s = s.replace(/\b([B-HJ-Z])\s+([A-Z]{2,})/g, '$1$2');
  // Fix single lowercase letter split inside a word (excluding "a"): "erth-es q ue" -> "erth-esque"
  s = s.replace(/([a-z]{2,})\s+([b-z])\s+([a-z]{2,})/g, '$1$2$3');
  // Collapse stray runs of spaces without touching newlines
  s = s.replace(/[ \t]{2,}/g, ' ');
  return s;
}

module.exports = { cleanPdfSpacing };
