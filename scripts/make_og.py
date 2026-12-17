# Genera public/og-image.png (1200×630), la imagen que muestran Google, WhatsApp y las redes al compartir MARCHECK.
import asyncio, sys
from playwright.async_api import async_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else 'public/og-image.png'
HTML = '''<html><body style="margin:0;width:1200px;height:630px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:linear-gradient(160deg,#0d5a99,#06345c);color:#fff;position:relative;overflow:hidden">
<svg width="1200" height="630" style="position:absolute;inset:0" viewBox="0 0 1200 630"><g fill="none" stroke="#fff" stroke-linecap="round">
<path d="M-20 470c100-70 200-70 300 0s200 70 300 0 200-70 300 0 200 70 300 0" stroke-width="18" opacity=".18"/>
<path d="M-20 540c100-70 200-70 300 0s200 70 300 0 200-70 300 0 200 70 300 0" stroke-width="18" opacity=".1"/></g>
<circle cx="1040" cy="130" r="58" fill="#ffc53d"/></svg>
<div style="position:absolute;left:80px;top:90px;right:80px">
<div style="display:flex;align-items:center;gap:22px;font-size:64px;font-weight:800;letter-spacing:.02em">
<svg width="86" height="86" viewBox="0 0 32 32" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"><path d="M3 15c4-5 9-5 13 0s9 5 13 0"/><path d="M3 22c4-5 9-5 13 0s9 5 13 0" opacity=".55"/></svg>MARCHECK</div>
<div style="font-size:60px;font-weight:800;line-height:1.08;margin-top:34px">¿Cómo está el mar hoy?</div>
<div style="font-size:32px;opacity:.92;margin-top:20px;max-width:900px;line-height:1.3">Olas, viento, agua, mareas y avisos oficiales en más de 5.000 playas de España</div>
<div style="display:flex;gap:14px;margin-top:34px;font-size:26px;font-weight:700">
<span style="background:#fff;color:#0a4a7f;border-radius:999px;padding:10px 22px">Playa</span><span style="background:#fff;color:#0a4a7f;border-radius:999px;padding:10px 22px">Surf</span><span style="background:#fff;color:#0a4a7f;border-radius:999px;padding:10px 22px">Pesca</span><span style="background:#fff;color:#0a4a7f;border-radius:999px;padding:10px 22px">Buceo</span></div>
</div></body></html>'''
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 1200, 'height': 630})
        await pg.set_content(HTML); await pg.screenshot(path=OUT); await b.close()
asyncio.run(main())
