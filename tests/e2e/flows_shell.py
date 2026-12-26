import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

def check(name, cond):
    results.append(('PASS' if cond else 'FAIL') + '  ' + name)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}, locale='en-US')
    pg = ctx.new_page()
    pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    pg.on('pageerror', lambda e: errors.append(str(e)))

    pg.goto(base + '/'); pg.wait_for_timeout(1500)
    check('home h1 present', pg.locator('h1').inner_text().startswith('Brain battles'))
    check('bar transparent over sky', pg.locator('.topbar[data-over-sky]').count() == 1)
    pg.click('text=Pick a game'); pg.wait_for_url('**/games')
    check('Pick a game goes to /games', pg.url.endswith('/games'))
    check('Games link marked current', pg.locator('.topnav-link[aria-current=page]').inner_text() == 'Games')
    check('bar solid on inner page', pg.locator('.topbar[data-over-sky]').count() == 0)

    pg.click('.lang-option[lang=id]'); pg.wait_for_timeout(200)
    check('switches to Indonesian', 'Permainan' in pg.locator('.topnav').inner_text())
    check('html lang=id', pg.evaluate('document.documentElement.lang') == 'id')
    pg.reload(); pg.wait_for_timeout(600)
    check('language persists after reload', 'Permainan' in pg.locator('.topnav').inner_text())
    pg.click('.lang-option[lang=en]')

    pg.goto(base + '/nowhere'); pg.wait_for_timeout(500)
    check('404 page', 'krill' in pg.locator('h1').inner_text())

    # Keyboard: skip link is first tab stop
    pg.goto(base + '/'); pg.wait_for_timeout(800)
    pg.keyboard.press('Tab')
    check('skip link first in tab order', pg.evaluate('document.activeElement.className') == 'skip-link')

    # Pip click
    # Pip as host: a poke gets a hop and a line in his bubble
    pg.wait_for_timeout(1800)
    pg.click('.pip-host-pip button')
    pg.wait_for_timeout(100)
    check('Pip hops when poked', pg.locator('.pip-host-pip svg[data-move=hop]').count() == 1)
    pg.wait_for_timeout(900)
    check('Pip answers a poke', 'Hi.' in pg.locator('.pip-host-bubble .speech-line').inner_text())
    # force: a person taps again mid-hop, Playwright would otherwise wait for him to land
    for _ in range(4):
        pg.click('.pip-host-pip button', force=True); pg.wait_for_timeout(120)
    check('fifth poke makes Pip slip', pg.locator('.pip-host-pip svg[data-move=slip]').count() == 1)

    # Warm-up sum: wrong, then right, then another
    pg.goto(base + '/'); pg.wait_for_timeout(1200)
    total = pg.evaluate("document.getElementById('warmup-sum').textContent.split('+').reduce((a, b) => a + Number(b), 0)")
    pg.fill('.warmup-input', str(total + 1)); pg.press('.warmup-input', 'Enter')
    # Pip's line types itself in: look until it is all there
    for _ in range(40):
        if str(total) in pg.locator('.pip-host-bubble .speech-line').inner_text(): break
        pg.wait_for_timeout(100)
    check('wrong answer is called out', pg.locator('.warmup[data-result=wrong]').count() == 1 and str(total) in pg.locator('.pip-host-bubble .speech-line').inner_text())
    pg.click('.warmup-go'); pg.wait_for_timeout(300)
    check('another sum gives a fresh box with focus', pg.evaluate("document.activeElement.className") == 'warmup-input')
    total = pg.evaluate("document.getElementById('warmup-sum').textContent.split('+').reduce((a, b) => a + Number(b), 0)")
    pg.fill('.warmup-input', str(total)); pg.press('.warmup-input', 'Enter'); pg.wait_for_timeout(300)
    check('right answer is accepted', pg.locator('.warmup[data-result=right]').count() == 1)
    check('Pip cheers a right answer', pg.locator('.pip-host-pip svg[data-pose=cheer]').count() == 1)
    pg.click('.warmup-go'); pg.wait_for_timeout(200)
    pg.press('.warmup-input', 'Enter'); pg.wait_for_timeout(200)
    check('empty answer is not marked wrong', pg.locator('.warmup[data-result]').count() == 0)
    check('result is announced to screen readers', pg.locator('.pip-host p[aria-live=polite]').inner_text() != '')

    # Mobile menu
    m = b.new_context(viewport={'width': 390, 'height': 844}).new_page()
    m.on('pageerror', lambda e: errors.append(str(e)))
    m.goto(base + '/games'); m.wait_for_timeout(600)
    m.click('.menu-toggle'); m.wait_for_timeout(300)
    check('menu opens', m.get_attribute('.menu-toggle', 'aria-expanded') == 'true')
    m.keyboard.press('Escape'); m.wait_for_timeout(300)
    check('Escape closes menu', m.get_attribute('.menu-toggle', 'aria-expanded') == 'false')
    m.click('.menu-toggle'); m.wait_for_timeout(300)
    m.click('.topnav-link >> text=Rooms'); m.wait_for_url('**/rooms'); m.wait_for_timeout(400)
    check('navigating closes menu', m.get_attribute('.menu-toggle', 'aria-expanded') == 'false' and m.url.endswith('/rooms'))
    ow = m.evaluate('document.documentElement.scrollWidth > document.documentElement.clientWidth')
    check('no horizontal overflow on mobile', not ow)

    # Reduced motion from the OS
    r = b.new_context(viewport={'width': 1280, 'height': 800}, reduced_motion='reduce').new_page()
    r.goto(base + '/'); r.wait_for_timeout(600)
    check('reduced motion applied', r.evaluate('document.documentElement.dataset.motion') == 'reduced')
    check('ocean still when reduced', r.locator('.ocean[data-alive]').count() == 0)

    # Indonesian browser defaults to Bahasa Indonesia
    i = b.new_context(locale='id-ID').new_page()
    i.goto(base + '/'); i.wait_for_timeout(600)
    check('id-ID browser starts in Indonesian', i.evaluate('document.documentElement.lang') == 'id')
    b.close()

print('\n'.join(results))
print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
