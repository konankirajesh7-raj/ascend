import * as cheerio from 'cheerio';
import { createHash } from 'node:crypto';

/**
 * Picks the notices out of a college notice board page: links to PDFs, or
 * links whose text or address says notice / circular / notification /
 * exam / fee / scholarship (English and Telugu). Menus and social links are
 * ignored.
 */

export interface BoardLink {
  url: string;
  text: string;
  pdf: boolean;
  hash: string;
}

const NOTICE_WORDS =
  /(notice|circular|notification|announcement|exam|examination|result|time ?table|schedule|fee|scholarship|admission|hall ?ticket|registration|deadline|last date|holiday|సర్క్యులర్|నోటీసు|ప్రకటన|పరీక్ష|ఫీజు)/i;
const SKIP = /(facebook|twitter|x\.com|instagram|linkedin|youtube|whatsapp|mailto:|tel:|javascript:|#$)/i;

export const linkHash = (url: string) => createHash('sha256').update(url).digest('hex').slice(0, 32);

export function extractNoticeLinks(html: string, base: URL, limit = 60): BoardLink[] {
  const $ = cheerio.load(html);
  const found = new Map<string, BoardLink>();
  $('a[href]').each((_, element) => {
    if (found.size >= limit) return false;
    const href = ($(element).attr('href') ?? '').trim();
    if (!href || SKIP.test(href)) return;
    let url: URL;
    try {
      url = new URL(href, base);
    } catch {
      return;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
    url.hash = '';
    const text = $(element).text().replace(/\s+/g, ' ').trim().slice(0, 200);
    const pdf = /\.pdf($|\?)/i.test(url.pathname) || /\.pdf$/i.test(url.search);
    if (!pdf && !NOTICE_WORDS.test(`${text} ${url.pathname}`)) return;
    // The board page linking to itself is navigation, not a notice.
    if (url.href === base.href) return;
    const key = url.href;
    if (!found.has(key)) found.set(key, { url: key, text: text || url.pathname.split('/').pop() || key, pdf, hash: linkHash(key) });
  });
  return [...found.values()];
}

/** The readable text of an HTML notice page, for when a notice is a page and not a PDF. */
export function pageText(html: string) {
  const $ = cheerio.load(html);
  $('script, style, noscript, nav, header, footer, form, iframe').remove();
  const main = $('main').length ? $('main') : $('article').length ? $('article') : $('body');
  return main.text().replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, 30_000);
}
