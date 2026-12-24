import sys
import time
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

def check(name, cond):
    results.append(('PASS' if cond else 'FAIL') + '  ' + name)

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_context(viewport={'width': 1280, 'height': 800}, locale='en-US').new_page()
    pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    pg.on('pageerror', lambda e: errors.append(str(e)))

    pg.goto(base + '/games'); pg.wait_for_timeout(800)
    check('22 stations in dive view', pg.locator('.station').count() == 22)
    check('5 zones', pg.locator('.zone').count() == 5)

    pg.click('.chip >> text=Memory'); pg.wait_for_timeout(200)
    check('kind filter in URL', 'group=memory' in pg.url)
    check('memory shows 7', pg.locator('.station').count() == 7)

    pg.click('.segmented button[aria-pressed] >> text=Solo'); pg.wait_for_timeout(200)
    check('mode filter in URL', 'mode=solo' in pg.url)
    check('memory + solo shows 6 (Snapshot has no solo)', pg.locator('.station').count() == 6)

    pg.fill('.search input', 'playing cards'); pg.wait_for_timeout(200)
    check('search narrows to Card Current', pg.locator('.station').count() == 1 and 'Card Current' in pg.locator('.station').inner_text())

    pg.fill('.search input', 'qqqq'); pg.wait_for_timeout(200)
    check('empty state shown', pg.locator('.lib-empty').count() == 1)
    pg.click('.lib-empty >> text=Clear filters'); pg.wait_for_timeout(200)
    check('clear restores all 22', pg.locator('.station').count() == 22 and '?' not in pg.url)

    pg.click('.view-toggle >> text=List'); pg.wait_for_timeout(200)
    check('list view in URL', 'view=list' in pg.url)
    check('list has 22 rows', pg.locator('.lib-table tbody tr').count() == 22)
    pg.reload(); pg.wait_for_timeout(600)
    check('list view survives reload', pg.locator('.lib-table').count() == 1)
    pg.locator('.lib-table tbody tr').nth(2).click(position={'x': 600, 'y': 20}); pg.wait_for_timeout(500)
    check('whole row opens detail', pg.url.endswith('/games/spin-floe'))

    check('detail title', pg.locator('h1').inner_text() == 'Spin Floe')
    check('a built game says it is ready to play', pg.locator('.detail-built .built-tag[data-built]').inner_text() == 'Ready to play')
    pg.goto(f'{base}/games/echo-count'); pg.wait_for_selector('.detail-built')
    check('a game not built yet says so, and what Play opens', 'Not built yet' in pg.locator('.detail-built').inner_text() and 'stand-in board' in pg.locator('.detail-built').inner_text())
    pg.go_back(); pg.wait_for_selector('h1:has-text("Spin Floe")')
    pg.locator('.line-next').scroll_into_view_if_needed()
    pg.click('.line-next')
    # The new page starts at the top as it arrives, not after the page animation (about 0.4 s) has played out scrolled down
    clicked = time.monotonic()
    while pg.evaluate('window.scrollY') >= 5 and time.monotonic() - clicked < 1.5:
        pg.wait_for_timeout(20)
    took = time.monotonic() - clicked
    check(f'detail starts at the top as it arrives ({took * 1000:.0f} ms)', took < 0.3)
    pg.wait_for_timeout(400)
    check('down the line goes to next game', pg.url.endswith('/games/cipher-sums'))
    pg.get_by_role('link', name='Play', exact=True).click(); pg.wait_for_url('**/play/**', timeout=5000)
    check('play goes to play placeholder', '/play/cipher-sums' in pg.url)

    pg.goto(base + '/games/snapshot'); pg.wait_for_timeout(500)
    check('unavailable mode marked', pg.locator('.way:not([data-on])').count() == 1)

    pg.goto(base + '/games/not-a-game'); pg.wait_for_timeout(500)
    check('unknown game shows 404', 'krill' in pg.locator('h1').inner_text())

    pg.goto(base + '/'); pg.wait_for_timeout(800)
    pg.click('.stratum >> nth=1'); pg.wait_for_timeout(500)
    check('home stratum links to filtered library', 'group=memory' in pg.url and pg.locator('.station').count() == 7)

    # Keyboard: tab reaches a station and Enter opens it
    pg.goto(base + '/games?group=logic'); pg.wait_for_timeout(500)
    pg.locator('.station').first.focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(400)
    check('Enter on station opens detail', pg.url.endswith('/games/star-siege'))

    # Indonesian copy
    pg.click('.lang-option[lang=id]'); pg.wait_for_timeout(200)
    check('detail translated', 'Cara bermain' in pg.locator('.detail-how h2').inner_text())

    m = b.new_context(viewport={'width': 390, 'height': 844}).new_page()
    m.on('pageerror', lambda e: errors.append(str(e)))
    for path in ['/', '/games', '/games?view=list', '/games/floe-gambit']:
        m.goto(base + path); m.wait_for_timeout(600)
        ow = m.evaluate('document.documentElement.scrollWidth > document.documentElement.clientWidth')
        check(f'no horizontal overflow on mobile {path}', not ow)
    b.close()

print('\n'.join(results))
print('console errors:', errors or 'none')
