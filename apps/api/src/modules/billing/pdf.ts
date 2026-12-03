/**
 * Minimal PDF 1.4 writer for invoices (plan §15.4, ADR 0012 #6): A4 pages, the standard Helvetica and
 * Courier fonts with WinAnsiEncoding, text and rules only. No dependency and no headless browser.
 * Characters outside WinAnsi (e.g. Arabic script) cannot be drawn with standard fonts; they are
 * replaced by '?' and reported through `unsupported` so callers can flag it (ADR 0012 limitation).
 */

export type Font = 'regular' | 'bold' | 'mono';

interface TextOp {
  kind: 'text';
  x: number;
  y: number;
  size: number;
  font: Font;
  text: string;
  align: 'left' | 'right';
  gray?: number;
}
interface LineOp {
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
}

export const A4 = { width: 595.28, height: 841.89 };

/** WinAnsi code points for the characters above 0x7F that French invoices use. */
const WIN_ANSI: Record<string, number> = {
  '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97,
  ' ': 0x20, ' ': 0x20, ' ': 0x20,
};

export function encodeWinAnsi(text: string): { bytes: number[]; unsupported: boolean } {
  const bytes: number[] = [];
  let unsupported = false;
  for (const ch of text.normalize('NFC')) {
    const mapped = WIN_ANSI[ch];
    const cp = ch.codePointAt(0)!;
    if (mapped !== undefined) bytes.push(mapped);
    else if ((cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff)) bytes.push(cp);
    else {
      bytes.push(0x3f);
      unsupported = true;
    }
  }
  return { bytes, unsupported };
}

/** PDF literal string: escapes \ ( ) and writes high bytes as octal escapes (pure ASCII output). */
function pdfString(bytes: number[]): string {
  let s = '(';
  for (const b of bytes) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) s += `\\${String.fromCharCode(b)}`;
    else if (b < 0x20 || b > 0x7e) s += `\\${b.toString(8).padStart(3, '0')}`;
    else s += String.fromCharCode(b);
  }
  return `${s})`;
}

const FONT_RES: Record<Font, string> = { regular: 'F1', bold: 'F2', mono: 'F3' };

/** Approximate Helvetica width (for wrapping only); Courier is exactly 0.6 em per character. */
export function textWidth(text: string, size: number, font: Font): number {
  if (font === 'mono') return text.length * 0.6 * size;
  let w = 0;
  for (const ch of text) w += /[A-Z0-9MW]/.test(ch) ? 0.64 : /[ilj.,:;'| ]/.test(ch) ? 0.28 : 0.52;
  return w * size * (font === 'bold' ? 1.05 : 1);
}

export class PdfDocument {
  private pages: (TextOp | LineOp)[][] = [[]];
  unsupported = false;

  private get ops() {
    return this.pages[this.pages.length - 1]!;
  }

  addPage(): void {
    this.pages.push([]);
  }

  text(x: number, y: number, text: string, opts: { size?: number; font?: Font; align?: 'left' | 'right'; gray?: number } = {}): void {
    this.ops.push({ kind: 'text', x, y, text, size: opts.size ?? 10, font: opts.font ?? 'regular', align: opts.align ?? 'left', ...(opts.gray !== undefined ? { gray: opts.gray } : {}) });
  }

  line(x1: number, y1: number, x2: number, y2: number, width = 0.5): void {
    this.ops.push({ kind: 'line', x1, y1, x2, y2, width });
  }

  /** Wraps text to `maxWidth`; returns the y below the last line. */
  paragraph(x: number, y: number, text: string, maxWidth: number, opts: { size?: number; font?: Font; leading?: number } = {}): number {
    const size = opts.size ?? 10;
    const font = opts.font ?? 'regular';
    const leading = opts.leading ?? size * 1.35;
    let line = '';
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && textWidth(next, size, font) > maxWidth) {
        this.text(x, y, line, { size, font });
        y -= leading;
        line = word;
      } else line = next;
    }
    if (line) {
      this.text(x, y, line, { size, font });
      y -= leading;
    }
    return y;
  }

  private content(ops: (TextOp | LineOp)[]): string {
    const out: string[] = [];
    for (const op of ops) {
      if (op.kind === 'line') {
        out.push(`${op.width} w ${op.x1.toFixed(2)} ${op.y1.toFixed(2)} m ${op.x2.toFixed(2)} ${op.y2.toFixed(2)} l S`);
        continue;
      }
      const { bytes, unsupported } = encodeWinAnsi(op.text);
      if (unsupported) this.unsupported = true;
      const x = op.align === 'right' ? op.x - textWidth(op.text, op.size, op.font) : op.x;
      const gray = op.gray !== undefined ? `${op.gray} g ` : '';
      out.push(`BT ${gray}/${FONT_RES[op.font]} ${op.size} Tf ${x.toFixed(2)} ${op.y.toFixed(2)} Td ${pdfString(bytes)} Tj ET${gray ? ' 0 g' : ''}`);
    }
    return out.join('\n');
  }

  /** Serializes the document; byte offsets in the xref table are exact (ASCII-only output). */
  toBuffer(meta: { title: string }): Buffer {
    const objects: string[] = [];
    const add = (body: string) => {
      objects.push(body);
      return objects.length;
    };
    const catalog = add('');
    const pagesObj = add('');
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const f3 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');
    const pageIds: number[] = [];
    for (const ops of this.pages) {
      const stream = this.content(ops);
      const contentId = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      pageIds.push(
        add(
          `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R >> >> /Contents ${contentId} 0 R >>`,
        ),
      );
    }
    const info = add(`<< /Title ${pdfString(encodeWinAnsi(meta.title).bytes)} /Producer (lp-billing) >>`);
    objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
    objects[pagesObj - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

    let pdf = '%PDF-1.4\n';
    const offsets: number[] = [];
    objects.forEach((body, i) => {
      offsets.push(pdf.length);
      pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const o of offsets) pdf += `${String(o).padStart(10, '0')} 00000 n \n`;
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(pdf, 'latin1');
  }
}
