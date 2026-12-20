/**
 * Display-only: hides the demo-record tag line ("FICTIONAL RECORD - ...") when a record is shown.
 * The stored text keeps it, so citation offsets and saved AI answers still line up.
 */
const HEADER = /^FICTIONAL (?:RECORD|MESSAGE)\b[^\n]*\n*/gm;
const INLINE = / FICTIONAL (?:RECORD|MESSAGE)\./g;

/** Character ranges [start, end) to hide when rendering this text. */
export function hiddenRanges(text: string): [number, number][] {
  const out: [number, number][] = [];
  for (const re of [HEADER, INLINE]) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      if (!m[0].length) {
        re.lastIndex++;
        continue;
      }
      out.push([m.index, m.index + m[0].length]);
    }
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** Per-character mask: true where the character is hidden. */
export function hiddenMask(text: string): boolean[] {
  const mask = new Array<boolean>(text.length).fill(false);
  for (const [a, b] of hiddenRanges(text)) for (let i = a; i < b; i++) mask[i] = true;
  return mask;
}

/** The text with the tag line removed (for previews that do not need offsets). */
export function displayText(text: string): string {
  const mask = hiddenMask(text);
  let s = "";
  for (let i = 0; i < text.length; i++) if (!mask[i]) s += text[i];
  return s;
}
