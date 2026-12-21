export function documentDraft(text: string, kind: 'bank' | 'admission') {
  const field = (pattern: RegExp) => text.match(pattern)?.[1]?.trim() || '';
  if (kind === 'bank') {
    const full = text.match(
      /^\s*(?:amount(?: deposited| paid)?|total deposited|kes|kshs?\.?)\s*[:=-]?\s*(?:kes|kshs?\.?)?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*$/im,
    );
    return {
      amount: full ? full[1].replace(/,/g, '') : '',
      reference: field(
        /^\s*(?:transaction (?:id|code|ref)|ref(?:erence)?(?: no\.?)?|slip no\.?)\s*[:#=-]?\s*([a-z\d/-]{4,36})\s*$/im,
      ).toUpperCase(),
    };
  }
  return {
    fullName: field(
      /^\s*(?:learner(?:'s)? name|student(?:'s)? name|full name|name of (?:learner|pupil|student))\s*[:=-]\s*([a-z][a-z .'-]{2,79})\s*$/im,
    ),
    studentNumber: field(/^\s*(?:admission|adm\.?)\s*(?:number|no\.?)?\s*[:#=-]\s*([a-z\d/-]{1,30})\s*$/im),
  };
}
