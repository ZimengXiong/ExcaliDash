import { describe, expect, it } from "vitest";
import DOMPurify from "dompurify";
import { JSDOM } from "jsdom";
import { sanitizeSvg, sanitizeMarkupText } from "../security";

const { window } = new JSDOM("", { url: "http://localhost/" });
const purify = DOMPurify(window);

const SVG = "http://www.w3.org/2000/svg";
const XLINK = "http://www.w3.org/1999/xlink";
const PNG = `data:image/png;base64,${Buffer.alloc(24, 7).toString("base64")}`;
const TAGS =
  "svg defs pattern g image symbol use clipPath mask rect circle ellipse line polyline polygon path text tspan".split(
    " ",
  );
const ATTRIBUTES =
  "xmlns xmlns:xlink version id viewBox preserveAspectRatio x y width height cx cy r rx ry x1 y1 x2 y2 points d fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset opacity transform clip-path mask clipPathUnits maskUnits maskContentUnits vector-effect patternUnits patternContentUnits font-size font-family font-weight letter-spacing text-anchor dominant-baseline href".split(
    " ",
  );
const ORACLE = {
  ALLOWED_TAGS: Object.freeze([...TAGS]) as string[],
  ALLOWED_ATTR: Object.freeze([...ATTRIBUTES]) as string[],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  KEEP_CONTENT: true,
};
const SAFE_IMAGE =
  /^(?:data:image\/(?:png|jpe?g|gif|webp|avif|bmp|svg\+xml);base64,[a-z0-9+/=\s]+|\/api\/files\/[\w-]{1,200}\/[\w-]{1,200})$/i;

const wrap = (body: string, attributes = "") =>
  `<svg xmlns="${SVG}" xmlns:xlink="${XLINK}" ${attributes}>${body}</svg>`;

const parseHtml = (markup: string): Element => {
  const container = window.document.createElement("div");
  container.innerHTML = markup;
  return container;
};

const assertSafeTree = (root: Element, source: string) => {
  for (const node of root.querySelectorAll("*")) {
    expect(TAGS, source).toContain(node.localName);
    for (const { name, value } of [...node.attributes]) {
      expect(ATTRIBUTES, `${name} from ${source}`).toContain(name);
      if (name === "href") {
        expect(
          node.localName === "use"
            ? /^#[\w-]+$/.test(value)
            : node.localName === "image" && SAFE_IMAGE.test(value),
          `${value} from ${source}`,
        ).toBe(true);
      } else if (/url\s*\(/i.test(value)) {
        expect(value, source).toMatch(/^url\(#[\w-]+\)$/);
      }
      if (name === "xmlns") expect(value).toBe(SVG);
    }
  }
  const walker = window.document.createTreeWalker(
    root,
    window.NodeFilter.SHOW_COMMENT |
      window.NodeFilter.SHOW_PROCESSING_INSTRUCTION,
  );
  expect(walker.nextNode(), source).toBeNull();
};

const assertSafe = (source: string): string => {
  const output = sanitizeSvg(source);
  assertSafeTree(parseHtml(output), source);
  if (output) {
    const xml = new window.DOMParser().parseFromString(output, "image/svg+xml");
    expect(xml.querySelector("parsererror"), source).toBeNull();
    const holder = xml.createElement("holder");
    holder.append(xml.documentElement);
    assertSafeTree(holder, source);
  }
  const canonical = parseHtml(output).innerHTML;
  const judged = purify.sanitize(output, ORACLE);
  const removed = purify.removed.filter(
    (entry) => !("element" in entry) || entry.element.nodeName !== "BODY",
  );
  expect(removed.length, source).toBe(0);
  expect(judged, source).toBe(canonical);
  expect(sanitizeSvg(output), source).toBe(output);
  return output;
};

const VECTORS = [
  `<script>alert(1)</script>`,
  `<SCRIPT>alert(1)</SCRIPT>`,
  `<script xlink:href="https://evil.test/x.js"/>`,
  `<script><![CDATA[alert(1)]]></script>`,
  `<script>/*</g></svg>*/alert(1)</script><rect/>`,
  `<script`,
  `<script>alert(1)`,
  `<svg:script>alert(1)</svg:script>`,
  `<x:script xmlns:x="${SVG}">alert(1)</x:script>`,
  `<g onload="alert(1)"/>`,
  `<g/onload=alert(1)>`,
  `<g x="1"onload="alert(1)"/>`,
  `<rect onclick='alert(1)' ONMOUSEOVER="alert(1)" width="1"/>`,
  `<rect OnFoCuSiN=alert(1) tabindex=1 autofocus/>`,
  `<image href="${PNG}" onerror="alert(1)"/>`,
  `<image href=x onerror=alert(1)>`,
  `<image href="${PNG}" href="javascript:alert(1)"/>`,
  `<image href="javascript:alert(1)" href="${PNG}"/>`,
  `<image xlink:href="javascript:alert(1)"/>`,
  `<image href="java&#x0a;script:alert(1)"/>`,
  `<image href="&#106;avascript:alert(1)"/>`,
  `<image href="https://evil.test/track.png"/>`,
  `<image href="//evil.test/track.png"/>`,
  `<image href="/api/files/../../auth/logout"/>`,
  `<image href="/api/files/a/b?x=1"/>`,
  `<image href="data:text/html;base64,PHNjcmlwdD4="/>`,
  `<image href="data:image/svg+xml,<svg onload=alert(1)>"/>`,
  `<image href="data:image/png;base64,AAAA&quot; onload=&quot;alert(1)"/>`,
  `<image href='data:image/png;base64,AAAA" onload="alert(1)'/>`,
  `<use href="https://evil.test/x.svg#a"/>`,
  `<use xlink:href="data:image/svg+xml;base64,PHN2Zz4=#x"/>`,
  `<use href="#a" xlink:href="https://evil.test/#a"/>`,
  `<use href="#a&quot; onload=&quot;alert(1)"/>`,
  `<a href="javascript:alert(1)"><text>click</text></a>`,
  `<a xlink:href="javascript:alert(1)"><rect width="9" height="9"/></a>`,
  `<a href="https://ok.test"><set attributeName="href" to="javascript:alert(1)"/><rect/></a>`,
  `<animate attributeName="href" values="javascript:alert(1)"/>`,
  `<animate onbegin="alert(1)" attributeName="x" dur="1s"/>`,
  `<animateTransform onend=alert(1) attributeName="transform"/>`,
  `<foreignObject><iframe srcdoc="<script>alert(1)</script>"></iframe></foreignObject>`,
  `<foreignobject><body xmlns="http://www.w3.org/1999/xhtml" onload="alert(1)"/></foreignobject>`,
  `<foreignObject><math><mi><style><img src=x onerror=alert(1)></style></mi></math></foreignObject>`,
  `<style>*{background:url(https://evil.test)}</style>`,
  `<style><img src=x onerror=alert(1)></style>`,
  `<style><![CDATA[</style><img src=x onerror=alert(1)>]]></style>`,
  `<title><a id="</title><img src=x onerror=alert(1)>"></title>`,
  `<desc><img src=x onerror=alert(1)></desc>`,
  `<p title="</style><img src=x onerror=alert(1)>">`,
  `<img src=x onerror=alert(1)>`,
  `<iframe src="javascript:alert(1)"></iframe>`,
  `<object data="javascript:alert(1)"></object><embed src="javascript:alert(1)">`,
  `<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;">`,
  `<form><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)>`,
  `<rect style="background:url(javascript:alert(1))" class="x"/>`,
  `<rect fill="url(https://evil.test/p.svg#a)"/>`,
  `<rect fill="URL( 'https://evil.test/p.svg#a' )"/>`,
  `<rect fill="u\\72l(https://evil.test/a)"/>`,
  `<rect fill="ur/**/l(https://evil.test/a)"/>`,
  `<rect stroke="url(#ok) url(https://evil.test/a)"/>`,
  `<rect mask="url(https://evil.test/a#m)" clip-path="url(//evil.test#c)"/>`,
  `<text font-family="x;background:url(https://evil.test)">t</text>`,
  `<g filter="url(https://evil.test#f)" cursor="url(https://evil.test/c.cur)"/>`,
  `<filter id="f"><feImage href="https://evil.test/i.png"/></filter>`,
  `<marker id="m" onload="alert(1)"><path d="M0 0"/></marker>`,
  `<text>&lt;script&gt;alert(1)&lt;/script&gt;</text>`,
  `<text>&#60;img src=x onerror=alert(1)&#62;</text>`,
  `<text><![CDATA[<img src=x onerror=alert(1)>]]></text>`,
  `<text>&amp;lt;img src=x onerror=alert(1)&amp;gt;</text>`,
  `<text>a &nbsp; b &unknown; & < 3</text>`,
  `<text>\u0000\u0008\ufffe\ud800x</text>`,
  `<!--><img src=x onerror=alert(1)>-->`,
  `<!-- --!><img src=x onerror=alert(1)> -->`,
  `<!-- <rect/> `,
  `<?xml-stylesheet href="javascript:alert(1)"?><rect/>`,
  `<?php echo "<img src=x onerror=alert(1)>" ?>`,
  `<!DOCTYPE x [<!ENTITY e "<script>alert(1)</script>">]><text>&e;</text>`,
  `</svg><script>alert(1)</script>`,
  `</svg><img src=x onerror=alert(1)><svg>`,
  `</g></g></g><rect/>`,
  `<g><g><rect></g></rect></g>`,
  `<rect width="1" width="2" x=1 x=2/>`,
  `<rect width="1"height="2"/>`,
  `<rect "onload="alert(1)" x="1"/>`,
  `<rect x="1" ="onload=alert(1)"/>`,
  `<rect x=\`1\`onload=alert(1)/>`,
  `<g id="cookie"/><g id="body"/><g id="__proto__"/><g id="onclick"/><g id="forms"/>`,
  `<g id="a b"/><g id="x&quot;onload=&quot;alert(1)"/>`,
  `<g xmlns="http://www.w3.org/1999/xhtml"><image href="${PNG}"/></g>`,
  `<g xmlns:xlink="https://evil.test" xml:base="javascript:alert(1)/"/>`,
  `<g xml:space="preserve" data-x="1" aria-label="x" role="img"/>`,
  `<g is="x-evil" name="cookie" nonce="abc"/>`,
  `<handler xmlns:ev="http://www.w3.org/2001/xml-events" ev:event="load">alert(1)</handler>`,
  `<listener event="load" handler="#y"/>`,
  `<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>`,
  `<template><img src=x onerror=alert(1)></template>`,
  `<textarea><img src=x onerror=alert(1)></textarea>`,
  `<xmp><img src=x onerror=alert(1)></xmp>`,
  `<plaintext><img src=x onerror=alert(1)>`,
  `<switch><foreignObject><img src=x onerror=alert(1)></foreignObject><rect/></switch>`,
  `<image><script>alert(1)</script></image>`,
  `<discard onbegin="alert(1)"/>`,
  `<video><source onerror="alert(1)"></video>`,
  `<g\u000conload=alert(1)>`,
  `<g\u000bonload=alert(1)>`,
  `<g\u00a0onload=alert(1)>`,
];

const STANDALONE = [
  "",
  "plain text",
  "<",
  "<svg",
  "<svg/onload=alert(1)>",
  `<svg onload="alert(1)"/>`,
  `<svg><svg/onload=alert(1)>`,
  `<div><svg><rect/></svg></div>`,
  `<img src=x onerror=alert(1)>`,
  `<math><svg></svg><style><img src=x onerror=alert(1)></style></math>`,
  `<html xmlns="http://www.w3.org/1999/xhtml"><script>alert(1)</script></html>`,
  `\ufeff<?xml version="1.0"?><!DOCTYPE svg><svg xmlns="${SVG}"><rect/></svg>`,
  `<svg xmlns="http://www.w3.org/1999/xhtml"><rect/></svg>`,
  `<sVg xmlns="${SVG}" VIEWBOX="0 0 1 1"><CLIPPATH id="c1"/></SvG>`,
  `<x:svg xmlns:x="${SVG}" onload="alert(1)"/>`,
];

describe("sanitizeSvg XSS vectors", () => {
  it.each(VECTORS)("neutralizes %s", (vector) => {
    for (const source of [
      wrap(vector),
      wrap(`<g>${vector}</g>`),
      wrap(`<text>${vector}</text>`),
      wrap("<rect/>", vector.replace(/[<>]/g, " ")),
      vector,
    ]) {
      const output = assertSafe(source);
      expect(output).not.toMatch(/<[^>]*\son[a-z]+\s*=/i);
      expect(output).not.toMatch(/evil\.test/);
    }
  });

  it.each(STANDALONE)("neutralizes the document %s", (source) => {
    assertSafe(source);
  });

  it("never emits unsafe markup for random combinations of fragments", () => {
    let seed = 0x2f6e2b1;
    const random = (limit: number) => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) % limit;
    };
    const fragments = [
      ...VECTORS,
      ..."< > / = \" ' & ; <!-- --> --!> <![CDATA[ ]]> <? ?> </ </g> </svg> </text> </style> </script> <g <text> <svg> <style> <title> <foreignObject> onload=alert(1) href= xlink:href= javascript: &#x3c; &lt; &quot; \u0000 \u00a0".split(
        " ",
      ),
    ];
    for (let run = 0; run < 1200; run++) {
      const parts = Array.from({ length: 1 + random(6) }, () => {
        const fragment = fragments[random(fragments.length)];
        return random(3) === 0
          ? fragment.slice(random(fragment.length), undefined)
          : fragment;
      });
      assertSafe(random(4) === 0 ? parts.join("") : wrap(parts.join("")));
    }
  });

  it("handles hostile input sizes in linear time", () => {
    const started = performance.now();
    for (const source of [
      "<style>".repeat(200_000),
      "<g>".repeat(400_000),
      "</g>".repeat(300_000),
      "<!--".repeat(300_000),
      `<g ${"a ".repeat(500_000)}`,
      `<g ${"a=".repeat(500_000)}>`,
      "<".repeat(1_000_000),
      "&".repeat(1_000_000),
    ]) {
      sanitizeSvg(wrap(source));
      sanitizeMarkupText(source, source.length);
    }
    expect(performance.now() - started).toBeLessThan(5000);
  });
});

describe("sanitizeSvg fidelity", () => {
  it("keeps the same tree as DOMPurify for Excalidraw output", () => {
    const source = wrap(
      `<!-- svg-source:excalidraw --><defs><style class="style-fonts">@font-face{font-family:Excalifont;src:url(data:font/woff2;base64,AAAA)}</style><symbol id="image-f1"><image width="100%" height="100%" href="${PNG}"></image></symbol><clipPath id="frame-1"><rect width="10" height="10"></rect></clipPath></defs>` +
        `<rect x="0" y="0" width="100" height="80" fill="#ffffff"></rect>` +
        `<g stroke-linecap="round" transform="translate(10 10) rotate(0 50 25)"><path d="M0 0 C1.5 -2, 3e-7 4, 5 6" stroke="none" stroke-width="0" fill="#a5d8ff" fill-rule="evenodd"></path></g>` +
        `<g transform="translate(1 2)" clip-path="url(#frame-1)"><text x="0" y="17.6" font-family="Excalifont, Xiaolai, Segoe UI Emoji" font-size="20px" fill="#1e1e1e" text-anchor="start" dominant-baseline="alphabetic">a &lt; b &amp; "c"</text></g>` +
        `<mask id="mask-2"><rect fill="#fff" width="5" height="5"></rect></mask><g mask="url(#mask-2)" opacity="0.5"><use href="#image-f1" width="50" height="50"></use></g>`,
      `version="1.1" viewBox="0 0 100 80" width="100" height="80"`,
    );
    const expected = parseHtml(
      purify.sanitize(source, { ...ORACLE, FORBID_TAGS: ["style"] }),
    );
    const actual = parseHtml(assertSafe(source));
    const shape = (root: Element) =>
      [...root.querySelectorAll("*")].map((node) => [
        node.localName,
        [...node.attributes]
          .map(({ name, value }) => `${name}=${value}`)
          .sort(),
        node.children.length === 0 ? node.textContent : null,
      ]);
    expect(shape(actual)).toEqual(shape(expected));
  });

  it("unwraps links but keeps the linked shapes", () => {
    expect(
      assertSafe(
        `<svg xmlns="${SVG}"><a href="https://example.test"><path d="M0 0"/></a></svg>`,
      ),
    ).toBe(`<svg xmlns="${SVG}"><path d="M0 0"></path></svg>`);
  });
});

describe("sanitizeMarkupText", () => {
  const legacy = (value: string) =>
    purify
      .sanitize(value, {
        ALLOWED_TAGS: ["b", "i", "u", "em", "strong", "br", "span"],
        ALLOWED_ATTR: [],
        ALLOW_DATA_ATTR: false,
        ALLOW_ARIA_ATTR: false,
        KEEP_CONTENT: true,
      })
      .trim();

  it.each([
    "Tom & Jerry",
    "3 < 4 & ok",
    "<b>Bold</b> name",
    "<b onclick=alert(1)>Bold</b>",
    "<b><i>open",
    "<script>alert(1)</script>Name",
    "<style>x</style>Name",
    "<svg onload=alert(1)>x</svg>Name",
    "<img src=x onerror=alert(1)>Name",
    "<a href='javascript:alert(1)'>Name</a>",
    "<div>Name</div>",
    "a <foo> b",
    "a <b",
    "a<br>b",
    "&lt;script&gt; <i>x</i>",
    "<!-- c -->Name",
    "<textarea>Name</textarea>",
    "<title>x</title>Name",
    "<  b>Name",
    "",
    "   ",
    "<p></p>",
  ])("matches DOMPurify for %j", (value) => {
    expect(sanitizeMarkupText(value)).toBe(legacy(value));
  });

  it("never emits unsafe markup for the SVG vectors", () => {
    for (const vector of [...VECTORS, ...STANDALONE]) {
      const output = sanitizeMarkupText(vector, 10_000);
      if (!output.includes("<")) continue;
      const canonical = parseHtml(output);
      for (const node of canonical.querySelectorAll("*")) {
        expect(["b", "i", "u", "em", "strong", "br", "span"]).toContain(
          node.localName,
        );
        expect(node.attributes).toHaveLength(0);
      }
      expect(legacy(output)).toBe(canonical.innerHTML.trim());
    }
  });
});
