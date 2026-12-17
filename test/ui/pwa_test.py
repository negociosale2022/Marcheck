import asyncio, json
from playwright.async_api import async_playwright
import sys
U=sys.argv[1] if len(sys.argv)>1 else 'http://localhost:8787/'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); errs=[]
        ctx=await b.new_context(viewport={'width':393,'height':852},is_mobile=True,has_touch=True,device_scale_factor=3)
        pg=await ctx.new_page(); pg.on('pageerror',lambda e: errs.append(str(e)))
        await pg.goto(U); await pg.wait_for_timeout(1500)
        print('1. Service worker activo:', await pg.evaluate("navigator.serviceWorker.ready.then(r=>r.active&&r.active.state)"))
        await pg.reload(); await pg.wait_for_timeout(1200)
        print('   Controla la página:', await pg.evaluate("!!navigator.serviceWorker.controller"))
        m=await pg.evaluate("fetch('/manifest.webmanifest').then(r=>r.json())")
        icons=await pg.evaluate("Promise.all(%s.map(i=>fetch(i.src).then(r=>i.sizes+' '+i.purpose+' '+r.status)))" % json.dumps(m['icons']))
        print('2. Manifiesto:', m['name'], '| display:', m['display'], '| start_url:', m['start_url'], '| iconos:', icons, '| accesos directos:', [s['name'] for s in m['shortcuts']])
        print('   Requisitos de instalación: nombre ✔, iconos 192 y 512 ✔' if any('192' in i for i in icons) and any('512' in i and 'maskable' in i for i in icons) else '   faltan iconos')
        print('   apple-touch-icon:', await pg.evaluate("fetch(document.querySelector('link[rel=apple-touch-icon]').href).then(r=>r.status)"))
        await pg.fill('#q','riazor'); await pg.wait_for_timeout(900); await pg.click('#results button[data-i="0"]'); await pg.wait_for_timeout(1500)
        name=await pg.inner_text('.p-head h2')
        await pg.go_back(); await pg.wait_for_timeout(300)
        # sin conexión
        await ctx.set_offline(True)
        await pg.reload(); await pg.wait_for_timeout(1500)
        print('3. Sin conexión: la app abre:', await pg.locator('#q').is_visible(), '| aviso «Sin conexión» visible:', await pg.locator('#offline').is_visible())
        await pg.fill('#q','riazor'); await pg.wait_for_timeout(900)
        nres=await pg.locator('#results button').count()
        if nres:
            await pg.click('#results button[data-i="0"]'); await pg.wait_for_timeout(1500)
            print('   Ficha guardada sin conexión:', await pg.inner_text('.p-head h2'), '| marca de copia guardada:', 'Sin conexión: es la última copia' in await pg.inner_text('#panel-body'))
        else: print('   búsqueda sin conexión: sin resultados guardados para esta consulta')
        await ctx.set_offline(False); await pg.wait_for_timeout(500)
        print('4. Vuelve la conexión, aviso oculto:', await pg.locator('#offline').is_hidden())
        print('Errores JS:', errs); await b.close()
asyncio.run(main())
