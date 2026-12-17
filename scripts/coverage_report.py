#!/usr/bin/env python3
"""MARCHECK — informe de cobertura del catálogo (COBERTURA.txt). Uso: python3 -I scripts/coverage_report.py [raíz] > COBERTURA.txt"""
import json, sys, subprocess
from collections import Counter, defaultdict
R = (sys.argv[1] if len(sys.argv) > 1 else '.').rstrip('/')
bj = json.load(open(f'{R}/data/beaches.json'))
feat = json.load(open(f'{R}/data/catalog.json'))['places']
locs = json.load(open(f'{R}/data/localities.json'))['places']
A = feat + bj['places']; st = bj['stats']
ST = ('verificada', 'abierta', 'revisar'); LBL = {'verificada': 'verificadas', 'abierta': 'una sola fuente', 'revisar': 'por comprobar'}
def table(key, title, only=None):
    c = defaultdict(Counter)
    for x in A:
        k = x.get(key) or ''
        if only and not only(x): continue
        if k: c[k][x['status']] += 1
    w = max(len(k) for k in c) + 2
    out = [f'\n{title}', f"{'':{w}}{'total':>7}{'verif.':>8}{'1 fuente':>10}{'revisar':>9}"]
    for k in sorted(c, key=lambda k: -sum(c[k].values())):
        out.append(f'{k:{w}}{sum(c[k].values()):>7}{c[k]["verificada"]:>8}{c[k]["abierta"]:>10}{c[k]["revisar"]:>9}')
    return '\n'.join(out)
tot = Counter(x['status'] for x in A)
src = Counter('+'.join(s for s in x['src'] if s != 'marcheck') or 'solo MARCHECK' for x in A)
print(f"""MARCHECK · INFORME DE COBERTURA DEL CATÁLOGO (v1.5)
====================================================

IMPORTANTE: este catálogo NO contiene todas las playas y calas de España. Es la unión de las fuentes que se han podido
obtener y comprobar. Abajo se detalla qué falta y por qué. Ninguna playa se ha añadido a mano con coordenadas inventadas.

TOTALES
  Lugares en el catálogo:           {len(A)}
    · Verificados:                  {tot['verificada']}   (dos fuentes independientes coinciden, o listado oficial de AEMET con coordenada coherente)
    · Una sola fuente:              {tot['abierta']}   (solo IGN o solo OpenStreetMap; sin contradicciones, pero sin contrastar)
    · Por comprobar:                {tot['revisar']}   (datos oficiales incoherentes, nombre dudoso o coordenadas aproximadas sin respaldo)
  Lugares destacados (tarjetas):    {len(feat)}  ({st.get('destacados con respaldo', 0)} con respaldo en las fuentes, {st.get('destacados sin respaldo', 0)} sin él → «por comprobar»)
  Localidades costeras (INE):       {len(locs)}  (para buscar por zona: «Punta Jandía», «Esquinzo», «Benijo»…)

FUENTES Y CONDICIONES DE USO
  · IGN, Nomenclátor Geográfico Básico de España (NGBE), fenómeno «Playa» (código 6.2.2), API OGC api-features.ign.es.
    Licencia CC BY 4.0 (hay que citar al IGN). {st['IGN filas leídas']} filas leídas, {st['IGN lugares (identificadores únicos)']} identificadores distintos.
  · AEMET, listado oficial de playas con predicción (Playas_codigos.csv): {st['AEMET filas']} playas. Uso libre citando a AEMET.
  · OpenStreetMap (natural=beach con nombre), copia de un extracto publicado en GitHub: {st['OSM lugares']} lugares costeros.
    Licencia ODbL (hay que citar «© colaboradores de OpenStreetMap»).
  · Límites municipales del IGN (paquete es-atlas, CC BY 4.0) para asignar y comprobar el municipio de cada coordenada.
  · INE: municipios, provincias, comunidades, islas, marca de municipio costero y nomenclátor de entidades de población.
  · Nombres alternativos documentados (alias_documentados.csv): {st.get('alias documentados', 0)}.
  Las fuentes de las comunidades autónomas y los ayuntamientos NO se han podido descargar desde este entorno (sus servidores no
  están permitidos); ver «Lo que falta».

COMBINACIÓN DE FUENTES POR LUGAR""")
for k, v in src.most_common(): print(f'  {k:<22}{v:>6}')
print(f"""
DUPLICADOS ELIMINADOS
  Registros unidos en un mismo lugar:      {st['duplicados unidos']}
    · dentro del propio IGN (mismo lugar con dos nombres o puntos repetidos): {st.get('duplicados dentro de IGN', 0)}
    · dentro de OpenStreetMap:              {st.get('duplicados dentro de OSM', 0)}
    · el resto: el mismo lugar en dos o tres fuentes (IGN, AEMET, OSM).
  Regla: mismo nombre «núcleo» (sin «playa/praia/platja/hondartza», artículos…) y a ≤ 1 km (≤ 2 km con el nombre idéntico;
  ≤ 2,5 km si una fuente es AEMET). Los nombres compuestos de AEMET («Butihondo y El Matorral») no absorben playas distintas.
  Descartados por estar fuera de España o en municipios de interior: {st.get('descartados: fuera de España o sin municipio a menos de 3 km', 0) + st.get('descartados: municipio de interior (INE)', 0)}""")
print(table('ccaa', 'POR COMUNIDAD / CIUDAD AUTÓNOMA'))
print(table('prov', 'POR PROVINCIA'))
print(table('island', 'POR ISLA'))
print("""
LO QUE FALTA O NO SE HA PODIDO VERIFICAR
  · El IGN declara 2.730 coincidencias para «Playa» en toda España, pero esa cifra cuenta varias veces los lugares con más de un
    nombre oficial (p. ej. castellano y euskera): en el País Vasco declara 91 y devuelve 49 lugares distintos. Se han obtenido
    2.502 identificadores distintos. No se ha podido comprobar si falta alguno más.
  · El IGN no incluye todas las calas pequeñas. Ejemplos comprobados que no están en el IGN ni en el extracto de OSM:
    Cala Montjoi (Roses), Cala Estreta (Palamós), la playa de Aiguablava (Begur; sí está la localidad). Mónsul (Níjar) solo está
    como lugar destacado con coordenadas de MARCHECK, por eso aparece «por comprobar».
  · No se han integrado los catálogos de las comunidades autónomas ni el inventario del Ministerio (MITECO): sus servidores no
    son accesibles desde este entorno de trabajo.
  · «Una sola fuente» significa que el lugar existe en el IGN o en OSM, pero no se ha cruzado con otra fuente.
  · Las localidades del INE solo sirven para buscar por zona: no tienen ficha propia ni datos del mar.

PRUEBAS DE BÚSQUEDA (catálogo real; ✔ = municipio correcto, ✘ = no encontrada o municipio distinto)""")
print(subprocess.run(['node', f'{R}/scripts/search-report.mjs', f'{R}/data/sources/pruebas_busqueda.json'], capture_output=True, text=True).stdout)
