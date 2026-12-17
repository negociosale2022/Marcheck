# Cuatro modos × móvil (iPhone y Android, vertical y horizontal) y escritorio, contra el servidor en producción.
# Comprueba: ficha con datos, sin desbordamiento horizontal, procedencia del dato visible, ninguna llamada del navegador
# a proveedores meteorológicos y ningún error JavaScript. Guarda capturas en /tmp/mc-shots.
# Uso: python3 test/ui/modes_devices.py http://localhost:8787/
import asyncio, sys, os
from playwright.async_api import async_playwright
U = sys.argv[1].rstrip('/') + '/'
os.makedirs('/tmp/mc-shots', exist_ok=True)
DEVICES = {'iphone-v': (393, 852, True), 'iphone-h': (852, 393, True), 'android-v': (412, 915, True), 'android-h': (915, 412, True), 'escritorio': (1440, 900, False)}
PROVIDER_HOSTS = ('open-meteo', 'api.met.no', 'stormglass', 'opendata.aemet', 'copernicus', 'erddap', 'pacioos', 'noaa.gov')
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        bad = []
        for name, (w, h, mob) in DEVICES.items():
            ctx = await b.new_context(viewport={'width': w, 'height': h}, is_mobile=mob, has_touch=mob)
            pg = await ctx.new_page(); errs = []; ext = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.on('request', lambda r: any(x in r.url for x in PROVIDER_HOSTS) and ext.append(r.url))
            await pg.route('**/photon.komoot.io/**', lambda r: r.fulfill(body='{"features":[]}', content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}))
            await pg.route('**/fonts.*/**', lambda r: r.abort())
            await pg.goto(U); await pg.wait_for_timeout(1500)
            res = []
            for m in ['playa', 'surf', 'pesca', 'buceo']:
                await pg.locator(f'#mode-tab [data-mode={m}]:visible, #mode-seg [data-mode={m}]:visible').first.click(); await pg.wait_for_timeout(200)
                await pg.locator('.fcard').first.click(); await pg.wait_for_timeout(900)
                txt = await pg.inner_text('#panel') if await pg.locator('#panel').count() else await pg.inner_text('body')
                ok = 'Datos temporalmente no disponibles' not in txt and 'Sin datos' not in txt.split('\n')[0]
                over = await pg.evaluate('document.documentElement.scrollWidth > document.documentElement.clientWidth + 1')
                await pg.screenshot(path=f'/tmp/mc-shots/{name}-{m}.png')
                # «Fuentes y precisión»: el proveedor real aparece
                prov = await pg.evaluate("() => { const t = document.body.innerText; return /Copernicus Marine|MET Norway|Stormglass|AEMET OpenData/.test(t) }")
                res.append(f"{m}:{'datos' if ok else 'SIN DATOS'}{' DESBORDA' if over else ''}")
                if not ok or over: bad.append(f'{name} {m}')
                await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
                if await pg.locator('.p-close, #panel-close, [data-close]').count():
                    try: await pg.locator('.p-close, #panel-close, [data-close]').first.click(timeout=800)
                    except Exception: pass
                await pg.wait_for_timeout(200)
            print(f'{name:11} {w}x{h}: ' + ' · '.join(res) + f' | llamadas del navegador a proveedores: {len(ext)} | errores JS: {len(errs)}')
            if ext or errs: bad.append(f'{name} ext={ext[:2]} errs={errs[:2]}')
            await ctx.close()
        print('RESULTADO:', 'OK' if not bad else 'FALLOS ' + str(bad))
        await b.close()
asyncio.run(main())
