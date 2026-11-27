// Détection grossière de la langue d'un titre + extrait : suffit à savoir si un
// article est déjà en français (dans ce cas, pas de bascule VO / FR).
const FR = new Set(["le", "la", "les", "des", "du", "une", "un", "et", "est", "pour", "dans", "sur", "avec", "par", "pas", "qui", "que", "au", "aux", "ce", "cette", "ses", "son", "sont", "plus", "mais", "leur", "leurs", "comme", "nous", "vous", "il", "elle", "ils", "en"]);
const EN = new Set(["the", "and", "of", "to", "in", "for", "with", "is", "on", "a", "an", "are", "how", "what", "new", "from", "by", "this", "that", "its", "it", "at", "as", "be", "was", "has", "have", "your", "you", "we", "our", "why", "can", "will"]);

export function isFrench(text: string): boolean {
  const lower = text.toLowerCase();
  const words = lower.replace(/[’']/g, " ").split(/[^a-zà-öø-ÿœæ]+/).filter(Boolean);
  let fr = 0;
  let en = 0;
  for (const w of words) {
    if (FR.has(w)) fr++;
    else if (EN.has(w)) en++;
  }
  fr += (lower.match(/[éèêàùçœ]/g) ?? []).length * 0.5;
  return fr > en;
}
