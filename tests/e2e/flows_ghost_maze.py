"""Ghost Maze, played for real: solo, and a room of two phones.

The walls are nowhere on the page, so the test finds its way as a player would: it tries a
side, remembers what it hit, backs up from dead ends, and keeps its own count of bumps to
hold the game's against.

The room part needs a build with Supabase keys (or VITE_ROOMS_LOCAL=1). The two parts can run
side by side: name one of them last.

    VITE_ROOMS_LOCAL=1 npx vite build && npx vite preview --port 4179
    python tests/e2e/flows_ghost_maze.py http://localhost:4179 [folder for screenshots] [solo|room]
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
shots = sys.argv[2] if len(sys.argv) > 2 else None
parts = sys.argv[3:] or ['solo', 'room']
errors, results = [], []

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['ghost-maze']));
"""
KEY = {'N': 'ArrowUp', 'E': 'ArrowRight', 'S': 'ArrowDown', 'W': 'ArrowLeft'}
WASD = {'N': 'w', 'E': 'd', 'S': 's', 'W': 'a'}
BACK = {'N': 'S', 'S': 'N', 'E': 'W', 'W': 'E'}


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
        pg.screenshot(path=f'{shots}/{name}.png', full_page=True)


def phase(pg):
    return pg.locator('.gm-board').get_attribute('data-phase')


def at(pg):
    return int(pg.locator('.gm-pip').get_attribute('data-at'))


def exit_at(pg):
    return int(pg.locator('.gm-exit').get_attribute('data-exit'))


def score(pg):
    return int(pg.locator('.score-value').first.inner_text())


def result(pg):
    return pg.locator('.ice-result').inner_text() if pg.locator('.ice-result').count() else ''


def by_key(pg, d):
    pg.keyboard.press(KEY[d])


def by_wasd(pg, d):
    pg.keyboard.press(WASD[d])


def by_pad(pg, d):
    pg.locator(f'.gm-pad-btn[data-dir={d}]').click()


def by_square(pg, d):
    pg.locator(f'.gm-tap[data-go={d}]').click()


def explore(pg, size, go, stop_after_bump=False):
    """Finds the exit blind. Returns the bumps it made; never tries an edge, which it can see"""
    goal = exit_at(pg)
    seen, stack, bumps = {at(pg)}, [], 0
    while phase(pg) == 'walk':
        c = at(pg)
        r, k = divmod(c, size)
        gr, gk = divmod(goal, size)
        ways = [(d, r + y, k + x) for d, y, x in (('N', -1, 0), ('E', 0, 1), ('S', 1, 0), ('W', 0, -1))]
        ways = [(abs(gr - y) + abs(gk - x), d, y * size + x) for d, y, x in ways if 0 <= y < size and 0 <= x < size and y * size + x not in seen]
        moved = False
        for _, d, to in sorted(ways):
            go(pg, d)
            if phase(pg) != 'walk' or at(pg) == to:
                seen.add(to)
                stack.append(d)
                moved = True
                break
            bumps += 1
            if stop_after_bump:
                return bumps
        if not moved:
            go(pg, BACK[stack.pop()])
    return bumps


def bump_words(n):
    return 'no bumps' if n == 0 else '1 bump' if n == 1 else f'{n} bumps'


def next_round(pg):
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')
    pg.wait_for_selector('.gm-board[data-phase=walk]')


with sync_playwright() as p:
    b = p.chromium.launch()

    if 'solo' in parts:
        ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US')
        ctx.add_init_script(INIT)
        ctx.set_default_timeout(8000)

        # ---------- Setup ----------
        pg = open_page(ctx)
        pg.goto(base + '/play/ghost-maze?depth=mid')
        clock = pg.get_by_role('group', name='Seconds to get out', exact=True)
        check('setup offers 45, 60 or 90 seconds, 60 by default', eventually(pg, lambda: clock.locator('input[type=radio]').count() == 3 and clock.locator('input[value="60"]').is_checked()))
        rounds = pg.get_by_role('group', name='Rounds', exact=True)
        check('3, 5 or 8 rounds, 5 by default', rounds.locator('input[type=radio]').count() == 3 and rounds.locator('input[value="5"]').is_checked())
        clock.locator('label', has_text='45').click()
        rounds.locator('label', has_text='3').click()
        check('the clock goes in the link', eventually(pg, lambda: 'time=45' in pg.url))
        pg.click('button:has-text("Start")')

        # ---------- Round 1: bumps, a pause, then out by keys ----------
        pg.wait_for_selector('.gm-board[data-phase=walk]')
        check('a 6 by 6 maze', pg.locator('.gm-square').count() == 36)
        start = at(pg)
        check('Pip starts in a corner', start in (0, 5, 30, 35))
        check('the exit is flagged, away from the start', exit_at(pg) != start)
        check('no wall shows', pg.locator('.gm-wall, .gm-lit, .gm-hit, .gm-route').count() == 0)
        check('only the start is walked', pg.locator('.gm-trail').count() == 1)
        tally = lambda: pg.locator('.gm-bumps').inner_text()
        check('no bumps yet, the exit worth 10', tally() == 'No bumps' and pg.locator('.gm-worth').inner_text() == 'The exit is worth 10')
        check('the board says where you are and where the exit is', re.search(r'You are at Row \d, column \d\. The exit is at Row \d, column \d', pg.locator('[data-maze]').get_attribute('aria-label')) is not None)

        # The outer edge beside a corner is a wall for sure
        edge = 'N' if start < 6 else 'S'
        pg.keyboard.press(KEY[edge])
        check('a wall lights where Pip hit it, and he stays put', pg.locator(f'.gm-lit[data-wall="{start}{edge}"]').count() == 1 and at(pg) == start)
        check('the bump counts, and at mid the first is free', tally() == '1 bump' and pg.locator('.gm-worth').inner_text() == 'The exit is worth 10')
        check('screen readers hear which side', ('Wall above' if edge == 'N' else 'Wall below') in pg.locator('.gm-tally [aria-live]').inner_text())
        shot(pg, 'bump')
        check('the wall fades within about a second', eventually(pg, lambda: pg.locator('.gm-lit').count() == 0, 1500))
        pg.keyboard.down(KEY[edge])
        pg.keyboard.down(KEY[edge])
        pg.keyboard.down(KEY[edge])
        pg.keyboard.up(KEY[edge])
        check('holding a key bumps once; the same wall counts again', tally() == '2 bumps')

        pg.keyboard.press('p')
        check('pausing hides the maze', eventually(pg, lambda: pg.locator('.gm-hidden').count() == 1 and pg.locator('[data-maze]').count() == 0))
        pg.keyboard.press(KEY[edge])
        pg.click('button:has-text("Resume")')
        check('a key while paused does nothing', eventually(pg, lambda: tally() == '2 bumps'))

        bumps = 2 + explore(pg, 6, by_key)
        r = result(pg)
        want = max(2, 10 - bumps // 2)
        check(f'out, with the bumps counted right ({r})', re.match(rf'Out in [\d.]+ s, {bump_words(bumps)}, \+{want}\b', r) is not None)
        check('the score is 10 less a point per two bumps, at least 2', score(pg) == want)
        check('the reveal shows the walls, the ones hit and the way out', all(pg.locator(s).count() == 1 for s in ('.gm-wall', '.gm-hit', '.gm-route')) and pg.locator('.gm-key li').count() == 3)
        pg.wait_for_timeout(250)
        shot(pg, 'reveal')
        pg.keyboard.press('ArrowUp')
        check('no more moves', at(pg) == exit_at(pg) and pg.locator('.gm-pad').count() == 0)
        next_round(pg)

        # ---------- Round 2: out by tapping squares ----------
        before = score(pg)
        bumps = explore(pg, 6, by_square)
        check(f'tapping the squares beside Pip walks too ({result(pg)})', f'{bump_words(bumps)}, +{max(2, 10 - bumps // 2)}' in result(pg) and score(pg) == before + max(2, 10 - bumps // 2))
        next_round(pg)

        # ---------- Round 3: the clock runs out ----------
        before = score(pg)
        by_pad(pg, 'N')
        check('time up scores nothing and says how far it was', eventually(pg, lambda: re.match(r'Time\. The exit was \d+ squares? away, \+0', result(pg)) is not None, 50000) and score(pg) == before)
        check('the walls show anyway', pg.locator('.gm-wall').count() == 1)
        shot(pg, 'timeup')
        pg.wait_for_timeout(300)
        pg.click('.ice-reveal button')
        check('results show', eventually(pg, lambda: pg.locator('#results-title').is_visible()))
        check('results name the setup', '45 s to get out' in pg.locator('.results-kicker').inner_text())
        best = pg.evaluate("JSON.parse(localStorage.getItem('xentinel-scores')).state.best")
        check('best is kept per setup', any(k.startswith('ghost-maze') and '45' in k for k in best))

        # ---------- Shallow, reduced motion ----------
        calm = b.new_context(viewport={'width': 1280, 'height': 720}, locale='id-ID', reduced_motion='reduce', color_scheme='light')
        calm.add_init_script(INIT)
        pg = open_page(calm)
        pg.goto(base + '/play/ghost-maze?depth=shallow')
        pg.locator('.btn-primary').first.click()
        pg.wait_for_selector('.gm-board[data-phase=walk]')
        check('shallow: a 5 by 5 maze', pg.locator('.gm-square').count() == 25)
        pg.keyboard.press('ArrowUp' if at(pg) < 5 else 'ArrowDown')
        pg.wait_for_timeout(300)
        lit = pg.locator('.gm-lit')
        check('with reduced motion a bumped wall still shows', lit.count() == 1 and lit.evaluate('e => getComputedStyle(e).opacity') == '1')
        pad = pg.locator('.gm-pad').bounding_box()
        check('the arrows fit a short laptop screen', pad['y'] + pad['height'] <= 720)
        shot(pg, 'short')
        explore(pg, 5, by_wasd)
        check('W A S D walks out too', phase(pg) == 'reveal')

        # ---------- Deep, on a phone ----------
        phone = b.new_context(viewport={'width': 390, 'height': 844}, locale='en-US', is_mobile=True, has_touch=True)
        phone.add_init_script(INIT)
        mp = open_page(phone)
        mp.goto(base + '/play/ghost-maze?depth=deep')
        mp.click('button:has-text("Start")')
        mp.wait_for_selector('.gm-board[data-phase=walk]')
        check('deep: a 7 by 7 maze', mp.locator('.gm-square').count() == 49)
        box = mp.locator('.gm-tap').first.bounding_box()
        check(f'squares are big enough to tap ({box["width"]:.0f} px)', box['width'] >= 44)
        pad = mp.locator('.gm-pad').bounding_box()
        check(f'the arrows are on screen without scrolling ({pad["y"] + pad["height"]:.0f} of 844)', pad['y'] + pad['height'] <= 844)
        check('no sideways scroll', mp.evaluate('document.documentElement.scrollWidth <= innerWidth'))
        explore(mp, 7, by_pad, stop_after_bump=True)
        shot(mp, 'phone')
        explore(mp, 7, by_pad)
        check('the arrow buttons walk out', phase(mp) == 'reveal' and result(mp).startswith('Out in'))
        shot(mp, 'phone-reveal')

        # ---------- Accessibility ----------
        for scheme in ('light', 'dark'):
            ax = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US', color_scheme=scheme, bypass_csp=True)
            ax.add_init_script(INIT)
            q = open_page(ax)
            q.goto(base + '/play/ghost-maze?depth=shallow')
            q.click('button:has-text("Start")')
            q.wait_for_selector('.gm-board[data-phase=walk]')
            q.add_script_tag(path='node_modules/axe-core/axe.min.js')
            run = "axe.run().then(r => r.violations.map(v => v.id + ': ' + v.nodes[0].target))"
            bad = q.evaluate(run)
            explore(q, 5, by_key)
            q.wait_for_timeout(400)
            bad += q.evaluate(run)
            check(f'no accessibility violations, {scheme} {bad or ""}', not bad)

    if 'room' in parts:
        ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US')
        ctx.add_init_script(INIT)
        ctx.set_default_timeout(8000)
        host = open_page(ctx)
        host.goto(base + '/rooms?game=ghost-maze')
        host.get_by_role('group', name='Depth', exact=True).locator('label', has_text='Mid').click()
        host.fill('#create-name', 'Ana')
        host.click('button:has-text("Open room")')
        host.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
        code = re.search(r'room=([A-Z0-9]{6})', host.url).group(1)
        host.get_by_role('group', name='Seconds to get out', exact=True).locator('label', has_text='45').click()
        guest = open_page(ctx)
        guest.goto(f'{base}/rooms?join={code}')
        guest.fill('#join-name', 'Budi')
        guest.click('button:has-text("Join room")')
        guest.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
        check('guest sees the setup', eventually(guest, lambda: '45 s to get out' in guest.locator('.lobby-game').inner_text()))
        eventually(host, lambda: host.locator('button:has-text("Start game")').is_enabled())
        # The guest is a phone, left scrolled to the bottom of the lobby
        guest.set_viewport_size({'width': 390, 'height': 844})
        guest.evaluate('scrollTo(0, document.body.scrollHeight)')
        host.click('button:has-text("Start game")')
        for pg in (host, guest):
            pg.wait_for_selector('.gm-board[data-phase=walk] .gm-pad', timeout=20000)
        def in_view():
            top, end = guest.locator('.gm-grid').bounding_box(), guest.locator('.gm-pad').bounding_box()
            return top['y'] >= 64 and end['y'] + end['height'] <= 844
        check('a phone scrolled away gets the whole maze and its arrows in view', eventually(guest, in_view, 1500))
        shot(guest, 'room-phone')
        check('no buzzer where everyone walks', host.locator('.buzzer').count() + guest.locator('.buzzer').count() == 0)
        check('both phones have the same start and exit', at(host) == at(guest) and exit_at(host) == exit_at(guest))

        # The host finds the way out with at least one bump; the guest then walks it clean
        way = []
        start = at(host)
        by_key(host, 'N' if start < 6 else 'S')
        done = lambda: host.locator('.gm-pad').count() == 0
        goal = exit_at(host)
        seen, bumps = {start}, 1
        while not done():
            c = at(host)
            r, k = divmod(c, 6)
            options = [(d, r + y, k + x) for d, y, x in (('N', -1, 0), ('E', 0, 1), ('S', 1, 0), ('W', 0, -1))]
            moved = False
            for d, y, x in options:
                to = y * 6 + x
                if not (0 <= y < 6 and 0 <= x < 6) or to in seen:
                    continue
                by_key(host, d)
                if at(host) == to:
                    seen.add(to)
                    way.append(d)
                    moved = True
                    break
                bumps += 1
            if not moved:
                by_key(host, BACK[way.pop()])
            if at(host) == goal:
                eventually(host, done, 1000)
        check('getting out sends the walk and waits', 'You are out. Waiting for the others' in host.locator('.ice-status').inner_text())
        check('the walls stay dark while others walk', host.locator('.gm-wall').count() == 0 and at(host) == goal)
        check('it says how many are in', eventually(host, lambda: '1 of 2 answered' in host.locator('.ice-status').inner_text()))
        check('one player moving never moves the other', at(guest) == start)
        for d in way:
            by_key(guest, d)
        check('the same way leads out on the other phone, so everyone is revealed', eventually(guest, lambda: guest.locator('.gm-rank').count() == 2))
        rows = guest.locator('.gm-rank')
        check('fewest bumps ranks first, though slower', rows.first.locator('.gm-rank-name').inner_text() == 'Budi (you)')
        how = guest.locator('.gm-rank-how').all_inner_texts()
        check(f'rows give bumps and time {how}', re.match(r'No bumps, \d+\.\d s$', how[0]) and re.match(rf'{bumps} bumps?, \d+\.\d s$', how[1]))
        pts = max(2, 10 - bumps // 2)
        check('points: 10 clean, less one per two bumps', rows.locator('.gm-rank-points').all_inner_texts() == ['+10', f'+{pts}'])
        check('each phone is told its own', 'no bumps, +10' in result(guest) and f', +{pts}' in result(host))
        check('the walls show on every phone', host.locator('.gm-wall').count() == 1 and guest.locator('.gm-wall').count() == 1)
        check('Pip names the best', eventually(guest, lambda: '2 got out. Budi did best: no bumps.' in (guest.locator('.room-pip .speech-line').first.text_content() or '')))
        shot(guest, 'room')

        # Round 2: nobody gets out
        host.click('button:has-text("Next round now")')
        check('next round starts on every phone', eventually(guest, lambda: guest.locator('.gm-pad').count() == 1 and '2 of 5' in guest.locator('.match-head').inner_text()))
        check('time up sends both walks', eventually(guest, lambda: guest.locator('.gm-rank').count() == 2, 50000))
        check('nobody scores, and rows say how far', all(re.match(r'\d+ squares away', x) for x in guest.locator('.gm-rank-how').all_inner_texts()) and '+0' in result(guest))
        check('Pip says nobody got out', eventually(guest, lambda: 'Nobody got out' in (guest.locator('.room-pip .speech-line').first.text_content() or '')))
        host.click('button:has-text("End game")')
        check('ending the game shows results everywhere', eventually(guest, lambda: guest.locator('[data-room-phase="results"]').count() == 1))

    b.close()

print()
print('console errors:', errors or 'none')
fails = [r for r in results if r.startswith('FAIL')]
print(f'{len(results) - len(fails)}/{len(results)} passed')
sys.exit(1 if fails or errors else 0)
