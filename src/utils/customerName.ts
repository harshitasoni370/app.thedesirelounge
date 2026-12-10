function cleanName(value?: string | null): string {
  return value?.trim().replace(/\s+/g, " ") || "";
}

function endsWithWords(words: string[], suffix: string[]): boolean {
  if (suffix.length > words.length) return false;
  return suffix.every(
    (word, index) =>
      words[words.length - suffix.length + index].toLowerCase() === word.toLowerCase()
  );
}

function removeRepeatedFinalWord(value: string): string {
  const words = value.split(" ");
  while (
    words.length > 1 &&
    words[words.length - 1].toLowerCase() === words[words.length - 2].toLowerCase()
  ) {
    words.pop();
  }
  return words.join(" ");
}

export function normalizeCustomerName(
  firstName?: string | null,
  lastName?: string | null,
  fullName?: string | null,
): string {
  const first = cleanName(firstName);
  const last = cleanName(lastName);
  const full = cleanName(fullName);
  const lastWords = last ? last.split(" ") : [];

  if (full) {
    const fullWords = full.split(" ");
    if (lastWords.length && endsWithWords(fullWords, [...lastWords, ...lastWords])) {
      fullWords.splice(fullWords.length - lastWords.length);
    }
    return removeRepeatedFinalWord(fullWords.join(" "));
  }

  if (!first) return removeRepeatedFinalWord(last);
  if (!last) return removeRepeatedFinalWord(first);

  const firstWords = first.split(" ");
  if (endsWithWords(firstWords, lastWords)) return removeRepeatedFinalWord(first);
  return removeRepeatedFinalWord(`${first} ${last}`);
}
