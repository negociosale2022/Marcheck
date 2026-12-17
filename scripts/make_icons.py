# Genera los iconos de la PWA dibujando el SVG de la marca con Chromium (antialiasing nativo).
import asyncio, sys
from playwright.async_api import async_playwright
OUT = sys.argv[1]
def svg(size, maskable=False, mono=False):
    pad = 0.18 if maskable else 0.0      # zona segura para iconos «maskable»
    r = 0 if maskable else size * 0.22
    s = size * (1 - 2 * pad) / 32; o = size * pad
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {size} {size}">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d5a99"/><stop offset="1" stop-color="#06345c"/></linearGradient></defs>
<rect width="{size}" height="{size}" rx="{r}" fill="url(#g)"/>
<g transform="translate({o},{o}) scale({s})" fill="none" stroke="#fff" stroke-linecap="round" stroke-width="2.6">
<path d="M5 15.5c3.7-4.4 7.3-4.4 11 0s7.3 4.4 11 0"/><path d="M5 21.5c3.7-4.4 7.3-4.4 11 0s7.3 4.4 11 0" opacity=".55"/>
<circle cx="23.5" cy="8.5" r="2.6" fill="#ffc53d" stroke="none"/></g></svg>'''
JOBS = [('icon-192.png', 192, False), ('icon-512.png', 512, False), ('maskable-512.png', 512, True), ('apple-touch-icon.png', 180, True), ('favicon-32.png', 32, False)]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for name, size, mask in JOBS:
            pg = await b.new_page(viewport={'width': size, 'height': size})
            await pg.set_content(f'<html><body style="margin:0;background:transparent">{svg(size, mask)}</body></html>')
            await pg.screenshot(path=f'{OUT}/{name}', omit_background=True, clip={'x': 0, 'y': 0, 'width': size, 'height': size})
            await pg.close()
        open(f'{OUT}/icon.svg', 'w').write(svg(512))
        await b.close()
asyncio.run(main())
