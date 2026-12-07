/**
 * Dependency-free manuscript exporters for Bobby's Story Bench Studio.
 *
 * The manuscript is plain Markdown-style text: "# " is the title, "## " a
 * section (page/chapter) heading, blank lines separate paragraphs. Each
 * exporter returns bytes, so it works offline and needs no server.
 */

export type Block = { kind: "title" | "heading" | "paragraph"; text: string };

export function parseManuscript(text: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) {
      blocks.push({ kind: "paragraph", text: para.join(" ").trim() });
      para = [];
    }
  };
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({
        kind: heading[1].length === 1 ? "title" : "heading",
        text: heading[2].trim(),
      });
    } else if (!line) {
      flush();
    } else {
      para.push(line);
    }
  }
  flush();
  return blocks.filter((b) => b.text.length > 0);
}

export function manuscriptTitle(text: string): string {
  return (
    parseManuscript(text).find((b) => b.kind === "title")?.text ||
    "Untitled Story"
  );
}

export function safeFileName(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return base || "story";
}

const utf8 = (s: string) => new TextEncoder().encode(s);

// ── Markdown ────────────────────────────────────────────────────────────────

export function toMarkdown(text: string): Uint8Array {
  const body = text.replace(/\r\n?/g, "\n").trim();
  return utf8(body + "\n");
}

// ── DOCX (Office Open XML in a stored ZIP) ──────────────────────────────────

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

/** Minimal ZIP writer using the "stored" (uncompressed) method. */
export function zipStore(
  files: { name: string; data: Uint8Array }[],
): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = utf8(file.name);
    const crc = crc32(file.data);
    const size = file.data.length;

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // version needed
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true); // stored
    local.setUint16(10, 0, true); // time
    local.setUint16(12, 0x21, true); // date: 1980-01-01
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    const localBytes = concat([new Uint8Array(local.buffer), name, file.data]);
    locals.push(localBytes);

    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, 0x0800, true);
    central.setUint16(10, 0, true);
    central.setUint16(12, 0, true);
    central.setUint16(14, 0x21, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, size, true);
    central.setUint32(24, size, true);
    central.setUint16(28, name.length, true);
    central.setUint32(42, offset, true);
    centrals.push(concat([new Uint8Array(central.buffer), name]));
    offset += localBytes.length;
  }
  const centralBytes = concat(centrals);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralBytes.length, true);
  end.setUint32(16, offset, true);
  return concat([...locals, centralBytes, new Uint8Array(end.buffer)]);
}

const xmlEscape = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    // Drop control characters XML 1.0 forbids.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

export function toDocx(text: string): Uint8Array {
  const blocks = parseManuscript(text);
  const styleFor = { title: "Title", heading: "Heading1", paragraph: "" };
  const body = blocks
    .map((b) => {
      const pPr = styleFor[b.kind]
        ? `<w:pPr><w:pStyle w:val="${styleFor[b.kind]}"/></w:pPr>`
        : "";
      return `<w:p>${pPr}<w:r><w:t xml:space="preserve">${xmlEscape(b.text)}</w:t></w:r></w:p>`;
    })
    .join("");
  const W =
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const document =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document ${W}><w:body>${body}` +
    `<w:sectPr><w:pgSz w:w="12240" w:h="15840"/>` +
    `<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>` +
    `</w:sectPr></w:body></w:document>`;
  const styles =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:styles ${W}>` +
    `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:sz w:val="24"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr><w:spacing w:after="200" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/>` +
    `<w:pPr><w:jc w:val="center"/><w:spacing w:after="400"/></w:pPr><w:rPr><w:b/><w:sz w:val="52"/></w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>` +
    `<w:pPr><w:keepNext/><w:spacing w:before="360" w:after="160"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>` +
    `</w:styles>`;
  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
    `</Types>`;
  const rels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
    `</Relationships>`;
  const docRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;
  return zipStore([
    { name: "[Content_Types].xml", data: utf8(contentTypes) },
    { name: "_rels/.rels", data: utf8(rels) },
    { name: "word/document.xml", data: utf8(document) },
    { name: "word/_rels/document.xml.rels", data: utf8(docRels) },
    { name: "word/styles.xml", data: utf8(styles) },
  ]);
}

// ── PDF (built-in Helvetica, WinAnsi text) ──────────────────────────────────

// Approximate Helvetica advance widths (per 1000 em) for wrapping.
function charWidth(ch: string): number {
  if (" ".includes(ch)) return 278;
  if ("iljI.,;:!|'".includes(ch)) return 240;
  if ('frt()[]-"'.includes(ch)) return 333;
  if ("mwMW".includes(ch)) return 860;
  if (/[A-Z]/.test(ch)) return 690;
  if (/[0-9]/.test(ch)) return 556;
  return 540;
}

function textWidth(s: string, size: number): number {
  let w = 0;
  for (const ch of s) w += charWidth(ch);
  return (w / 1000) * size;
}

/** Map text to the WinAnsi subset the standard fonts can show. */
function toWinAnsi(s: string): string {
  return s
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”‟]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

const pdfEscape = (s: string) => s.replace(/([\\()])/g, "\\$1");

function wrap(text: string, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (textWidth(candidate, size) <= maxWidth || !line) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function toPdf(text: string): Uint8Array {
  const PAGE_W = 612;
  const PAGE_H = 792;
  const MARGIN = 72;
  const maxWidth = PAGE_W - MARGIN * 2;
  const pages: string[][] = [[]];
  let y = PAGE_H - MARGIN;

  const newPage = () => {
    pages.push([]);
    y = PAGE_H - MARGIN;
  };
  const draw = (
    line: string,
    font: "F1" | "F2",
    size: number,
    leading: number,
    center = false,
  ) => {
    if (y - leading < MARGIN) newPage();
    y -= leading;
    const x = center ? (PAGE_W - textWidth(line, size)) / 2 : MARGIN;
    pages[pages.length - 1].push(
      `BT /${font} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${pdfEscape(line)}) Tj ET`,
    );
  };

  for (const block of parseManuscript(toWinAnsi(text))) {
    if (block.kind === "title") {
      for (const l of wrap(block.text, 24, maxWidth))
        draw(l, "F2", 24, 32, true);
      y -= 18;
    } else if (block.kind === "heading") {
      if (y < MARGIN + 80) newPage();
      y -= 10;
      for (const l of wrap(block.text, 15, maxWidth)) draw(l, "F2", 15, 22);
      y -= 4;
    } else {
      for (const l of wrap(block.text, 12, maxWidth)) draw(l, "F1", 12, 18);
      y -= 9;
    }
  }

  // Objects: 1 catalog, 2 pages, 3 F1, 4 F2, then a page + content per page.
  const objects: string[] = [];
  const pageIds: number[] = [];
  pages.forEach((ops, i) => {
    const pageId = 5 + i * 2;
    pageIds.push(pageId);
    const footer = `BT /F1 9 Tf ${(PAGE_W / 2 - 6).toFixed(1)} 40 Td (${i + 1}) Tj ET`;
    const stream = [...ops, footer].join("\n");
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`;
    objects[pageId + 1] =
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  objects[3] =
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objects[4] =
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";

  // Build as Latin-1 so byte offsets match character offsets.
  let out = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = out.length;
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) {
    out += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}

export const EXPORT_FORMATS = {
  md: { label: ".md", mime: "text/markdown", build: toMarkdown },
  docx: {
    label: ".docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    build: toDocx,
  },
  pdf: { label: ".pdf", mime: "application/pdf", build: toPdf },
} as const;

export type ExportFormat = keyof typeof EXPORT_FORMATS;
