/** How far below the written A4 the fake microphone sings. */
export const sungCents = -30;

/** Four bars at a brisk tempo. The soprano holds A4 throughout, which is what the fake microphone sings. */
export function musicXml(title: string) {
  const words = ["Vi", "sjung", "er", "nu"];
  const part = (id: string, step: string) =>
    `<part id="${id}">${words
      .map(
        (word, i) => `<measure number="${i + 1}">
          ${i ? "" : '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><sound tempo="160"/>'}
          <note><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type>
            <lyric number="1"><syllabic>single</syllabic><text>${word}</text></lyric></note>
        </measure>`,
      )
      .join("")}</part>`;
  return `<?xml version="1.0"?>
    <score-partwise version="4.0">
      <work><work-title>${title}</work-title></work>
      <part-list>
        <score-part id="P1"><part-name>Soprano</part-name></score-part>
        <score-part id="P2"><part-name>Alto</part-name></score-part>
      </part-list>
      ${part("P1", "A")}${part("P2", "F")}
    </score-partwise>`;
}
