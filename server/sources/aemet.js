// Avisos meteorológicos oficiales de AEMET (Meteoalerta) a partir del canal RSS público.
// Cada <item> es un aviso CAP: el título indica fenómeno, nivel y zona.
import { config } from '../config.js';
import { warningInfo, warningState } from '../../public/assess.js';

export function decodeXml(buf, contentType = '') {
  const head = Buffer.from(buf).subarray(0, 200).toString('latin1');
  const enc = (head.match(/encoding=["']([^"']+)/i)?.[1] || contentType.match(/charset=([^;]+)/i)?.[1] || 'utf-8').toLowerCase();
  try { return new TextDecoder(enc).decode(buf); } catch { return new TextDecoder('utf-8').decode(buf); }
}

const ent = (s) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i')); return m ? ent(m[1]) : ''; };

export function norm(s) {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function parseRss(xml) {
  const items = [...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map((m) => m[0]);
  return items.map((it) => {
    const title = tag(it, 'title');
    const description = tag(it, 'description');
    const text = `${title} ${description}`;
    const level = (norm(text).match(/nivel (amarillo|naranja|rojo|verde)/) || [])[1]
      || (norm(text).match(/\b(amarillo|naranja|rojo)\b/) || [])[1] || null;
    const phen = (title.match(/aviso de (.+?) de nivel/i) || [])[1] || null;
    const parts = title.split('. ');
    const zone = parts.length > 1 ? parts[parts.length - 1].trim() : '';
    return warningInfo({ title, description, level, phenomenon: phen, zone, link: tag(it, 'link'), pubDate: tag(it, 'pubDate') });
  }).filter((w) => w.title && !/no hay avisos/i.test(w.title));
}

export async function fetchWarnings() {
  const res = await fetch(config.aemetRssUrl, { headers: { 'User-Agent': config.userAgent }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`AEMET HTTP ${res.status}`);
  const xml = decodeXml(new Uint8Array(await res.arrayBuffer()), res.headers.get('content-type') || '');
  if (!/<rss|<feed/i.test(xml)) throw new Error('Respuesta de AEMET no reconocida como RSS');
  return parseRss(xml);
}

// Avisos cuya zona o texto coincide con las palabras clave de la ubicación (provincia, isla, litoral).
export function warningsFor(all, keys = []) {
  const ks = keys.map(norm).filter(Boolean);
  if (!ks.length) return [];
  const now = Date.now();
  return all.filter((w) => { const z = norm(`${w.zone} ${w.title}`); return warningState(w, now) !== 'caducado' && ks.some((k) => z.includes(k)); });
}
