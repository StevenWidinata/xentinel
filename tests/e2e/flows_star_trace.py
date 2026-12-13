"""Star Trace, played for real: solo, and a room of two phones.

The page notes every light as the chain plays, so the test knows the chain, then taps it
back, misses on purpose, and lets the clock to tap run out.

The room part needs a build with Supabase keys (or VITE_ROOMS_LOCAL=1).

    VITE_ROOMS_LOCAL=1 npx vite build && npx vite preview --port 4179
    python tests/e2e/flows_star_trace.py http://localhost:4179
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['star-trace']));
window.__chain = [];
window.__phase = null;
setInterval(() => {
  const board = document.querySelector('.st-board');
  const phase = board ? board.dataset.phase : null;
  // Each time a chain starts to play, the list starts again
  if (phase === 'watch' && window.__phase !== 'watch') { window.__chain = []; window.__prev = null; }
  window.__phase = phase;
  if (phase !== 'watch') return;
  const lit = document.querySelector('.st-star[data-lit]');
  const m = lit && /^Star (\\d+),/.exec(lit.getAttribute('aria-label'));
  const star = m ? Number(m[1]) : null;
  // The same star never lights twice running, so a change of star is a new light
  if (star !== null && star !== window.__prev) window.__chain.push(star);
  window.__prev = star;
}, 15);
"""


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
    return int(pg.locator('.score-chip').first.locator('.score-value').inner_text())


def pip(pg):
    return pg.locator('.ice-host .speech-line, .room-pip .speech-line').first.text_content() or ''


def seat(pg, who):
    return int(pg.locator('.room-scores .seat', has_text=who).locator('.seat-score').inner_text().split()[0])


def phase(pg):
    return pg.locator('.st-board').get_attribute('data-phase')


def chain_n(pg):
    return int(pg.locator('.st-chain-n').inner_text())


def lives(pg):
    return pg.locator('.st-life:not([data-gone])').count()


def watch(pg, timeout=30000):
    """Waits for the chain to play out (a phone left alone may already have played it), then gives it, star by star"""
    # A moment for a tap that just ended a turn to show, so a stale turn is never read as the next one
    pg.wait_for_timeout(120)
    pg.wait_for_selector('.st-board[data-phase="tap"]', timeout=timeout)
    return pg.evaluate('window.__chain.slice()')


def tap(pg, star):
    pg.click(f'button.st-star[aria-label^="Star {star},"]')


def other(pg, star):
    n = pg.locator('.st-star').count()
    return star % n + 1


def tap_back(pg, chain):
    for s in chain:
        tap(pg, s)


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
    pg.goto(base + '/play/star-trace?mode=solo&depth=shallow')
    lv = pg.get_by_role('group', name='Lives', exact=True)
    lv.wait_for()
    check('setup offers 3 or 5 lives, 3 by default', lv.locator('input[type=radio]').count() == 2 and lv.locator('input[value="3"]').is_checked())
    rounds = pg.get_by_role('group', name='Rounds', exact=True)
    check('1, 3 or 5 runs, 3 by default', rounds.locator('input[type=radio]').count() == 3 and rounds.locator('input[value="3"]').is_checked())
    pg.click('button:has-text("Start")')

    # ---------- Run 1: a pause, then the whole sky ----------
    pg.wait_for_selector('.st-board[data-phase="watch"]')
    check('shallow has one sky of 6 stars', pg.locator('.st-star').count() == 6)
    check('the first chain is 2 stars', chain_n(pg) == 2)
    check('three lives to start', lives(pg) == 3)
    check('Pip says to watch a chain of 2', 'A chain of 2. Watch.' in pip(pg))
    check('the stars are not buttons while the chain plays', pg.locator('button.st-star').count() == 0)
    pg.keyboard.press('p')
    check('pausing hides the stars', eventually(pg, lambda: pg.locator('.st-star').count() == 0 and pg.locator('.st-hidden').count() == 1))
    pg.click('button:has-text("Resume")')
    chain = watch(pg)
    check('the chain plays its 2 stars after a pause', len(chain) == 2 and chain[0] != chain[1])
    check('then every star is a button', pg.locator('button.st-star').count() == 6)
    check('the clock to tap runs', pg.locator('.ice-clock').count() == 1)
    check('Pip says it is your turn', 'Your turn. Same order.' in pip(pg))
    tap(pg, chain[0])
    check('the panel counts the taps', eventually(pg, lambda: '1 of 2 tapped' in pg.locator('.st-chain-progress').inner_text()))
    tap(pg, chain[1])
    check('a whole chain scores 2 at once', eventually(pg, lambda: score(pg) == 2))
    check('and says the chain grows', 'The chain grows by one' in pg.locator('.st-hint').inner_text())
    known = chain
    for k in range(3, 9):
        chain = watch(pg)
        if k == 3:
            check('the next chain is the same chain with one more star', chain[:2] == known and len(chain) == 3 and chain_n(pg) == 3)
        tap_back(pg, chain)
        if k < 8:
            eventually(pg, lambda: score(pg) == k + (0 if k < 8 else 5))
    check('the top of the sky ends the run', eventually(pg, lambda: phase(pg) == 'over'))
    check('the whole sky scores 8 and 5 more', 'The whole sky, 8 in a row, +13' in pg.locator('.ice-result').inner_text() and score(pg) == 13)
    check('the stars show the chain, numbered', pg.locator('.st-order').count() == 8)
    check('Pip cheers', 'every star in order' in pip(pg))
    next_round(pg)

    # ---------- Run 2: a wrong star, a long wait, and out ----------
    chain = watch(pg)
    tap(pg, other(pg, chain[0]))
    check('a wrong star costs a life', eventually(pg, lambda: lives(pg) == 2))
    check('the star that was due is ringed, the wrong one marked', pg.locator('.st-star[data-due]').count() == 1 and pg.locator('.st-star[data-slip]').count() == 1)
    check('the due one is named so', 'the one that was due' in pg.locator('.st-star[data-due]').get_attribute('aria-label'))
    check('the hint says to watch again', 'Watch the chain again' in pg.locator('.st-hint').inner_text())
    again = watch(pg)
    check('the same chain plays again', again == chain and chain_n(pg) == 2)
    check('a wait too long is a miss too', eventually(pg, lambda: lives(pg) == 1, 8000) and 'Too long a wait' in pg.locator('.st-hint').inner_text())
    again = watch(pg)
    tap(pg, again[0])
    tap(pg, other(pg, again[1]))
    check('the last life ends the run with nothing held', eventually(pg, lambda: 'No chain held this time' in pg.locator('.ice-result').inner_text()))
    check('the score stays', score(pg) == 13)
    check('the stars show the chain that was due', pg.locator('.st-order').count() == 2)
    next_round(pg)

    # ---------- Run 3: one chain held, then out ----------
    chain = watch(pg)
    tap_back(pg, chain)
    eventually(pg, lambda: score(pg) == 15)
    for _ in range(3):
        chain = watch(pg)
        tap(pg, other(pg, chain[0]))
    check('the longest chain is what the run scores', eventually(pg, lambda: 'Longest chain: 2, +2' in pg.locator('.ice-result').inner_text()) and score(pg) == 15)
    check('Pip names it', 'A chain of 2.' in pip(pg))
    next_round(pg)
    check('results show', eventually(pg, lambda: pg.locator('#results-title').is_visible()))
    check('results name the lives', '3 lives' in pg.locator('.results-kicker').inner_text())

    # ---------- Room: two phones ----------
    host = open_page(ctx)
    host.goto(base + '/rooms?game=star-trace')
    host.get_by_role('group', name='Depth', exact=True).locator('label', has_text='Shallow').click()
    host.fill('#create-name', 'Ana')
    host.click('button:has-text("Open room")')
    host.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    code = re.search(r'room=([A-Z0-9]{6})', host.url).group(1)
    check('lobby shows the lives', eventually(host, lambda: '3 lives' in host.locator('.lobby-game').inner_text()))

    guest = open_page(ctx)
    guest.goto(f'{base}/rooms?join={code}')
    guest.fill('#join-name', 'Budi')
    guest.click('button:has-text("Join room")')
    guest.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    check('guest cannot change the lives', guest.get_by_role('group', name='Lives', exact=True).count() == 0)
    eventually(host, lambda: host.locator('button:has-text("Start game")').is_enabled())
    host.click('button:has-text("Start game")')

    gchain = watch(guest, 30000)
    hchain = watch(host, 10000)
    check('every phone plays the same chain', gchain == hchain and len(gchain) == 2)
    check('no buzzer in a room where everyone plays', host.locator('.buzzer').count() == 0)
    # Ana misses out at once; then Budi holds two chains and misses out. Each phone plays at
    # its own pace, so the guest's first chain waits, and its wait runs out once: one life gone
    tap(host, other(host, hchain[0]))
    for _ in range(2):
        tap(host, other(host, watch(host)[0]))
    check('a run that ends goes in and waits', eventually(host, lambda: 'Your run is in. Waiting for the others' in host.locator('.ice-status').inner_text()))
    check('the host sees how many are done', '1 of 2 answered' in host.locator('.ice-status').inner_text())
    check('the guest plays on at its own pace', guest.locator('.st-panel .ice-status').count() == 0)
    tap_back(guest, watch(guest))
    tap_back(guest, watch(guest))
    # Misses until the run is over (a wait may already have taken a life)
    for _ in range(3):
        guest.wait_for_timeout(200)
        if guest.locator('.st-board:is([data-phase="watch"], [data-phase="tap"], [data-phase="flash"])').count() == 0:
            break
        tap(guest, other(guest, watch(guest)[0]))
    check('everyone is done, so the runs are revealed', eventually(guest, lambda: guest.locator('.st-rank').count() == 2))
    first = guest.locator('.st-rank').first
    check('the longest chain ranks first', first.locator('.st-rank-name').inner_text() == 'Budi (you)' and first.locator('.st-rank-how').inner_text().startswith('Chain of 3, '))
    check('the guest scores the chain', 'Longest chain: 3, +3' in guest.locator('.ice-result').inner_text() and eventually(guest, lambda: seat(guest, 'Budi') == 3))
    check('a run with nothing held says so in the ranking', guest.locator('.st-rank').nth(1).locator('.st-rank-how').inner_text().startswith('No chain held, '))
    check('the host is told nothing was held', 'No chain held this time' in host.locator('.ice-result').inner_text() and seat(host, 'Ana') == 0)
    check('Pip names the longest chain', eventually(guest, lambda: 'Budi held the longest chain, 3.' in pip(guest)))
    host.click('button:has-text("End game")')
    check('ending the game shows results everywhere', eventually(guest, lambda: guest.locator('[data-room-phase="results"]').count() == 1))
    check('the right player wins', 'Budi' in guest.locator('#results-title').inner_text())
    host.close()
    guest.close()

    # ---------- Reduced motion: the chain still plays ----------
    rm = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US', reduced_motion='reduce')
    rm.add_init_script(INIT)
    rp = open_page(rm)
    rp.goto(base + '/play/star-trace?mode=solo&depth=mid')
    rp.click('button:has-text("Start")')
    check('asking for less motion still lights the whole first chain of 3', len(watch(rp)) == 3)
    rm.close()

    # ---------- Phone width, the deepest sky ----------
    m = b.new_context(viewport={'width': 375, 'height': 740}, locale='en-US', is_mobile=True, has_touch=True)
    m.add_init_script(INIT)
    mp = open_page(m)
    mp.goto(base + '/play/star-trace?mode=solo&depth=deep')
    mp.click('button:has-text("Start")')
    chain = watch(mp)
    check('deep has 10 stars and starts on a chain of 3', mp.locator('.st-star').count() == 10 and len(chain) == 3)
    sky = mp.locator('.st-sky').bounding_box()
    boxes = mp.locator('button.st-star').evaluate_all('els => els.map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })')
    check('every star sits inside the sky', all(sky['x'] - 1 <= x and x + w <= sky['x'] + sky['width'] + 1 for x, y, w, h in boxes))
    check('stars are big enough to tap', min(min(w, h) for x, y, w, h in boxes) >= 44)
    check('no horizontal overflow on a phone', mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    tap_back(mp, chain)
    check('a chain held on a phone scores', eventually(mp, lambda: score(mp) == 3))
    if len(sys.argv) > 2:
        mp.screenshot(path=sys.argv[2] + '/star-trace-phone.png', full_page=True)

    b.close()

print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
