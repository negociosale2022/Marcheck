import asyncio
from playwright.async_api import async_playwright
async def run(label, down_kbps, rtt):
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':393,'height':852},is_mobile=True, service_workers='block')
        pg=await ctx.new_page(); cdp=await ctx.new_cdp_session(pg)
        await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions',{'offline':False,'latency':rtt,'downloadThroughput':down_kbps*1024/8,'uploadThroughput':down_kbps*1024/8})
        await pg.route('**/fonts.googleapis.com/**', lambda r: r.abort()); 
        t=asyncio.get_event_loop().time()
        await pg.goto('http://localhost:8787/', wait_until='commit')
        await pg.wait_for_selector('#q', state='visible'); t1=asyncio.get_event_loop().time()-t
        await pg.wait_for_selector('#mode-tab button'); t2=asyncio.get_event_loop().time()-t
        await pg.wait_for_selector('.fcard', timeout=60000); t3=asyncio.get_event_loop().time()-t
        size=await pg.evaluate("performance.getEntriesByType('resource').reduce((a,e)=>a+(e.transferSize||0),0)+performance.getEntriesByType('navigation')[0].transferSize")
        print(f'{label:28} buscador visible {t1:4.1f} s · app lista {t2:4.1f} s · lugares destacados {t3:4.1f} s · descargado {size/1024:.0f} KB')
        await b.close()
async def main():
    await run('3G lenta (400 kbit/s, 400 ms)', 400, 400)
    await run('3G (1,6 Mbit/s, 150 ms)', 1600, 150)
    await run('4G (9 Mbit/s, 60 ms)', 9000, 60)
asyncio.run(main())
