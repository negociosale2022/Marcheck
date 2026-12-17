# Auditoría de la versión pública: recorre todas las funciones y registra cada petición, su respuesta y los errores JS.
import asyncio, sys, json, collections
from playwright.async_api import async_playwright
U = sys.argv[1]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 393, 'height': 852}, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        errs, cons, reqs, bad, ext = [], [], collections.Counter(), [], collections.Counter()
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: m.type in ('error', 'warning') and cons.append(m.text))
        def on_resp(r):
            u = r.url
            if u.startswith(U.rstrip('/')):
                path = u[len(U.rstrip('/')):].split('?')[0]
                reqs[path if not path.startswith('/api/beach/') else '/api/beach/:id'] += 1
                if r.status >= 400: bad.append(f'{r.status} {path}')
            else: ext[u.split('/')[2]] += 1
        pg.on('response', on_resp)
        pg.on('requestfailed', lambda r: (r.url.startswith(U.rstrip('/')) and bad.append(f'FALLO {r.url}')))
        await pg.route('**/photon.komoot.io/**', lambda r: r.fulfill(body='{"features":[]}', content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}))
        await pg.route('**/fonts.*/**', lambda r: r.abort())
        out = []
        await pg.goto(U); await pg.wait_for_timeout(2500)
        out.append(f"Banner de demostración visible: {await pg.locator('#demo-banner').is_visible()}")
        out.append(f"Tarjetas destacadas: {await pg.locator('.fcard').count()}")
        for m in ['playa', 'surf', 'pesca', 'buceo']:
            await pg.locator(f'#mode-tab [data-mode={m}]').click(); await pg.wait_for_timeout(300)
            out.append(f"Modalidad {m}: 1.ª tarjeta → {(await pg.inner_text('.fcard')).splitlines()[2] if await pg.locator('.fcard').count() else 'SIN TARJETAS'}")
        tests = [('cofete', 'Pájara'), ('la turbia', 'Pájara'), ('riazor', 'Coruña'), ('es trenc', 'Campos'), ('bolonia', 'Tarifa'), ('benijo', 'Santa Cruz'), ('playa del silencio', 'Cudillero'), ('punta jandia', 'Localidad'), ('las canteras', 'Palmas')]
        for q, exp in tests:
            await pg.fill('#q', q); await pg.wait_for_timeout(800)
            items = await pg.eval_on_selector_all('#results li', 'els=>els.map(e=>e.innerText.replace(/\\n/g," · "))')
            hit = any(exp in i for i in items)
            out.append(f"Búsqueda «{q}»: {'✔' if hit else '✘'} {items[1] if len(items) > 1 else items[:1]}")
        # ficha completa en las cuatro modalidades
        await pg.fill('#q', 'cofete'); await pg.wait_for_timeout(800); await pg.click('#results button[data-i="0"]'); await pg.wait_for_timeout(1500)
        for m in ['playa', 'surf', 'pesca', 'buceo']:
            await pg.locator(f'#mode-tab [data-mode={m}]').click(); await pg.wait_for_timeout(500)
            hero = (await pg.inner_text('.sea-hero')).replace('\n', ' | ')
            out.append(f"Ficha Cofete [{m}]: {hero}")
        tiles = (await pg.inner_text('.tiles')).replace('\n', ' ')
        out.append(f"Cifras: {tiles[:200]}")
        secs = await pg.eval_on_selector_all('.acc', 'e=>e.map(x=>x.dataset.sec)')
        okacc = 0
        for s in secs:
            await pg.locator(f'.acc[data-sec={s}] .acc-head').click(); await pg.wait_for_timeout(350)
            okacc += await pg.locator(f'.acc[data-sec={s}]').evaluate('e=>e.classList.contains("open") && e.querySelector(".acc-body").getBoundingClientRect().height>20')
        out.append(f"Apartados que se abren: {okacc}/{len(secs)}")
        out.append('Avisos en la ficha: ' + (await pg.inner_text('.acc[data-sec=avisos] .acc-in'))[:300].replace('\n', ' | '))
        out.append('Mareas: ' + (await pg.inner_text('.acc[data-sec=marea] .acc-in'))[:160].replace('\n', ' | '))
        await pg.locator('#close').click(); await pg.wait_for_timeout(300)
        # localidad → zona
        await pg.fill('#q', 'punta jandia'); await pg.wait_for_timeout(800)
        await pg.click('#results li:has-text("Localidad") button'); await pg.wait_for_timeout(1200)
        out.append('Zona Punta Jandía: ' + (await pg.inner_text('#panel-body'))[:200].replace('\n', ' | '))
        await pg.click('#town-sea'); await pg.wait_for_timeout(1500)
        out.append('Mar cerca de Punta Jandía: ' + (await pg.inner_text('.sea-hero'))[:120].replace('\n', ' | '))
        await pg.locator('#close').click(); await pg.wait_for_timeout(300)
        # ¿No encuentras tu playa? → coordenadas
        await pg.fill('#q', ''); await pg.click('#nf-open'); await pg.wait_for_timeout(600)
        await pg.fill('#nf-coord-q', '36.0123, -5.6077'); await pg.click('#nf-coord-go') if await pg.locator('#nf-coord-go').count() else await pg.press('#nf-coord-q', 'Enter')
        await pg.wait_for_timeout(1500)
        out.append('Coordenadas 36.0123,-5.6077: ' + (await pg.inner_text('#panel-body'))[:160].replace('\n', ' | '))
        # PWA
        sw = await pg.evaluate("navigator.serviceWorker.ready.then(r=>r.active&&r.active.state)")
        out.append(f'Service worker: {sw}')
        for f in ['/manifest.webmanifest', '/sw.js', '/robots.txt', '/sitemap.xml', '/favicon.ico', '/no-existe.js', '/api/no-existe']:
            st = await pg.evaluate(f"fetch('{f}').then(r=>r.status+' '+(r.headers.get('content-type')||''))")
            out.append(f'GET {f} → {st}')
        print('\n'.join(out))
        print('\nPeticiones a la web:', dict(reqs))
        print('Hosts externos:', dict(ext))
        print('Respuestas con error (≥400):', bad)
        print('Errores JavaScript:', errs)
        print('Consola (errores/avisos):', cons[:10])
        await b.close()
asyncio.run(main())
