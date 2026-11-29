"""Lab vitals for a few routes: mobile viewport, 4x CPU slowdown, ~slow 4G network.
One cold load per route, so treat numbers as a lab sample, not field data."""
import sys, json
from playwright.sync_api import sync_playwright

base = sys.argv[1]
routes = sys.argv[2].split(',') if len(sys.argv) > 2 else ['/', '/games', '/games/spin-floe', '/settings', '/play/spin-floe', '/rooms']

OBS = """
window.__v = {lcp: 0, cls: 0, lcpEl: ''};
new PerformanceObserver(l => { for (const e of l.getEntries()) { window.__v.lcp = e.startTime; window.__v.lcpEl = e.element ? e.element.tagName + '.' + (e.element.className && e.element.className.baseVal === undefined ? e.element.className : '') : ''; } }).observe({type: 'largest-contentful-paint', buffered: true});
new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__v.cls += e.value; }).observe({type: 'layout-shift', buffered: true});
"""

with sync_playwright() as p:
    b = p.chromium.launch()
    out = []
    for r in routes:
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        ctx.add_init_script(OBS)
        pg = ctx.new_page()
        cdp = ctx.new_cdp_session(pg)
        cdp.send('Network.enable')
        cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': 150, 'downloadThroughput': 1.6e6 / 8, 'uploadThroughput': 750e3 / 8})
        cdp.send('Emulation.setCPUThrottlingRate', {'rate': 4})
        sizes = []
        pg.on('response', lambda res: sizes.append(res))
        pg.goto(base + r, wait_until='load')
        pg.wait_for_timeout(2500)
        v = pg.evaluate('window.__v')
        transfer = pg.evaluate("performance.getEntriesByType('resource').reduce((n, e) => n + e.transferSize, 0) + performance.getEntriesByType('navigation')[0].transferSize")
        js = pg.evaluate("performance.getEntriesByType('resource').filter(e => e.name.endsWith('.js')).reduce((n, e) => n + e.transferSize, 0)")
        out.append({'route': r, 'lcp_ms': round(v['lcp']), 'lcp_el': v['lcpEl'], 'cls': round(v['cls'], 3), 'transfer_kb': round(transfer / 1024), 'js_kb': round(js / 1024)})
        ctx.close()
    b.close()
print(json.dumps(out, indent=1))
