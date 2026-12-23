import { tokenizeMarkup } from "./markup";

const INLINE_ELEMENTS = new Set(["b", "i", "u", "em", "strong", "br", "span"]);
const DISCARDED_CONTENT = new Set(
  "annotation-xml audio colgroup desc foreignobject head iframe math mi mn mo ms mtext noembed noframes noscript plaintext script style svg template thead title video xmp".split(
    " ",
  ),
);
const RAW_TEXT_ELEMENTS: ReadonlySet<string> = new Set([
  "iframe",
  "noembed",
  "noframes",
  "script",
  "style",
  "title",
  "xmp",
]);
const MAX_DEPTH = 256;

const escapeInlineText = (value: string): string =>
  value
    .replace(/&(?!(?:#\d{1,8}|#x[\da-f]{1,8}|[a-z][\da-z]{0,31});)/gi, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\u00a0/g, "&nbsp;");

export const sanitizeInlineText = (source: string): string => {
  if (!source.includes("<")) return source;
  const output: string[] = [];
  const stack: { name: string; discarded: boolean }[] = [];

  const close = () => {
    const { name, discarded } = stack.pop()!;
    if (!discarded && INLINE_ELEMENTS.has(name)) output.push(`</${name}>`);
  };

  for (const token of tokenizeMarkup(source, RAW_TEXT_ELEMENTS)) {
    const discarded = stack[stack.length - 1]?.discarded ?? false;
    if (token.kind === "text") {
      if (!discarded) output.push(escapeInlineText(token.value));
      continue;
    }
    if (token.kind === "close") {
      let index = stack.length - 1;
      while (index >= 0 && stack[index].name !== token.name) index--;
      if (index < 0) continue;
      while (stack.length > index) close();
      continue;
    }
    if (token.name === "br") {
      if (!discarded) output.push("<br>");
      continue;
    }
    const discardsContent = DISCARDED_CONTENT.has(token.name);
    if (!discardsContent && !INLINE_ELEMENTS.has(token.name)) continue;
    if (stack.length >= MAX_DEPTH) break;
    if (!discarded && !discardsContent) output.push(`<${token.name}>`);
    stack.push({ name: token.name, discarded: discarded || discardsContent });
  }

  while (stack.length > 0) close();
  return output.join("");
};
