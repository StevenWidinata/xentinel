"""Shard Rush, played for real: solo, and a room of two phones.

The test reads the six shards off the board, works out a way to fill the frame with its own
solver, and fills it by dragging, by tapping, by keys, or not in time. The parts can run
side by side: name one of them last. The room part needs a build with VITE_ROOMS_LOCAL=1 and no
Supabase keys, or with the keys and Supabase up.

    npx vite build && npx vite preview --port 4179
    python tests/e2e/flows_shard_rush.py http://localhost:4179 [folder for screenshots] [mouse|keys|phone|axe|room]
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
shots = sys.argv[2] if len(sys.argv) > 2 else None
parts = sys.argv[3:] or ['mouse', 'keys', 'phone', 'axe', 'room']
errors, results = [], []

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['shard-rush']));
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


def shot(pg, name):
    if shots:
        pg.screenshot(path=f'{shots}/sr-{name}.png', full_page=True)


def start(ctx, depth, extra=''):
    pg = open_page(ctx)
    pg.goto(f'{base}/play/shard-rush?depth={depth}{extra}')
    pg.locator('.btn-primary').first.click()
    pg.wait_for_selector('.sr-board[data-phase=fill]')
    return pg


def phase(pg):
    return pg.locator('.sr-board').get_attribute('data-phase')


def size(pg):
    s = pg.locator('.sr-svg')
    return int(s.get_attribute('data-rows')), int(s.get_attribute('data-cols'))


def shape(pg, i):
    return sorted(tuple(map(int, q.split(','))) for q in pg.locator(f'[data-shard="{i}"]').get_attribute('data-squares').split())


def lies(pg, i):
    return pg.locator(f'[data-shard="{i}"]').get_attribute('data-in')


def turn(sq):
    s = [(c, -r) for r, c in sq]
    top, left = min(r for r, _ in s), min(c for _, c in s)
    return sorted((r - top, c - left) for r, c in s)


def solve(pg):
    """One way to fill the frame: per shard, how many turns from now, and its row and column"""
    rows, cols = size(pg)
    ways = []
    for i in range(6):
        sq, seen, mine = shape(pg, i), set(), []
        for t in range(4):
            if str(sq) not in seen:
                seen.add(str(sq))
                h, w = max(r for r, _ in sq) + 1, max(c for _, c in sq) + 1
                mine += [(t, r, c, frozenset((r + y, c + x) for y, x in sq)) for r in range(rows - h + 1) for c in range(cols - w + 1)]
            sq = turn(sq)
        ways.append(mine)

    def go(full, left):
        if not left:
            return {}
        hole = next((r, c) for r in range(rows) for c in range(cols) if (r, c) not in full)
        for i in left:
            for t, r, c, cells in ways[i]:
                if hole in cells and not cells & full:
                    rest = go(full | cells, [x for x in left if x != i])
                    if rest is not None:
                        return {i: (t, r, c), **rest}
        return None

    return go(frozenset(), list(range(6)))


def middle(pg, sel):
    b = pg.locator(sel).bounding_box()
    return b['x'] + b['width'] / 2, b['y'] + b['height'] / 2


def square_of(pg, i, k=0):
    """The middle of a shard's k-th square on the screen"""
    sq = shape(pg, i)
    b = pg.locator(f'[data-shard="{i}"] .sr-ice').bounding_box()
    h, w = max(r for r, _ in sq) + 1, max(c for _, c in sq) + 1
    r, c = sq[k]
    return b['x'] + b['width'] * (c + 0.5) / w, b['y'] + b['height'] * (r + 0.5) / h


def tap(pg, i, touch=False):
    x, y = square_of(pg, i)
    pg.touchscreen.tap(x, y) if touch else pg.mouse.click(x, y)
    pg.wait_for_timeout(180)


def drag(pg, i, r, c, drop=True):
    """Takes a shard by its first square and lets go with that square where it belongs"""
    y0, x0 = shape(pg, i)[0]
    cols = size(pg)[1]
    pg.mouse.move(*square_of(pg, i))
    pg.mouse.down()
    x, y = middle(pg, f'[data-cell="{(r + y0) * cols + c + x0}"]')
    pg.mouse.move(x + 12, y - 9, steps=5)
    if drop:
        pg.mouse.up()
        pg.wait_for_timeout(180)


def result(pg):
    return pg.locator('.ice-result').inner_text() if pg.locator('.ice-result').count() else ''


def score(pg):
    return int(pg.locator('.score-value').first.inner_text())


def next_round(pg):
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')


with sync_playwright() as p:
    b = p.chromium.launch()

    def context(**kw):
        ctx = b.new_context(**{'viewport': {'width': 1280, 'height': 900}, 'locale': 'en-US', **kw})
        ctx.add_init_script(INIT)
        ctx.set_default_timeout(8000)
        return ctx

    if 'mouse' in parts:
        pg = open_page(context())
        pg.goto(base + '/play/shard-rush?depth=mid')
        clock = pg.get_by_role('group', name='Seconds to fill the frame', exact=True)
        check('setup offers 60, 90 or 120 seconds, 90 by default', eventually(pg, lambda: clock.locator('input[type=radio]').count() == 3 and clock.locator('input[value="90"]').is_checked()))
        rounds = pg.get_by_role('group', name='Rounds', exact=True)
        check('3, 5 or 8 rounds, 5 by default', rounds.locator('input[type=radio]').count() == 3 and rounds.locator('input[value="5"]').is_checked())
        clock.locator('label', has_text='60').click()
        rounds.locator('label', has_text='3').click()
        check('the clock goes in the link', eventually(pg, lambda: 'time=60' in pg.url))
        pg.click('button:has-text("Start")')
        pg.wait_for_selector('.sr-board[data-phase=fill]')
        check('mid: a 5 by 5 frame and six loose shards', size(pg) == (5, 5) and pg.locator('[data-shard]').count() == 6 and not any(lies(pg, i) for i in range(6)))
        check('their squares fill the frame exactly', sum(len(shape(pg, i)) for i in range(6)) == 25)
        shot(pg, 'start')
        way = solve(pg)
        check('the frame can be filled', way is not None)

        was = shape(pg, 0)
        tap(pg, 0)
        check('a click turns a shard a quarter', shape(pg, 0) == turn(was))
        for _ in range(3):
            tap(pg, 0)
        check('four turns bring it back', shape(pg, 0) == was)

        def fill(i):
            t, r, c = way[i]
            for _ in range(t):
                tap(pg, i)
            drag(pg, i, r, c)

        order = list(way)
        a, z = order[0], order[1]
        t, r, c = way[a]
        for _ in range(t):
            tap(pg, a)
        drag(pg, a, r, c, drop=False)
        check('while dragged, the landing place is outlined', pg.locator('.sr-target').count() == 1 and pg.locator('.sr-flying').count() == 1)
        shot(pg, 'drag')
        pg.mouse.up()
        check('let go near its place it snaps in', eventually(pg, lambda: lies(pg, a) == f'{r},{c}'))
        check('the panel counts it', '1 of 6 in the frame' in pg.locator('.sr-hint').inner_text())
        # Dropping a shard squarely on the one that is in leaves both as they were
        pg.mouse.move(*square_of(pg, z))
        pg.mouse.down()
        pg.mouse.move(5, 700, steps=3)
        pg.mouse.up()
        check('let go away from the frame it stays out', lies(pg, z) == '')
        pg.wait_for_timeout(180)
        pg.mouse.move(*square_of(pg, a))
        pg.mouse.down()
        pg.mouse.move(5, 700, steps=4)
        pg.mouse.up()
        check('dragged away from the frame a shard comes out', eventually(pg, lambda: lies(pg, a) == ''))
        pg.wait_for_timeout(180)
        drag(pg, a, r, c)

        pg.keyboard.press('p')
        check('pausing hides the shards', eventually(pg, lambda: pg.locator('.sr-hidden').count() == 1 and pg.locator('[data-shard]').count() == 0))
        pg.click('button:has-text("Resume")')
        check('resuming shows them where they lay', eventually(pg, lambda: lies(pg, a) == f'{r},{c}'))
        fill(z)
        pg.get_by_role('button', name='Take all out', exact=True).click()
        check('Take all out empties the frame', not any(lies(pg, i) for i in range(6)))
        pg.wait_for_timeout(200)
        way = solve(pg)
        for i in way:
            fill(i)
        res = result(pg)
        check(f'the last shard ends the round ({res})', re.match(r'Full in [\d.]+ s, \+[5-8]$', res) is not None)
        pts = score(pg)
        check('5 points and up to 3 more', f'+{pts}' in res)
        check('the seams freeze over', pg.locator('.sr-sea[data-full]').count() == 1)
        check('the shards can no longer move', pg.locator('.sr-shard[role=button]').count() == 0)
        pg.wait_for_timeout(700)
        shot(pg, 'full')
        next_round(pg)

        # Round 2: tapping squares instead of dragging
        pg.wait_for_selector('.sr-board[data-phase=fill]')
        way = solve(pg)
        i = next(iter(way))
        t, r, c = way[i]
        for _ in range(4 if t == 0 else t):
            tap(pg, i)
        check('the shard touched last is in hand', pg.locator(f'[data-shard="{i}"][data-hand]').count() == 1)
        pg.mouse.click(*middle(pg, '[data-cell="12"]'))
        check('tapping a free square lays it there', eventually(pg, lambda: lies(pg, i) != ''))
        row, col = map(int, lies(pg, i).split(','))
        check('over that very square', (2 - row, 2 - col) in shape(pg, i))
        check('time up scores nothing', eventually(pg, lambda: result(pg) == 'Time. 1 of 6 shards were in, +0', 65000) and score(pg) == pts)
        check('one way to fill it shows', pg.locator('.sr-caption').inner_text() == 'One way to fill it' and pg.locator('.sr-svg .sr-slab').count() == 6)
        shot(pg, 'timeup')

    if 'keys' in parts:
        pg = start(context(locale='id-ID', reduced_motion='reduce', color_scheme='light', viewport={'width': 1280, 'height': 720}), 'shallow', '&rounds=3')
        check('shallow: a 4 by 4 frame', size(pg) == (4, 4))
        bar = pg.locator('.sr-bar').bounding_box()
        check('the panel fits a short laptop screen', bar['y'] + bar['height'] <= 720)
        way = solve(pg)
        first = True
        for i, (t, r, c) in way.items():
            pg.locator(f'[data-shard="{i}"]').focus()
            for _ in range(t):
                pg.keyboard.press('Space')
            pg.keyboard.press('Enter')
            if first:
                check('Enter picks a shard up, over the frame', pg.locator('.sr-carried').count() == 1)
                check('screen readers hear where it is', 'Baris 1, kolom 1' in pg.locator('.sr-sea [aria-live]').inner_text())
                pg.keyboard.press('Backspace')
                check('Backspace puts it back', pg.locator('.sr-carried').count() == 0 and lies(pg, i) == '')
                pg.keyboard.press('Enter')
                shot(pg, 'keys')
            for _ in range(r):
                pg.keyboard.press('ArrowDown')
            for _ in range(c):
                pg.keyboard.press('ArrowRight')
            pg.keyboard.press('Enter')
            if first:
                check('arrows carry it and Enter lays it down', lies(pg, i) == f'{r},{c}')
                other = next(x for x in way if x != i)
                pg.locator(f'[data-shard="{other}"]').focus()
                pg.keyboard.press('Enter')
                sq, mine = shape(pg, other), {(r + y, c + x) for y, x in shape(pg, i)}
                clash = not mine.isdisjoint(sq)
                fits = pg.locator('.sr-carried[data-fits]').count() == 1
                check('a carried shard says whether it fits', fits != clash)
                pg.keyboard.press('Backspace')
                first = False
        check('the whole frame can be filled by keys', phase(pg) == 'reveal' and 'Penuh dalam' in result(pg))

    if 'phone' in parts:
        mp = start(context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True), 'deep')
        check('deep: a 6 by 5 frame', size(mp) == (6, 5))
        shot(mp, 'phone')
        bar = mp.locator('.sr-bar').bounding_box()
        check(f'frame, shards and panel are on screen without scrolling ({bar["y"] + bar["height"]:.0f} of 844)', bar['y'] + bar['height'] <= 844)
        grip = mp.locator('.sr-grip').first.bounding_box()
        check(f'loose shards are big enough to touch ({grip["width"]:.0f} by {grip["height"]:.0f} px)', min(grip['width'], grip['height']) >= 44)
        check('no sideways scroll', mp.evaluate('document.documentElement.scrollWidth <= innerWidth'))
        way = solve(mp)
        cdp = mp.context.new_cdp_session(mp)

        def touch(kind, x=None, y=None):
            cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if x is None else [{'x': x, 'y': y}]})

        for n, (i, (t, r, c)) in enumerate(way.items()):
            for _ in range(t):
                tap(mp, i, touch=True)
            y0, x0 = shape(mp, i)[0]
            x, y = middle(mp, f'[data-cell="{(r + y0) * 5 + c + x0}"]')
            cell = mp.locator('[data-cell="0"]').bounding_box()['width'] / 0.92
            sx, sy = square_of(mp, i)
            touch('touchStart', sx, sy)
            for k in range(1, 5):
                # The shard rides 0.7 of a square above the finger
                touch('touchMove', sx + (x - sx) * k / 4, sy + (y + 0.7 * cell - sy) * k / 4)
            if n == 2:
                shot(mp, 'phone-drag')
            touch('touchEnd')
            mp.wait_for_timeout(180)
        check(f'a finger fills the deep frame ({result(mp)})', phase(mp) == 'reveal' and result(mp).startswith('Full in'))
        check('dragging never scrolled the page', mp.evaluate('scrollY') == 0)
        mp.wait_for_timeout(600)
        shot(mp, 'phone-full')

    if 'axe' in parts:
        for scheme in ('light', 'dark'):
            pg = start(context(color_scheme=scheme, bypass_csp=True), 'shallow')
            pg.add_script_tag(path='node_modules/axe-core/axe.min.js')
            run = "axe.run().then(r => r.violations.map(v => v.id + ': ' + v.nodes[0].target))"
            bad = pg.evaluate(run)
            for i, (t, r, c) in solve(pg).items():
                for _ in range(t):
                    tap(pg, i)
                drag(pg, i, r, c)
            pg.wait_for_timeout(500)
            bad += pg.evaluate(run)
            check(f'no accessibility violations, {scheme} {bad or ""}', not bad and phase(pg) == 'reveal')

    if 'room' in parts:
        ctx = context()
        host = open_page(ctx)
        host.goto(base + '/rooms?game=shard-rush')
        host.get_by_role('group', name='Depth', exact=True).locator('label', has_text='Mid').click()
        host.fill('#create-name', 'Ana')
        host.click('button:has-text("Open room")')
        host.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
        code = re.search(r'room=([A-Z0-9]{6})', host.url).group(1)
        host.get_by_role('group', name='Seconds to fill the frame', exact=True).locator('label', has_text='60').click()
        guest = open_page(ctx)
        guest.goto(f'{base}/rooms?join={code}')
        guest.fill('#join-name', 'Budi')
        guest.click('button:has-text("Join room")')
        guest.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
        check('guest sees the setup', eventually(guest, lambda: '60 s to fill the frame' in guest.locator('.lobby-game').inner_text()))
        guest.set_viewport_size({'width': 390, 'height': 844})
        guest.evaluate('scrollTo(0, document.body.scrollHeight)')
        host.wait_for_selector('button:has-text("Start game"):enabled')
        host.click('button:has-text("Start game")')
        for pg in (host, guest):
            pg.wait_for_selector('.sr-board[data-phase=fill] .sr-shard', timeout=20000)
        guest.wait_for_timeout(500)
        board, bar = guest.locator('.sr-svg').bounding_box(), guest.locator('.sr-bar').bounding_box()
        check(f'on a phone the board and panel are in view ({board["y"]:.0f} to {bar["y"] + bar["height"]:.0f} of 844)', board['y'] >= 64 and bar['y'] + bar['height'] <= 844)
        shot(guest, 'room-phone')
        check('both phones have the same shards', [shape(host, i) for i in range(6)] == [shape(guest, i) for i in range(6)])
        check('no buzzer in a race', host.locator('.buzzer').count() + guest.locator('.buzzer').count() == 0)

        def fill(pg, n=6):
            way = solve(pg)
            for i, (t, r, c) in list(way.items())[:n]:
                for _ in range(t):
                    tap(pg, i)
                drag(pg, i, r, c)

        def points(pg, who):
            return int(pg.locator('.room-scores .seat', has_text=who).locator('.seat-score').inner_text().split()[0])

        pip = lambda pg: pg.locator('.room-pip .speech-line').first.text_content() or ''
        fill(host, 2)
        check('one phone filling never moves the other', not any(lies(guest, i) for i in range(6)))
        fill(guest)
        check('the first full frame ends the round everywhere', eventually(host, lambda: phase(host) == 'reveal' and phase(guest) == 'reveal', 3000))
        res = result(guest)
        check(f'the winner is told ({res})', re.match(r'You were first, in [\d.]+ s, \+[5-8]$', res) is not None)
        check('the others are told who won', re.match(r'Budi was first, in [\d.]+ s$', result(host)) is not None)
        won = points(guest, 'Budi')
        check('only the winner scores, 5 and up to 3 more', 5 <= won <= 8 and f'+{won}' in res and points(guest, 'Ana') == 0)
        check("the winner's frame shows on the other phone, frozen over", host.locator('.sr-caption').inner_text() == 'How Budi filled it' and host.locator('.sr-sea[data-full]').count() == 1)
        check('no more moves', host.locator('.sr-shard[role=button]').count() + guest.locator('.sr-shard[role=button]').count() == 0)
        check('Pip names the winner', eventually(host, lambda: 'Budi froze it shut first.' in pip(host)))
        host.wait_for_timeout(500)
        shot(host, 'room')

        host.click('button:has-text("Next round now")')
        check('next round starts on every phone', eventually(guest, lambda: phase(guest) == 'fill' and '2 of 5' in guest.locator('.match-head').inner_text()))
        eventually(host, lambda: phase(host) == 'fill')
        fill(host)
        check('the host can win too', eventually(guest, lambda: result(guest).startswith('Ana was first')) and points(guest, 'Ana') >= 5 and points(guest, 'Budi') == won)

        # Round 3: the clock beats everyone
        host.click('button:has-text("Next round now")')
        eventually(guest, lambda: phase(guest) == 'fill')
        check('nobody full in time: nobody scores', eventually(guest, lambda: result(guest) == 'Time. Nobody filled the frame, +0', 66000) and points(guest, 'Budi') == won)
        check('one way to fill it shows', guest.locator('.sr-caption').inner_text() == 'One way to fill it')
        host.click('button:has-text("End game")')
        check('ending the game shows results everywhere', eventually(guest, lambda: guest.locator('[data-room-phase="results"]').count() == 1))

    b.close()

print()
print('console errors:', errors or 'none')
fails = [r for r in results if r.startswith('FAIL')]
print(f'{len(results) - len(fails)}/{len(results)} passed')
sys.exit(1 if fails or errors else 0)
