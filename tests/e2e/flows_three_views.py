"""Three Views, played for real: solo, and a room of two phones.

The test reads the three target views off the board, works out a build that fits them
(on every square of the footprint, the lower of its column's front height and its row's
side height), and builds it by tapping, by keys, or not in time.

The room part needs a build with Supabase keys (or VITE_ROOMS_LOCAL=1).

    VITE_ROOMS_LOCAL=1 npx vite build && npx vite preview --port 4179
    python tests/e2e/flows_three_views.py http://localhost:4179
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['three-views']));
"""

# A build that fits the target views, read from the diagrams: a square the target needs is 'need' or 'both'
SOLVE = """() => {
  const views = [...document.querySelectorAll('.tv-view-grid')]
  const filled = (e) => ['need', 'both'].includes(e.dataset.mark)
  const top = [...views[0].children].map(filled)
  const n = Math.round(Math.sqrt(top.length))
  const tall = (g) => { const sq = [...g.children]; const rows = sq.length / n; return Array.from({ length: n }, (_, k) => Array.from({ length: rows }, (_, i) => filled(sq[i * n + k])).filter(Boolean).length) }
  const front = tall(views[1]), side = tall(views[2])
  return top.map((t, i) => (t ? Math.min(front[i % n], side[Math.floor(i / n)]) : 0))
}"""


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


def marks(pg):
    return pg.locator('.tv-view-grid .tv-sq').evaluate_all('es => es.map(e => e.dataset.mark)')


def result(pg):
    return pg.locator('.ice-result').inner_text() if pg.locator('.ice-result').count() else ''


def phase(pg):
    return pg.locator('.tv-board').get_attribute('data-phase')


def heights(pg):
    return pg.locator('.tv-build-grid .tv-stack').evaluate_all('es => es.map(e => +e.dataset.h)')


def states(pg):
    return pg.locator('.tv-view-state').all_inner_texts()


def build(pg, want, top):
    """Taps each square up to its height; a full stack empties, so it can wrap round"""
    btns = pg.locator('button.tv-stack')
    have = heights(pg)
    for i, h in enumerate(want):
        # Stops once the build goes in: solo moves to the reveal, a room locks the grid
        while have[i] != h and phase(pg) == 'build' and btns.count():
            btns.nth(i).click()
            have[i] = 0 if have[i] >= top else have[i] + 1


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
    pg.goto(base + '/play/three-views?depth=mid')
    way = pg.get_by_role('group', name='Way to play', exact=True)
    check('solo and a room are offered', eventually(pg, lambda: way.locator('input[type=radio]').count() == 2))
    clock = pg.get_by_role('group', name='Seconds to build', exact=True)
    check('setup offers 30, 60, 90 or 120 seconds, 90 by default at mid', clock.locator('input[type=radio]').count() == 4 and clock.locator('input[value="90"]').is_checked())
    check('the setup says depth sets the grid', 'Depth sets the grid' in clock.inner_text())
    rounds = pg.get_by_role('group', name='Rounds', exact=True)
    check('3, 5 or 8 rounds, 5 by default', rounds.locator('input[type=radio]').count() == 3 and rounds.locator('input[value="5"]').is_checked())
    clock.locator('label', has_text='30').click()
    rounds.locator('label', has_text='3').click()
    check('the clock goes in the link', eventually(pg, lambda: 'time=30' in pg.url))
    pg.click('button:has-text("Start")')

    # ---------- Round 1: the board, keys, a pause, then a right build ----------
    pg.wait_for_selector('.tv-board[data-phase=build]')
    check('three views: a 4 by 4 top, a front and a side 3 high', [pg.locator('.tv-view-grid').nth(i).locator('.tv-sq').count() for i in range(3)] == [16, 12, 12])
    check('the views name themselves', [x.split('\n')[0] for x in pg.locator('.tv-view-head').all_inner_texts()] == ['Top', 'Front', 'Side'])
    check('nothing built yet, so no view matches', states(pg) == ['Not yet'] * 3 and pg.locator('.tv-view-grid .tv-sq[data-mark=both]').count() == 0)
    check('a key explains the marks', pg.locator('.tv-key li').count() == 3)
    check('the target shows as squares still to fill', pg.locator('.tv-view-grid .tv-sq[data-mark=need]').count() > 0)
    btns = pg.locator('button.tv-stack')
    check('a 4 by 4 grid to stack on, all empty', btns.count() == 16 and heights(pg) == [0] * 16)
    check('the grid marks its front and its side', pg.locator('.tv-edge-front').inner_text() == 'Front' and pg.locator('.tv-edge-side').inner_text() == 'Side')
    check('the build is drawn in three dimensions, empty for now', pg.locator('svg.tv-iso').count() == 1 and pg.locator('.tv-cube').count() == 0)
    check('Clear waits for a block', pg.get_by_role('button', name='Clear', exact=True).is_disabled())
    check('the build clock runs', pg.locator('.ice-clock').count() == 1)
    check('Pip says to match all three views', 'Match all three views' in pip(pg))
    check('the grid takes one tab stop', pg.locator('button.tv-stack[tabindex="0"]').count() == 1)

    btns.nth(0).focus()
    pg.keyboard.press('ArrowRight')
    pg.keyboard.press('ArrowDown')
    pg.keyboard.press('Space')
    check('arrow keys move and Space adds a block', heights(pg)[5] == 1 and pg.evaluate("document.activeElement.getAttribute('aria-label')") == 'Row 2, column 2: 1 block')
    pg.keyboard.press('3')
    check('a number key sets the height', heights(pg)[5] == 3)
    pg.keyboard.press('Backspace')
    check('Backspace takes one off', heights(pg)[5] == 2)
    check('the model shows the stack', pg.locator('.tv-cube').count() == 2)
    check('the panel counts blocks and matching views', 'blocks' in pg.locator('.tv-hint').inner_text() and 'of 3 views match' in pg.locator('.tv-hint').inner_text())
    want = pg.evaluate(SOLVE)
    if want[5] == 0:
        check('a square the target lacks is crossed out in the top view', pg.locator('.tv-view-grid').first.locator('.tv-sq').nth(5).get_attribute('data-mark') == 'extra')
    btns.nth(5).click()
    btns.nth(5).click()
    check('tapping a full stack empties it', heights(pg)[5] == 0)
    btns.nth(0).click()
    btns.nth(1).click()
    pg.get_by_role('button', name='Clear', exact=True).click()
    check('Clear empties the grid', heights(pg) == [0] * 16)

    pg.wait_for_timeout(500)
    pg.keyboard.press('p')
    check('pausing hides the views and the grid', eventually(pg, lambda: pg.locator('.tv-hidden').count() == 1 and pg.locator('.tv-view').count() == 0))
    pg.wait_for_timeout(1500)
    pg.click('button:has-text("Resume")')
    check('resuming shows them again', eventually(pg, lambda: pg.locator('.tv-view').count() == 3))

    build(pg, want, 3)
    check('the build goes in the moment all three views match', eventually(pg, lambda: phase(pg) == 'reveal'))
    r = result(pg)
    pts = score(pg)
    check(f'a quick right build scores 5 and up to 3 more ({r})', r.startswith('Right in ') and 7 <= pts <= 8 and f'+{pts}' in r)
    check('every view says it matches', states(pg) == ['Matches'] * 3)
    check('the model is captioned as your build', pg.locator('.tv-iso-caption').inner_text() == 'Your build')
    check('Pip cheers', 'All three match' in pip(pg))
    check('the grid can no longer change', pg.locator('button.tv-stack').count() == 0)
    next_round(pg)

    # ---------- Round 2: one view right, then the clock runs out ----------
    pg.wait_for_selector('.tv-board[data-phase=build]')
    want = pg.evaluate(SOLVE)
    # The footprint alone, one block a square: the top view matches, and at mid the front and side cannot both
    foot = [1 if h else 0 for h in want]
    build(pg, foot, 3)
    k = states(pg).count('Matches')
    check(f'a flat footprint matches the top view ({k} of 3)', states(pg)[0] == 'Matches')
    check('time up scores a point a matching view', eventually(pg, lambda: f'Time. {k} of 3 views matched, +{k}' in result(pg), 33000) and score(pg) == pts + k)
    check('the model shows one build that fits', pg.locator('.tv-iso-caption').inner_text() == 'One build that fits')
    shown = heights(pg)
    check('the grid shows it too, read-only', pg.locator('button.tv-stack').count() == 0 and sum(shown) > sum(foot))
    check('the views still show your build against the targets', states(pg).count('Matches') == k)
    check('Pip says time ran out', 'Here is one build that fits' in pip(pg))
    next_round(pg)

    # ---------- Round 3: right again ----------
    pg.wait_for_selector('.tv-board[data-phase=build]')
    build(pg, pg.evaluate(SOLVE), 3)
    check('right again', eventually(pg, lambda: result(pg).startswith('Right in ')) and score(pg) > pts)
    next_round(pg)
    check('results show', eventually(pg, lambda: pg.locator('#results-title').is_visible()))
    check('results name the setup', '30 s to build' in pg.locator('.results-kicker').inner_text())
    best = pg.evaluate("JSON.parse(localStorage.getItem('xentinel-scores')).state.best")
    check('best is kept per setup', any(k2.startswith('three-views') and '30' in k2 for k2 in best))

    # ---------- Room: two phones ----------
    host = open_page(ctx)
    host.goto(base + '/rooms?game=three-views')
    host.get_by_role('group', name='Depth', exact=True).locator('label', has_text='Mid').click()
    host.fill('#create-name', 'Ana')
    host.click('button:has-text("Open room")')
    host.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    code = re.search(r'room=([A-Z0-9]{6})', host.url).group(1)
    host.get_by_role('group', name='Seconds to build', exact=True).locator('label', has_text='30').click()
    check('lobby shows the setup', eventually(host, lambda: '30 s to build' in host.locator('.lobby-game').inner_text()))

    guest = open_page(ctx)
    guest.goto(f'{base}/rooms?join={code}')
    guest.fill('#join-name', 'Budi')
    guest.click('button:has-text("Join room")')
    guest.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    check('guest sees the setup', eventually(guest, lambda: '30 s to build' in guest.locator('.lobby-game').inner_text()))
    eventually(host, lambda: host.locator('button:has-text("Start game")').is_enabled())
    host.click('button:has-text("Start game")')

    # Round 1: both build it right, the guest first
    host.wait_for_selector('.tv-board[data-phase=build] button.tv-stack', timeout=20000)
    guest.wait_for_selector('.tv-board[data-phase=build] button.tv-stack', timeout=20000)
    check('no buzzer in a room where everyone builds', host.locator('.buzzer').count() == 0 and guest.locator('.buzzer').count() == 0)
    check('every phone shows the same views', eventually(guest, lambda: marks(guest) == marks(host) and 'need' in marks(guest)))
    want = guest.evaluate(SOLVE)
    build(guest, want, 3)
    check('a right build goes in by itself and waits', eventually(guest, lambda: 'Your build is in. Waiting for the others' in guest.locator('.ice-status').inner_text()))
    check('the guest sees how many are in', eventually(guest, lambda: '1 of 2 answered' in guest.locator('.ice-status').inner_text()))
    check('a build that went in can no longer change', guest.locator('button.tv-stack').count() == 0 and states(guest) == ['Matches'] * 3)
    build(host, host.evaluate(SOLVE), 3)
    check('everyone is in, so the builds are revealed', eventually(guest, lambda: guest.locator('.tv-rank').count() == 2))
    check('the quicker right build ranks first', guest.locator('.tv-rank').first.locator('.tv-rank-name').inner_text() == 'Budi (you)')
    check('each row says how it went and how quickly', all(re.match(r'Right, \d+\.\d s', x) for x in guest.locator('.tv-rank-how').all_inner_texts()))
    budi, ana = seat(guest, 'Budi'), seat(guest, 'Ana')
    check(f'a right build scores 5 and up to 3 more ({budi}, {ana})', 5 <= ana <= budi <= 8)
    check('each phone is told how it went', guest.locator('.ice-result').inner_text().startswith('Right in ') and f'+{ana}' in host.locator('.ice-result').inner_text())
    check('Pip names the quickest', eventually(guest, lambda: '2 matched all three. Budi was quickest.' in pip(guest)))
    host.click('button:has-text("Next round now")')
    check('next round starts on every phone', eventually(guest, lambda: guest.locator('.tv-rank').count() == 0 and '2 of 5' in guest.locator('.match-head').inner_text()))

    # Round 2: the guest gets the top view only, the host builds nothing; the clock sends both
    guest.wait_for_selector('.tv-board[data-phase=build] button.tv-stack')
    want = guest.evaluate(SOLVE)
    build(guest, [1 if h else 0 for h in want], 3)
    check('time up sends what each phone has built', eventually(guest, lambda: guest.locator('.tv-rank').count() == 2, 36000))
    check('the guest is told one view matched, for a point', 'Time. 1 of 3 views matched, +1' in guest.locator('.ice-result').inner_text() and seat(guest, 'Budi') == budi + 1)
    check('the host is told nothing matched', 'Time. 0 of 3 views matched, +0' in host.locator('.ice-result').inner_text())
    check('the ranking counts views for a miss', guest.locator('.tv-rank', has_text='Budi').locator('.tv-rank-how').inner_text() == '1 of 3 views' and guest.locator('.tv-rank', has_text='Ana').locator('.tv-rank-how').inner_text() == '0 of 3 views')
    check('each phone sees one build that fits', guest.locator('.tv-iso-caption').inner_text() == 'One build that fits' and host.locator('.tv-iso-caption').inner_text() == 'One build that fits')
    check('Pip says nobody matched', eventually(guest, lambda: 'Nobody matched all three views.' in pip(guest)))
    host.click('button:has-text("End game")')
    check('ending the game shows results everywhere', eventually(guest, lambda: guest.locator('[data-room-phase="results"]').count() == 1))
    host.close()
    guest.close()

    # ---------- Shallow and deep ----------
    pg.goto(base + '/play/three-views?depth=shallow')
    pg.click('button:has-text("Start")')
    pg.wait_for_selector('.tv-board[data-phase=build]')
    check('shallow: a 3 by 3 grid, stacks up to 2', pg.locator('button.tv-stack').count() == 9 and pg.locator('.tv-view-grid').nth(1).locator('.tv-sq').count() == 6)
    build(pg, pg.evaluate(SOLVE), 2)
    check('shallow builds go in too', eventually(pg, lambda: phase(pg) == 'reveal'))

    mp = open_page(b.new_context(viewport={'width': 390, 'height': 844}, locale='en-US', is_mobile=True, has_touch=True))
    mp.context.add_init_script(INIT)
    mp.goto(base + '/play/three-views?depth=deep')
    mp.click('button:has-text("Start")')
    mp.wait_for_selector('.tv-board[data-phase=build]')
    check('deep: a 5 by 5 grid, stacks up to 4', mp.locator('button.tv-stack').count() == 25 and mp.locator('.tv-view-grid').nth(1).locator('.tv-sq').count() == 20)
    box = mp.locator('button.tv-stack').first.bounding_box()
    check(f'squares are big enough to tap on a phone ({box["width"]:.0f} px)', box['width'] >= 44)
    check('no sideways scroll', mp.evaluate('document.documentElement.scrollWidth <= innerWidth'))
    build(mp, mp.evaluate(SOLVE), 4)
    check('a deep build goes in by taps on a phone', eventually(mp, lambda: phase(mp) == 'reveal'))
    mp.screenshot(path=sys.argv[2] if len(sys.argv) > 2 else 'views-phone.png', full_page=True)

    b.close()

print()
print('console errors:', errors or 'none')
fails = [r for r in results if r.startswith('FAIL')]
print(f'{len(results) - len(fails)}/{len(results)} passed')
sys.exit(1 if fails or errors else 0)
