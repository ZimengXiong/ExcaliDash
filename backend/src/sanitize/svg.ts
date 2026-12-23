import { CLOBBERING_IDS } from "./clobberingIds";
import {
  decodeEntities,
  escapeAttribute,
  escapeText,
  stripInvalidXmlCharacters,
  tokenizeMarkup,
  type Attribute,
} from "./markup";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";
const MAX_DEPTH = 256;

const byLowerCase = (names: string): Map<string, string> =>
  new Map(names.split(" ").map((name) => [name.toLowerCase(), name]));

const ELEMENTS = byLowerCase(
  "svg defs pattern g image symbol use clipPath mask rect circle ellipse line polyline polygon path text tspan",
);
const TEXT_ELEMENTS = new Set(["text", "tspan"]);
const TRANSPARENT_ELEMENTS = new Set(["a", "switch"]);
const RAW_TEXT_ELEMENTS: ReadonlySet<string> = new Set(["script", "style"]);

const ATTRIBUTES = byLowerCase(
  "xmlns xmlns:xlink version id viewBox preserveAspectRatio x y width height cx cy r rx ry x1 y1 x2 y2 points d fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset opacity transform clip-path mask clipPathUnits maskUnits maskContentUnits vector-effect patternUnits patternContentUnits font-size font-family font-weight letter-spacing text-anchor dominant-baseline",
);

const LOCAL_REFERENCE = /^#[\w-]+$/;
const LOCAL_URL = /^url\(#[\w-]+\)$/;
const SAFE_ID = /^[\w:.-]{1,256}$/;
const EVENT_HANDLER_ID = /^on[a-z]+$/;
const UNSAFE_VALUE =
  /\\|\/\*|url\s*\(|image(?:-set)?\s*\(|expression\s*\(|(?:javascript|vbscript|data)\s*:/i;
const SAFE_IMAGE_DATA_URL =
  /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|svg\+xml);base64,[a-z0-9+/=\s]+$/i;

const isSafeAttribute = (name: string, value: string): boolean => {
  switch (name) {
    case "xmlns":
      return value === SVG_NAMESPACE;
    case "xmlns:xlink":
      return value === XLINK_NAMESPACE;
    case "id":
      return (
        SAFE_ID.test(value) &&
        !CLOBBERING_IDS.has(value) &&
        !EVENT_HANDLER_ID.test(value)
      );
    case "clip-path":
    case "mask":
      return LOCAL_URL.test(value);
    case "fill":
    case "stroke":
      return LOCAL_URL.test(value) || !UNSAFE_VALUE.test(value);
    default:
      return !UNSAFE_VALUE.test(value);
  }
};

const readHref = (attributes: Attribute[]): string | undefined => {
  const href =
    attributes.find(({ name }) => name.toLowerCase() === "href") ??
    attributes.find(({ name }) => name.toLowerCase() === "xlink:href");
  return href && decodeEntities(href.value).trim();
};

const renderAttributes = (attributes: Attribute[], href?: string): string => {
  const seen = new Set<string>();
  let rendered = href === undefined ? "" : ` href="${escapeAttribute(href)}"`;
  for (const attribute of attributes) {
    const name = ATTRIBUTES.get(attribute.name.toLowerCase());
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const value = stripInvalidXmlCharacters(decodeEntities(attribute.value));
    if (!isSafeAttribute(name, value)) continue;
    rendered += ` ${name}="${escapeAttribute(value)}"`;
  }
  return rendered;
};

type Frame = { name: string; output: string | null; dropped: boolean };

export const sanitizeSvgMarkup = (
  source: string,
  isSafeImageReference: (href: string) => boolean,
): string => {
  const output: string[] = [];
  const stack: Frame[] = [];

  const close = () => {
    const frame = stack.pop()!;
    if (frame.output && !frame.dropped) output.push(`</${frame.output}>`);
  };

  for (const token of tokenizeMarkup(source, RAW_TEXT_ELEMENTS)) {
    const parent = stack[stack.length - 1];

    if (token.kind === "text") {
      if (!parent || parent.dropped) continue;
      let container = stack.length - 1;
      while (container > 0 && !stack[container].output) container--;
      if (!TEXT_ELEMENTS.has(stack[container].output ?? "")) continue;
      output.push(
        escapeText(stripInvalidXmlCharacters(decodeEntities(token.value))),
      );
      continue;
    }

    if (token.kind === "close") {
      let index = stack.length - 1;
      while (index >= 0 && stack[index].name !== token.name) index--;
      if (index < 0) continue;
      while (stack.length > index) close();
      if (stack.length === 0) break;
      continue;
    }

    const element = ELEMENTS.get(token.name);
    if (!parent && element !== "svg") continue;
    if (stack.length >= MAX_DEPTH) break;

    let dropped = parent?.dropped ?? false;
    let href: string | undefined;
    if (!dropped) {
      if (!element) {
        dropped = !TRANSPARENT_ELEMENTS.has(token.name);
      } else if (element === "image" || element === "use") {
        href = readHref(token.attributes);
        dropped =
          !href ||
          (element === "use"
            ? !LOCAL_REFERENCE.test(href)
            : !SAFE_IMAGE_DATA_URL.test(href) && !isSafeImageReference(href));
      }
    }
    if (element && !dropped) {
      output.push(`<${element}${renderAttributes(token.attributes, href)}>`);
    }
    stack.push({ name: token.name, output: element ?? null, dropped });
    if (token.selfClosing) {
      close();
      if (stack.length === 0) break;
    }
  }

  while (stack.length > 0) close();
  return output.join("");
};
