"""Hidden Floes, played for real: solo, and a room of two phones.

The test reads the floes off the grid while they show, then rebuilds them: exactly, with a
near miss and a stray, with strays only, and not at all, then lets the clock run out.

The room part needs a build with Supabase keys (or VITE_ROOMS_LOCAL=1).

    VITE_ROOMS_LOCAL=1 npx vite build && npx vite preview --port 4179
    python tests/e2e/flows_hidden_floes.py http://localhost:4179
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []
# The grid's side: 8 on shallow, 10 on mid, 12 on deep. Set before each part
SIZE = 10

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['hidden-floes']));
"""
ICE = "() => [...document.querySelectorAll('.hf-grid .hf-cell')].map((e, i) => e.getAttribute('data-mark') === 'ice' ? i : -1).filter(i => i >= 0)"


def check(name, cond):
    results.append(('PASS' if cond else 'FAIL') + '  ' + name)
    print(results[-1], flush=True)


def open_page(ctx):
    pg = ctx.new_page()
    pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    pg.on('pageerror', lambda e: errors.append(str(e)))
    return pg


def eventually(pg, fn, timeout=6000):
    waited = 0
    while waited <= timeout:
        try:
            if fn():
                return True
        except Exception:
            pass
        pg.wait_for_timeout(100)
        waited += 100
    return False


def score(pg):
    return int(pg.locator('.score-value').first.inner_text().replace('−', '-'))


def pip(pg):
    return pg.locator('.ice-host .speech-line, .room-pip .speech-line').first.text_content() or ''


def seat(pg, who):
    return int(pg.locator('.room-scores .seat', has_text=who).locator('.seat-score').inner_text().split()[0].replace('−', '-'))


def result(pg):
    return pg.locator('.ice-result').inner_text() if pg.locator('.ice-result').count() else ''


def around(c):
    r, k = divmod(c, SIZE)
    return [(r + dr) * SIZE + k + dk for dr in (-1, 0, 1) for dk in (-1, 0, 1) if (dr or dk) and 0 <= r + dr < SIZE and 0 <= k + dk < SIZE]


def sides(c):
    r, k = divmod(c, SIZE)
    return [(r + dr) * SIZE + k + dk for dr, dk in ((-1, 0), (0, 1), (1, 0), (0, -1)) if 0 <= r + dr < SIZE and 0 <= k + dk < SIZE]


def strays(cells, n):
    """Cells nowhere near a floe: they can only count as wrong"""
    near = set(cells) | {a for c in cells for a in around(c)}
    return [c for c in range(SIZE * SIZE) if c not in near][:n]


def floes(pg):
    """Reads the floes while they show, then waits for them to sink"""
    pg.wait_for_selector('.hf-board[data-phase=look]')
    eventually(pg, lambda: len(pg.evaluate(ICE)) > 0, 3000)
    cells = pg.evaluate(ICE)
    pg.wait_for_selector('.hf-board[data-phase=rebuild]', timeout=15000)
    return cells


def fill(pg, cells):
    btns = pg.locator('button.hf-cell')
    for c in cells:
        btns.nth(c).click()


def done(pg):
    pg.get_by_role('button', name='Done', exact=True).click()


def next_round(pg):
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US')
    ctx.add_init_script(INIT)
    ctx.set_default_timeout(8000)

    # ---------- Setup ----------
    pg = open_page(ctx)
    pg.goto(base + '/play/hidden-floes?depth=mid')
    way = pg.get_by_role('group', name='Way to play', exact=True)
    check('only solo and a room are offered', eventually(pg, lambda: way.locator('input[type=radio]').count() == 2))
    clock = pg.get_by_role('group', name='Seconds to rebuild', exact=True)
    check('setup offers 20, 30 or 45 seconds, 30 by default', clock.locator('input[type=radio]').count() == 3 and clock.locator('input[value="30"]').is_checked())
    check('the setup says depth sets the floes', 'Depth sets the grid' in clock.inner_text())
    rounds = pg.get_by_role('group', name='Rounds', exact=True)
    check('5, 8 or 10 rounds, 10 by default', rounds.locator('input[type=radio]').count() == 3 and rounds.locator('input[value="10"]').is_checked())
    clock.locator('label', has_text='20').click()
    rounds.locator('label', has_text='5').click()
    check('the clock goes in the link', eventually(pg, lambda: 'time=20' in pg.url))
    pg.click('button:has-text("Start")')

    # ---------- Round 1: look, with a pause in it, then a perfect grid ----------
    pg.wait_for_selector('.hf-board[data-phase=look]')
    started = pg.evaluate('performance.now()')
    check('Pip gives the floes and the time to look', '3 floes, 6 seconds' in pip(pg))
    check('mid has a 10 by 10 grid, nothing to tap yet', pg.locator('.hf-grid .hf-cell').count() == 100 and pg.locator('button.hf-cell').count() == 0)
    cells = pg.evaluate(ICE)
    check('mid shows 8 cells of ice', len(cells) == 8)
    check('a bar drains for the time left to look', pg.locator('.hf-look-bar').count() == 1)
    pg.wait_for_timeout(1000)
    pg.keyboard.press('p')
    check('pausing hides the floes', eventually(pg, lambda: pg.locator('.hf-hidden').count() == 1 and pg.locator('.hf-grid').count() == 0))
    pg.wait_for_timeout(2500)
    pg.click('button:has-text("Resume")')
    check('resuming shows the same floes', eventually(pg, lambda: pg.evaluate(ICE) == cells))
    pg.wait_for_selector('.hf-board[data-phase=rebuild]', timeout=15000)
    took = pg.evaluate('performance.now()') - started
    check(f'the floes show for 6 s, the pause not counted ({took / 1000:.1f} s with a 2.5 s pause)', 8300 <= took <= 10300)

    btns = pg.locator('button.hf-cell')
    check('the floes sank: 100 empty cells to tap', btns.count() == 100 and pg.locator('button.hf-cell[aria-pressed=true]').count() == 0)
    check('Done and Clear wait for a cell', pg.get_by_role('button', name='Done', exact=True).is_disabled() and pg.get_by_role('button', name='Clear', exact=True).is_disabled())
    check('the rebuild clock runs', pg.locator('.ice-clock').count() == 1)
    check('Pip says to put the ice back', 'Put the ice back' in pip(pg))
    check('the grid takes one tab stop', pg.locator('button.hf-cell[tabindex="0"]').count() == 1)
    btns.nth(0).focus()
    pg.keyboard.press('ArrowRight')
    pg.keyboard.press('ArrowDown')
    pg.keyboard.press('Space')
    check('arrow keys move through the grid and Space fills a cell', btns.nth(11).get_attribute('aria-pressed') == 'true' and pg.evaluate("document.activeElement.getAttribute('aria-label')") == 'Row 2, column 2')
    check('the panel counts one cell', '1 cell filled' in pg.locator('.hf-hint').inner_text())
    pg.keyboard.press('Enter')
    check('Enter clears it again', btns.nth(11).get_attribute('aria-pressed') == 'false')
    fill(pg, strays(cells, 2))
    pg.get_by_role('button', name='Clear', exact=True).click()
    check('Clear empties the grid', pg.locator('button.hf-cell[aria-pressed=true]').count() == 0)
    fill(pg, cells)
    check('the panel counts the cells', '8 cells filled' in pg.locator('.hf-hint').inner_text())
    done(pg)
    check('a perfect grid scores 2 a cell and 5 more', eventually(pg, lambda: 'Every floe back in place, +21' in result(pg)) and score(pg) == 21)
    check('every floe cell is marked exact', pg.locator('.hf-cell[data-mark=exact]').count() == 8 + 1)
    check('a key explains the marks', pg.locator('.hf-legend li').count() == 4)
    check('Pip cheers', 'Every floe, exactly.' in pip(pg))
    next_round(pg)

    # ---------- Round 2: one cell a step off, one stray ----------
    cells = floes(pg)
    last = cells[-1]
    off = next(c for c in sides(last) if c not in cells)
    stray = strays(cells, 1)
    fill(pg, cells[:-1] + [off] + stray)
    done(pg)
    k = len(cells)
    check('a step off scores 1, a stray costs 1', eventually(pg, lambda: f'{k - 1} exact, 1 near, 1 wrong, +{2 * k - 2}' in result(pg)) and score(pg) == 21 + 2 * k - 2)
    check('the near miss is ringed, the cell it stood for outlined, the stray crossed',
          pg.locator('.hf-grid .hf-cell').nth(off).get_attribute('data-mark') == 'near'
          and pg.locator('.hf-grid .hf-cell').nth(last).get_attribute('data-mark') == 'stood'
          and pg.locator('.hf-grid .hf-cell').nth(stray[0]).get_attribute('data-mark') == 'wrong')
    check('Pip counts the exact cells', f'{k - 1} of {k} cells exact.' in pip(pg))
    before = score(pg)
    next_round(pg)

    # ---------- Round 3: strays only never pay ----------
    cells = floes(pg)
    fill(pg, strays(cells, 3))
    done(pg)
    check('strays only score nothing, never less', eventually(pg, lambda: '0 exact, 0 near, 3 wrong, +0' in result(pg)) and score(pg) == before)
    check('every floe cell shows as left empty', pg.locator('.hf-grid .hf-cell[data-mark=missed]').count() == len(cells))
    next_round(pg)

    # ---------- Round 4: the clock runs out with nothing filled ----------
    floes(pg)
    check('time with nothing filled counts nothing', eventually(pg, lambda: 'Time. Nothing filled' in result(pg), 23000) and score(pg) == before)
    check('Pip says time ran out', 'Time ran out' in pip(pg))
    next_round(pg)

    # ---------- Round 5: time up counts what was filled ----------
    cells = floes(pg)
    fill(pg, cells[:2])
    check('time up counts the cells filled in time', eventually(pg, lambda: '2 exact, 0 near, 0 wrong, +4' in result(pg), 23000) and score(pg) == before + 4)
    next_round(pg)
    check('results show', eventually(pg, lambda: pg.locator('#results-title').is_visible()))
    check('results name the setup', '20 s to rebuild' in pg.locator('.results-kicker').inner_text())
    best = pg.evaluate("JSON.parse(localStorage.getItem('xentinel-scores')).state.best")
    check('best is kept per setup', any(k2.startswith('hidden-floes') and '20' in k2 for k2 in best))

    # ---------- Room: two phones, on shallow's 8 by 8 grid ----------
    SIZE = 8
    host = open_page(ctx)
    host.goto(base + '/rooms?game=hidden-floes')
    host.get_by_role('group', name='Depth', exact=True).locator('label', has_text='Shallow').click()
    host.fill('#create-name', 'Ana')
    host.click('button:has-text("Open room")')
    host.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    code = re.search(r'room=([A-Z0-9]{6})', host.url).group(1)
    host.get_by_role('group', name='Seconds to rebuild', exact=True).locator('label', has_text='20').click()
    check('lobby shows the setup', eventually(host, lambda: '20 s to rebuild' in host.locator('.lobby-game').inner_text()))

    guest = open_page(ctx)
    guest.goto(f'{base}/rooms?join={code}')
    guest.fill('#join-name', 'Budi')
    guest.click('button:has-text("Join room")')
    guest.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    check('guest sees the setup', eventually(guest, lambda: '20 s to rebuild' in guest.locator('.lobby-game').inner_text()))
    check('guest cannot change it', guest.get_by_role('group', name='Seconds to rebuild', exact=True).count() == 0)
    eventually(host, lambda: host.locator('button:has-text("Start game")').is_enabled())
    host.click('button:has-text("Start game")')

    # Round 1: the guest puts one cell a step off, the host rebuilds it perfectly
    host.wait_for_selector('.hf-board[data-phase=look]', timeout=20000)
    guest.wait_for_selector('.hf-board[data-phase=look]', timeout=20000)
    check('no buzzer in a room where everyone rebuilds', host.locator('.buzzer').count() == 0 and guest.locator('.buzzer').count() == 0)
    check('every phone shows the same floes', eventually(guest, lambda: len(guest.evaluate(ICE)) == 5 and guest.evaluate(ICE) == host.evaluate(ICE)))
    cells = floes(guest)
    host.wait_for_selector('.hf-board[data-phase=rebuild]', timeout=5000)
    check('the floes sink on every phone at once', host.locator('button.hf-cell').count() == 64)
    last = cells[-1]
    off = next(c for c in sides(last) if c not in cells)
    fill(guest, cells[:-1] + [off])
    done(guest)
    check('guest waits after Done', eventually(guest, lambda: 'Your grid is in. Waiting for the others' in guest.locator('.ice-status').inner_text()))
    check('the guest sees how many have answered', eventually(guest, lambda: '1 of 2 answered' in guest.locator('.ice-status').inner_text()))
    check('a grid that went in can no longer change', guest.locator('button.hf-cell').count() == 0 and guest.locator('.hf-grid .hf-cell[data-mark=ice]').count() == 5)
    fill(host, cells)
    done(host)
    check('everyone is in, so the grids are revealed', eventually(guest, lambda: guest.locator('.hf-rank').count() == 2))
    check('most points first', guest.locator('.hf-rank').first.locator('.hf-rank-name').inner_text() == 'Ana')
    check('your own row is marked', guest.locator('.hf-rank[data-me] .hf-rank-name').inner_text() == 'Budi (you)')
    check('each row says how it went and how quickly', re.match(r'Perfect, \d+\.\d s', guest.locator('.hf-rank').first.locator('.hf-rank-how').inner_text()) is not None and guest.locator('.hf-rank').nth(1).locator('.hf-rank-how').inner_text().startswith('4 exact, 1 near, '))
    ana = seat(guest, 'Ana')
    check('a quick perfect grid scores 15 and a little more', 16 <= ana <= 18)
    check('the host is told so', f'Every floe back in place, +{ana}' in host.locator('.ice-result').inner_text())
    check('a grid with a near miss scores it, no speed bonus', eventually(guest, lambda: seat(guest, 'Budi') == 9) and '4 exact, 1 near, 0 wrong, +9' in guest.locator('.ice-result').inner_text())
    check('each phone marks its own grid', guest.locator('.hf-grid .hf-cell[data-mark=near]').count() == 1 and host.locator('.hf-grid .hf-cell[data-mark=exact]').count() == 5)
    check('Pip names the quickest perfect grid', eventually(guest, lambda: '1 rebuilt it perfectly. Ana was quickest.' in pip(guest)))
    host.click('button:has-text("Next round now")')
    check('next round starts on every phone', eventually(guest, lambda: guest.locator('.hf-rank').count() == 0 and '2 of 10' in guest.locator('.match-head').inner_text()))

    # Round 2: the guest fills two and never presses Done, the host fills nothing; the clock sends both
    cells = floes(guest)
    fill(guest, cells[:2])
    check('time up sends what each phone has filled', eventually(guest, lambda: guest.locator('.hf-rank').count() == 2, 25000))
    check('two exact cells rank first', guest.locator('.hf-rank').first.locator('.hf-rank-name').inner_text() == 'Budi (you)')
    check('the guest scores them', '2 exact, 0 near, 0 wrong, +4' in guest.locator('.ice-result').inner_text() and eventually(guest, lambda: seat(guest, 'Budi') == 13))
    check('the host is told nothing was filled', 'Time. Nothing filled' in host.locator('.ice-result').inner_text())
    check('Pip names the top score', eventually(guest, lambda: 'Budi scored the most, +4.' in pip(guest)))
    host.click('button:has-text("End game")')
    check('ending the game shows results everywhere', eventually(guest, lambda: guest.locator('[data-room-phase="results"]').count() == 1))
    check('the right player wins', 'Ana' in guest.locator('#results-title').inner_text())
    host.close()
    guest.close()

    # ---------- Reduced motion: the floes still show ----------
    rm = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US', reduced_motion='reduce')
    rm.add_init_script(INIT)
    rp = open_page(rm)
    rp.goto(base + '/play/hidden-floes?depth=shallow')
    rp.click('button:has-text("Start")')
    rp.wait_for_selector('.hf-board[data-phase=look]')
    check('asking for less motion still shows the floes', eventually(rp, lambda: len(rp.evaluate(ICE)) == 5, 3000))
    rm.close()

    # ---------- Phone width, the deepest field ----------
    SIZE = 12
    m = b.new_context(viewport={'width': 375, 'height': 740}, locale='en-US', is_mobile=True, has_touch=True)
    m.add_init_script(INIT)
    mp = open_page(m)
    mp.goto(base + '/play/hidden-floes?depth=deep')
    mp.click('button:has-text("Start")')
    mp.wait_for_selector('.hf-board[data-phase=look]')
    check('deep shows 4 floes for 5 s on a 12 by 12 grid', '4 floes, 5 seconds' in pip(mp) and mp.locator('.hf-grid .hf-cell').count() == 144)
    check('the grid fits on a phone', mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    cells = floes(mp)
    check('deep has 14 cells of ice', len(cells) == 14)
    sizes = mp.locator('button.hf-cell').evaluate_all('els => els.map(e => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height) })')
    check('cells are big enough to tap on a phone', min(sizes) >= 24)
    btns = mp.locator('button.hf-cell')
    for c in cells:
        btns.nth(c).tap()
    mp.get_by_role('button', name='Done', exact=True).tap()
    mp.wait_for_selector('.ice-result')
    check('a perfect deep grid scores 33', '+33' in result(mp))
    check('no horizontal overflow at the reveal', mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    if len(sys.argv) > 2:
        mp.screenshot(path=sys.argv[2] + '/hidden-floes-phone.png', full_page=True)

    b.close()

print()
print(f'{sum(r.startswith("PASS") for r in results)}/{len(results)} passed')
print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
