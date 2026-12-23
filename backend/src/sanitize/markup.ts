export type Attribute = { name: string; value: string };

export type MarkupToken =
  | { kind: "text"; value: string }
  | {
      kind: "open";
      name: string;
      attributes: Attribute[];
      selfClosing: boolean;
    }
  | { kind: "close"; name: string };

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

const decodeCodePoint = (code: number): string =>
  Number.isInteger(code) && code > 0 && code <= 0x10ffff
    ? String.fromCodePoint(code)
    : "";

export const decodeEntities = (value: string): string =>
  value.includes("&")
    ? value.replace(
        /&(?:#x([\da-f]{1,8})|#(\d{1,8})|(amp|lt|gt|quot|apos|nbsp));/gi,
        (_match, hex?: string, decimal?: string, name?: string) =>
          hex
            ? decodeCodePoint(Number.parseInt(hex, 16))
            : decimal
              ? decodeCodePoint(Number.parseInt(decimal, 10))
              : NAMED_ENTITIES[name!.toLowerCase()],
      )
    : value;

export const stripInvalidXmlCharacters = (value: string): string =>
  value
    .toWellFormed()
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffe\uffff]/g, "");

export const escapeText = (value: string): string =>
  /[&<>]/.test(value)
    ? value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    : value;

export const escapeAttribute = (value: string): string =>
  /[&<>"]/.test(value) ? escapeText(value).replace(/"/g, "&quot;") : value;

const isLetter = (code: number): boolean =>
  (code >= 65 && code <= 90) || (code >= 97 && code <= 122);

const isSpace = (code: number): boolean =>
  code === 32 || code === 10 || code === 9 || code === 13 || code === 12;

const SLASH = 47;
const EQUALS = 61;
const GREATER = 62;
const DOUBLE_QUOTE = 34;
const SINGLE_QUOTE = 39;

const readAttributes = (
  source: string,
  start: number,
): { attributes: Attribute[]; selfClosing: boolean; end: number } | null => {
  const attributes: Attribute[] = [];
  const length = source.length;
  let position = start;
  for (;;) {
    let slash = false;
    while (position < length) {
      const code = source.charCodeAt(position);
      if (code === SLASH) slash = true;
      else if (isSpace(code)) slash = false;
      else break;
      position++;
    }
    if (position >= length) return null;
    if (source.charCodeAt(position) === GREATER) {
      return { attributes, selfClosing: slash, end: position + 1 };
    }
    const nameStart = position++;
    while (position < length) {
      const code = source.charCodeAt(position);
      if (
        code === EQUALS ||
        code === GREATER ||
        code === SLASH ||
        isSpace(code)
      )
        break;
      position++;
    }
    const name = source.slice(nameStart, position);
    let next = position;
    while (next < length && isSpace(source.charCodeAt(next))) next++;
    if (source.charCodeAt(next) !== EQUALS) {
      attributes.push({ name, value: "" });
      position = next;
      continue;
    }
    next++;
    while (next < length && isSpace(source.charCodeAt(next))) next++;
    const quote = source.charCodeAt(next);
    if (quote === DOUBLE_QUOTE || quote === SINGLE_QUOTE) {
      const close = source.indexOf(
        quote === DOUBLE_QUOTE ? '"' : "'",
        next + 1,
      );
      if (close === -1) return null;
      attributes.push({ name, value: source.slice(next + 1, close) });
      position = close + 1;
      continue;
    }
    const valueStart = next;
    while (next < length) {
      const code = source.charCodeAt(next);
      if (code === GREATER || isSpace(code)) break;
      next++;
    }
    attributes.push({ name, value: source.slice(valueStart, next) });
    position = next;
  }
};

const skipPast = (source: string, marker: string, from: number): number => {
  const found = source.indexOf(marker, from);
  return found === -1 ? source.length : found + marker.length;
};

export function* tokenizeMarkup(
  source: string,
  rawTextElements: ReadonlySet<string>,
): Generator<MarkupToken> {
  const length = source.length;
  let position = 0;
  while (position < length) {
    const open = source.indexOf("<", position);
    if (open === -1) {
      yield { kind: "text", value: source.slice(position) };
      return;
    }
    if (open > position) {
      yield { kind: "text", value: source.slice(position, open) };
    }
    const first = source.charCodeAt(open + 1);
    if (isLetter(first)) {
      let nameEnd = open + 2;
      while (nameEnd < length) {
        const code = source.charCodeAt(nameEnd);
        if (code === SLASH || code === GREATER || isSpace(code)) break;
        nameEnd++;
      }
      const name = source.slice(open + 1, nameEnd).toLowerCase();
      const tag = readAttributes(source, nameEnd);
      if (!tag) return;
      position = tag.end;
      yield {
        kind: "open",
        name,
        attributes: tag.attributes,
        selfClosing: tag.selfClosing,
      };
      if (!tag.selfClosing && rawTextElements.has(name)) {
        const closing = new RegExp(`</${name}(?=[\\s/>])`, "gi");
        closing.lastIndex = position;
        const match = closing.exec(source);
        if (!match) return;
        position = match.index;
      }
      continue;
    }
    if (first === SLASH) {
      if (!isLetter(source.charCodeAt(open + 2))) {
        position = skipPast(source, ">", open + 2);
        continue;
      }
      const end = source.indexOf(">", open + 2);
      if (end === -1) return;
      const name = /^[^\s/>]+/.exec(source.slice(open + 2, end))![0];
      yield { kind: "close", name: name.toLowerCase() };
      position = end + 1;
      continue;
    }
    if (source.startsWith("<!--", open)) {
      position = skipPast(source, "-->", open + 4);
      continue;
    }
    if (source.startsWith("<![CDATA[", open)) {
      const end = source.indexOf("]]>", open + 9);
      yield {
        kind: "text",
        value: escapeText(source.slice(open + 9, end === -1 ? undefined : end)),
      };
      position = end === -1 ? length : end + 3;
      continue;
    }
    if (source[open + 1] === "!" || source[open + 1] === "?") {
      position = skipPast(source, ">", open + 2);
      continue;
    }
    yield { kind: "text", value: "<" };
    position = open + 1;
  }
}
