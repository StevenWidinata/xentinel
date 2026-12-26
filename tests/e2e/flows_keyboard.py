import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

def check(name, cond):
    results.append(('PASS' if cond else 'FAIL') + '  ' + name)

def active(pg):
    return pg.evaluate("(() => { const a = document.activeElement; return (a.id ? '#' + a.id + ' ' : '') + a.tagName + ' ' + (a.textContent || '').trim().slice(0, 40) })()")

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}, locale='en-US')
    ctx.add_init_script("localStorage.setItem('xentinel-settings', JSON.stringify({state: {muted: true}, version: 1}))")
    pg = ctx.new_page()
    pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    pg.on('pageerror', lambda e: errors.append(str(e)))

    pg.goto(base + '/games?group=spatial'); pg.wait_for_timeout(800)
    # Polled with evaluate: wait_for_function's string runs through eval, which the site's CSP blocks
    titled = False
    for _ in range(50):
        if pg.evaluate('document.title') == 'Games, Xentinel':
            titled = True
            break
        pg.wait_for_timeout(100)
    check('library has a page title', titled)
    # Tab until the first station
    for _ in range(30):
        pg.keyboard.press('Tab')
        if pg.evaluate("document.activeElement.classList.contains('station')"):
            break
    check('keyboard reaches a game in the dive view', pg.evaluate("document.activeElement.classList.contains('station')"))
    pg.keyboard.press('Enter'); pg.wait_for_timeout(700)
    check('Enter opens the game', pg.url.endswith('/games/three-views'))
    check('detail title set', pg.title() == 'Three Views, Xentinel')
    check('focus moves to the new page', active(pg).startswith('#main'))
    pg.keyboard.press('Tab')
    check('next Tab is the first link on the page', 'All games' in active(pg))

    pg.goto(base + '/play/three-views?mode=solo'); pg.wait_for_timeout(700)
    pg.focus('.setup-actions .btn-primary'); pg.keyboard.press('Enter'); pg.wait_for_timeout(400)
    check('how to play focuses Next', active(pg).endswith('Next'))
    pg.keyboard.press('Enter'); pg.keyboard.press('Enter'); pg.keyboard.press('Enter'); pg.wait_for_timeout(200)
    check('countdown announced', pg.locator('.countdown[role=status]').count() == 1)
    pg.wait_for_timeout(3200)
    check('play focuses the game heading', active(pg).startswith('H1 Three Views'))
    pg.keyboard.press('Tab')
    check('Tab from heading reaches help button', 'BUTTON' in active(pg))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    check('Escape opens pause with Resume focused', active(pg).endswith('Resume'))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    check('Escape again resumes', pg.locator('dialog[open]').count() == 0)

    # Page transition happens and leaves one main
    pg.goto(base + '/'); pg.wait_for_timeout(600)
    pg.click('.hero-actions >> text=Pick a game'); pg.wait_for_timeout(800)
    check('navigation leaves exactly one main', pg.locator('main').count() == 1)

    # Reduced motion: entrance finishes instantly, nothing is left invisible
    r = b.new_context(viewport={'width': 1280, 'height': 800}, reduced_motion='reduce').new_page()
    # Read as soon as Pip is on the page: a fade would still be well short of full
    r.goto(base + '/'); r.wait_for_selector('.pip-host-pip'); r.wait_for_timeout(50)
    op = r.evaluate("getComputedStyle(document.querySelector('.pip-host-pip')).opacity")
    check('reduced motion shows Pip immediately', op == '1')
    op = r.evaluate("getComputedStyle(document.querySelector('.pip-host-bubble')).opacity")
    check('reduced motion shows the bubble immediately', op == '1')
    line = r.locator('.pip-host-bubble .speech-line span').first.inner_text()
    check('reduced motion shows the whole line at once', len(line) > 10)
    b.close()

print('\n'.join(results))
print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
