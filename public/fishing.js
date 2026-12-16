// MARCHECK — PESCA: «Información importante antes de salir a pescar».
// Solo enlaces a fuentes oficiales (AEMET, Ministerio, BOE, gobiernos autonómicos y ciudades autónomas), comprobados en diciembre de 2026.
// No resume ni interpreta normativa: remite a la fuente oficial de cada comunidad.

const AEMET_MAR = 'https://www.aemet.es/es/eltiempo/prediccion/maritima';
const AEMET_AVISOS = 'https://www.aemet.es/es/eltiempo/prediccion/avisos';
const costa = (area) => `${AEMET_MAR}?opc1=0&opc3=0&area=${area}`;

// Zonas de la predicción costera de AEMET (tal como las publica AEMET).
const COSTAS = {
  gal1: 'Costa de Galicia',
  can1: 'Costa de Asturias, Cantabria y País Vasco',
  cat1: 'Costa de Cataluña',
  val1: 'Costa de Valencia y Murcia',
  bal1: 'Costa de Illes Balears',
  coo1: 'Costa de las Islas Canarias',
  and1: 'Costa de Andalucía Occidental y Ceuta',
  and2: 'Costa de Andalucía Oriental y Melilla',
};
const ALTA_MAR = [
  ['Océano Atlántico al norte de 30º N', `${AEMET_MAR}?opc1=1&area=atl1`],
  ['Atlántico al sur de 35º N', `${AEMET_MAR}?opc1=1&area=atl2`],
  ['Mediterráneo', `${AEMET_MAR}?opc1=1&area=med1`],
];

// Normativa de pesca recreativa: página oficial de cada comunidad o ciudad autónoma.
export const FISH_REGS = [
  { ccaa: 'Galicia', costa: 'gal1', alta: 0, links: [['Xunta de Galicia · Licencia de pesca marítima de recreo (PE405A)', 'https://sede.xunta.gal/detalle-procedemento?codtram=PE405A']] },
  { ccaa: 'Principado de Asturias', costa: 'can1', alta: 0, links: [['BOE · Ley 2/1993 de pesca marítima en aguas interiores del Principado de Asturias (texto consolidado)', 'https://www.boe.es/buscar/act.php?id=BOE-A-1993-30268']] },
  { ccaa: 'Cantabria', costa: 'can1', alta: 0, links: [['Gobierno de Cantabria · Licencia de pesca marítima de recreo desde tierra o embarcación', 'https://aplicacionesweb.cantabria.es/sede/en/catalogue-of-services/service/granting-of-first-class-recreational-sea-fishing-licences/6095']] },
  { ccaa: 'País Vasco', costa: 'can1', alta: 0, links: [['Gobierno Vasco · Especies, tallas y cupos de la pesca recreativa', 'https://www.euskadi.eus/web01-a2arraku/es/contenidos/informacion/especies_tallas_cupos/es_def/index.shtml']] },
  { ccaa: 'Cataluña', costa: 'cat1', alta: 2, links: [['Generalitat de Catalunya · Licencia de pesca recreativa de superficie', 'https://tramits.gencat.cat/es/tramits/tramits-temes/3587-llicencia-pesca-recreativa-superficie']] },
  { ccaa: 'Comunitat Valenciana', costa: 'val1', alta: 2, links: [['Generalitat Valenciana · Autorizaciones, licencias y carnés de pesca', 'https://agricultura.gva.es/va/-/autorizaciones-licencias-y-carnes']] },
  { ccaa: 'Región de Murcia', costa: 'val1', alta: 2, links: [['Región de Murcia · Licencia de pesca marítima de recreo (procedimiento 1865)', 'https://sede.carm.es/web/procedimiento/1865']] },
  { ccaa: 'Andalucía', costa: (prov) => (/huelva|c[aá]diz/i.test(prov || '') ? 'and1' : 'and2'), alta: (prov) => (/huelva|c[aá]diz/i.test(prov || '') ? 0 : 2), links: [['Junta de Andalucía · Licencias de pesca marítima de recreo', 'https://juntadeandalucia.es/temas/medio-ambiente/caza-pesca/licencias.html']] },
  { ccaa: 'Illes Balears', costa: 'bal1', alta: 2, links: [['Govern de les Illes Balears · Licencia de pesca marítima recreativa', 'https://caib.es/seucaib/es/tramites/tramite/96401']] },
  { ccaa: 'Canarias', costa: 'coo1', alta: 1, links: [['Gobierno de Canarias · Pesca marítima de recreo', 'https://www.gobiernodecanarias.org/pesca/temas/pesca_recreativa/']] },
  { ccaa: 'Ceuta', costa: 'and1', alta: 2, links: [['Ciudad Autónoma de Ceuta · Web oficial (no hemos encontrado una página específica enlazable: busca «licencia de pesca» en su sede electrónica)', 'https://www.ceuta.es/']] },
  { ccaa: 'Melilla', costa: 'and2', alta: 2, links: [['Ciudad Autónoma de Melilla · Ficha de la licencia de pesca marítima de recreo desde embarcaciones (PDF)', 'https://www.melilla.es/melillaPortal/RecursosWeb/DOCUMENTOS/1/1_19934_1.pdf']] },
];
export const FISH_STATE = [
  ['Ministerio de Agricultura, Pesca y Alimentación · Pesca marítima de recreo', 'https://www.mapa.gob.es/es/pesca/temas/pesca-maritima-de-recreo/'],
  ['BOE · Real Decreto 347/2011, pesca marítima de recreo en aguas exteriores', 'https://www.boe.es/eli/es/rd/2011/03/11/347/con'],
  ['Ministerio · PescaREC (registro de capturas)', 'https://www.mapa.gob.es/es/pesca/temas/pesca-maritima-de-recreo/pesca-rec'],
];

const n0 = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const ALIAS = { 'asturias': 'Principado de Asturias', 'murcia': 'Región de Murcia', 'euskadi': 'País Vasco', 'catalunya': 'Cataluña', 'valenciana': 'Comunitat Valenciana', 'baleares': 'Illes Balears', 'balears': 'Illes Balears' };

// Comunidad del lugar: el campo ccaa, o el texto de región y lugar.
export function regionOf(v) {
  const text = n0(`${v.ccaa || ''} | ${v.region || ''} | ${v.place || ''} | ${v.prov || ''}`);
  for (const r of FISH_REGS) if (text.includes(n0(r.ccaa))) return r;
  for (const [k, c] of Object.entries(ALIAS)) if (text.includes(k)) return FISH_REGS.find((r) => r.ccaa === c);
  return null;
}

// h: utilidades de la interfaz (esc, fmt, isNum, tides, tFmt, timeAgo)
export function fishingBox(v, n, from, h) {
  const { esc, fmt, isNum } = h;
  const r = regionOf(v);
  const prov = v.prov || v.place || '';
  const area = r ? (typeof r.costa === 'function' ? r.costa(prov) : r.costa) : null;
  const alta = r ? ALTA_MAR[typeof r.alta === 'function' ? r.alta(prov) : r.alta] : null;
  const a = (label, url) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`;
  const warns = v.warnings || [];
  const wf = v.freshness?.warnings;

  // Condiciones del mar (previsión de modelo)
  const val = (x, d, u) => (isNum(x) ? `<b>${fmt(x, d)}</b> ${u}` : '<span class="muted">Sin datos</span>');
  const td = n && h.tides(v.hours, Date.now() / 1000);
  const tideTxt = td?.next?.length ? td.next.slice(0, 2).map((e) => `${e.type} ${h.tFmt(e.t, v.tz, { hour: '2-digit', minute: '2-digit' })}`).join(' · ') : '<span class="muted">Sin datos</span>';
  const cond = n ? `<dl class="fi-cond">
      <div><dt>Viento</dt><dd>${val(n.wind, 0, 'km/h')}</dd></div>
      <div><dt>Rachas</dt><dd>${val(n.gust, 0, 'km/h')}</dd></div>
      <div><dt>Oleaje</dt><dd>${val(n.waveHeight, 1, 'm')}${isNum(n.wavePeriod) ? ` · ${fmt(n.wavePeriod, 0)} s` : ''}</dd></div>
      <div><dt>Corriente</dt><dd>${val(n.curVel, 1, 'km/h')}</dd></div>
      <div><dt>Mareas</dt><dd>${tideTxt}</dd></div>
    </dl><p class="fi-fine">Previsión de modelo para la hora indicada abajo, no es una medición${td?.next?.length ? '. Mareas orientativas: no sirven para navegar' : ''}.</p>`
    : '<p class="fi-fine">Datos del mar temporalmente no disponibles para este lugar.</p>';

  // Avisos oficiales
  const avisos = warns.length
    ? `<div class="fi-warn"><b>${warns.length === 1 ? 'Hay 1 aviso oficial' : `Hay ${warns.length} avisos oficiales`} de AEMET que pueden afectar a la actividad:</b><ul>${warns.map((w) => `<li>${esc((w.level || '').toUpperCase())}${w.phenomenon ? ` · ${esc(w.phenomenon)}` : ''}${w.zone ? ` · ${esc(w.zone)}` : ''}${h.whenTxt ? ` · ${esc(h.whenTxt(w))}` : ''}</li>`).join('')}</ul></div>`
    : wf?.fetchedAt ? `<p>No constan avisos de AEMET para esta zona en la última comprobación (${esc(h.timeAgo(wf.fetchedAt))}). La relación entre avisos y lugares es aproximada.</p>`
      : '<p>No se han podido comprobar los avisos de AEMET.</p>';

  const costaLink = area ? a(`Predicción costera de AEMET · ${COSTAS[area]}`, costa(area)) : a('Predicción marítima de AEMET (todas las zonas)', AEMET_MAR);
  const regLinks = r ? r.links.map(([l, u]) => `<li>${a(l, u)}</li>`).join('') : '';
  const others = FISH_REGS.filter((x) => x !== r).map((x) => `<li><b>${esc(x.ccaa)}:</b> ${x.links.map(([l, u]) => a(l, u)).join(' · ')}</li>`).join('');

  const shore = `<ol class="fi-list">
      <li><b>Predicción oficial.</b> Antes de ir, consulta la predicción costera de AEMET y sus avisos para tu zona: ${costaLink}.</li>
      <li><b>Normativa de pesca recreativa.</b> La licencia la expide la comunidad autónoma, que además tiene sus propias normas para sus aguas interiores; en aguas exteriores se aplica también la normativa estatal. Consulta la normativa ${r ? `de <b>${esc(r.ccaa)}</b>` : 'de la comunidad donde vas a pescar'} en su fuente oficial.</li>
      <li><b>Marea y oleaje en rocas y escolleras.</b> Comprueba la hora de la pleamar y el oleaje previsto antes de colocarte en rocas, espigones o zonas que el mar puede cubrir.</li>
    </ol>`;
  const boat = `<ol class="fi-list">
      <li><b>Predicción marítima oficial.</b> Antes de salir, consulta la predicción marítima de AEMET: ${costaLink}${alta ? ` y, si te alejas de la costa, ${a(`Alta mar · ${alta[0]}`, alta[1])}` : ''}. Los datos de MARCHECK son una previsión de modelo y no sustituyen a la predicción oficial.</li>
      <li><b>Avisos marítimos.</b> Revisa los avisos de fenómenos costeros y su evolución durante toda la jornada: ${a('Avisos de AEMET', AEMET_AVISOS)}.</li>
      <li><b>Normativa de pesca recreativa.</b> Pescar desde embarcación puede requerir una licencia distinta de la de costa. Consulta la normativa ${r ? `de <b>${esc(r.ccaa)}</b>` : 'de la comunidad donde vas a pescar'}; en aguas exteriores se aplica además la normativa estatal.</li>
    </ol>`;

  return `<section class="fish-info" data-from="${from === 'barco' ? 'barco' : 'costa'}">
    <h3><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 11v6M12 7.5v.5"/></svg>Información importante antes de salir a pescar</h3>
    <div class="fi-seg" role="group" aria-label="Tipo de pesca">
      <button type="button" data-fishfrom="costa" aria-pressed="${from !== 'barco'}">Desde costa</button>
      <button type="button" data-fishfrom="barco" aria-pressed="${from === 'barco'}">Desde embarcación</button>
    </div>
    <div class="fi-only-costa">${shore}</div>
    <div class="fi-only-barco">${boat}</div>
    <h4>Condiciones del mar</h4>${cond}
    <h4>Avisos oficiales</h4>${avisos}
    <h4>Fuentes oficiales</h4>
    <ul class="fi-links">
      <li>${a('AEMET · Predicción marítima (costera y alta mar)', AEMET_MAR)}</li>
      ${area ? `<li>${costaLink}</li>` : ''}
      ${regLinks}
      ${FISH_STATE.map(([l, u]) => `<li>${a(l, u)}</li>`).join('')}
    </ul>
    <details class="fi-more"><summary>${r ? 'Normativa de las demás comunidades autónomas' : 'Normativa por comunidad autónoma'}</summary><ul class="fi-links">${others}</ul></details>
    <p class="fi-fine">MARCHECK no resume ni interpreta la normativa: enlaza a las fuentes oficiales. Comprueba siempre la versión vigente.</p>
  </section>`;
}
