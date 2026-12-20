# Navegador real (Chromium) contra el servidor en producción, simulando lo que veía el usuario en Render:
# 1) la API devuelve la página HTML «502 Bad Gateway» de Render (instancia reiniciándose);
# 2) después vuelve a responder. Comprueba que la web explica el problema, reintenta sola y acaba mostrando los datos,
#    sin errores de JavaScript. Uso: python3 test/ui/render502.py http://localhost:8787/
import asyncio, sys
from playwright.async_api import async_playwright
U = sys.argv[1].rstrip('/') + '/'
HTML502 = '<!DOCTYPE html><html><head><title>502</title></head><body><h1>Bad Gateway</h1>This service is currently unavailable.</body></html>'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 393, 'height': 852}, is_mobile=True, has_touch=True, service_workers='block')
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.route('**/fonts.*/**', lambda r: r.abort())
        await pg.route('**/photon.komoot.io/**', lambda r: r.fulfill(body='{"features":[]}', content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}))
        down = {'on': True}
        async def api(route):
            if down['on']: return await route.fulfill(status=502, body=HTML502, content_type='text/html')
            await route.continue_()
        await pg.route('**/api/**', api)
        await pg.goto(U); await pg.wait_for_timeout(1500)
        home = await pg.inner_text('#home-status'); feat = await pg.inner_text('#featured')
        print('PORTADA con 502:', home[:160], '|', feat[:140].replace('\n', ' '))
        ok1 = 'HTTP 502' in home and 'Reintentando' in home and 'No hay lugares destacados en esta zona' not in feat
        await pg.fill('#q', 'cofete'); await pg.wait_for_timeout(1200)
        down['on'] = False   # el servidor vuelve
        await pg.wait_for_timeout(21500)  # reintento automático de la portada (20 s)
        n = await pg.locator('.fcard').count()
        print('PORTADA al volver el servidor:', n, 'tarjetas |', (await pg.inner_text('#home-status'))[:120])
        down['on'] = True
        await pg.locator('.fcard').first.click(); await pg.wait_for_timeout(1500)
        t = await pg.inner_text('#panel-body'); print('FICHA con 502:', t[:200].replace('\n', ' | '))
        ok2 = 'HTTP 502' in t and 'automáticamente' in t
        down['on'] = False
        await pg.wait_for_timeout(12000)  # primer reintento de la ficha (10 s)
        t2 = await pg.inner_text('#panel-body'); print('FICHA al volver:', t2[:160].replace('\n', ' | '))
        ok3 = 'Sin datos' not in t2.split('\n')[0] and 'HTTP 502' not in t2
        print('errores JS:', errs)
        print('RESULTADO:', 'OK' if ok1 and n > 0 and ok2 and ok3 and not errs else f'FALLO ok1={ok1} tarjetas={n} ok2={ok2} ok3={ok3}')
        await b.close()
asyncio.run(main())
