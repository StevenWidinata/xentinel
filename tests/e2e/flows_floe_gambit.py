"""Floe Gambit, played for real: solo, and in a room of two phones.

Every question is worked out from what the screen says (its labels, as a screen reader has
them), and the browser's clock is a stand-in so waiting takes no time. The parts can run
side by side, three or so at a time: name one of them last. The room parts run in real time
and need a build with VITE_ROOMS_LOCAL=1 and no Supabase keys.

    npx vite build && npx vite preview --port 4179
    python tests/e2e/flows_floe_gambit.py http://localhost:4179 [folder for screenshots] [asks|duel|lost|clocks|phone|axe|room|roomclock|roomaway]
"""
import re
import sys
import time
from playwright.sync_api import sync_playwright

base = sys.argv[1]
shots = sys.argv[2] if len(sys.argv) > 2 else None
parts = sys.argv[3:] or ['asks', 'duel', 'lost', 'clocks', 'phone', 'axe', 'room', 'roomclock', 'roomaway']
errors, results = [], []


def check(name, cond):
    results.append(('PASS' if cond else 'FAIL') + '  ' + name)
    print(results[-1], flush=True)


def shot(pg, name):
    if shots:
        pg.screenshot(path=f'{shots}/fg-{name}.png', full_page=True)


def cells(says):
    return {(int(c), int(r)) for r, cs in re.findall(r'Row (\d+): columns ([\d, ]+)', says) for c in re.findall(r'\d+', cs)}


def turns(shape):
    out = set()
    for _ in range(4):
        shape = {(-y, x) for x, y in shape}
        x0, y0 = min(x for x, _ in shape), min(y for _, y in shape)
        out.add(frozenset((x - x0, y - y0) for x, y in shape))
    return out


def cube_from(net):
    """Rolls a blank cube over the net, seen from behind, then gives every way it can stand: top, front, right"""
    roll = {(1, 0): lambda c: (c[4], c[5], c[2], c[3], c[1], c[0]), (-1, 0): lambda c: (c[5], c[4], c[2], c[3], c[0], c[1]),
            (0, -1): lambda c: (c[2], c[3], c[1], c[0], c[4], c[5]), (0, 1): lambda c: (c[3], c[2], c[0], c[1], c[4], c[5])}
    squares = {(-int(x), int(r)): s for r, row in re.findall(r'Row (\d+): ([^.]+)', net) for s, x in re.findall(r'(\w+) in column (\d+)', row)}
    got, seen, todo = {}, set(), [(next(iter(squares)), tuple(range(6)))]
    while todo:
        at, c = todo.pop()
        if at in seen:
            continue
        seen.add(at)
        got[c[1]] = squares[at]
        todo += [((at[0] + d[0], at[1] + d[1]), f(c)) for d, f in roll.items() if (at[0] + d[0], at[1] + d[1]) in squares]
    stands, todo = set(), [tuple(got[i] for i in range(6))]
    while todo:
        c = todo.pop()
        if c not in stands:
            stands.add(c)
            todo += [f(c) for f in roll.values()]
    return {(c[0], c[2], c[5]) for c in stands}


def solve(pg):
    """The kind of question on screen, and every choice that fits"""
    kind = pg.locator('.fg-prompt').get_attribute('data-kind')
    says = pg.locator('.fg-prompt > svg').get_attribute('aria-label')
    choices = [c.split(': ', 1)[1] for c in pg.locator('.fg-choice').evaluate_all('es => es.map(e => e.getAttribute("aria-label"))')]
    if kind == 'blocks':
        fits = [int(c) == sum(map(int, re.findall(r'\d+', says.split(': ')[1]))) for c in choices]
    elif kind == 'cube':
        stands = cube_from(says)
        fits = [re.match(r'(\w+) on top, (\w+) on the front left, (\w+) on', c).groups() in stands for c in choices]
    else:
        fits = [bool(turns(cells(c)) & turns(cells(says))) for c in choices]
    return kind, [i for i, f in enumerate(fits) if f]


phase = lambda pg: pg.locator('.fg-board').get_attribute('data-phase')
status = lambda pg: pg.locator('.fg-status').inner_text()
count = lambda pg: pg.locator('.fg-count').inner_text()
sides = lambda pg: pg.locator('.fg-side').all_inner_texts()
score = lambda pg: int(pg.locator('.score-value').first.inner_text())
floe = lambda pg, x, y: pg.locator(f'.fg-floe[aria-label^="Column {x}, row {y}:"]')


def pieces(pg):
    """Who stands where: {(side, rank): (x, y)}"""
    out = {}
    for label in pg.locator('.fg-floe').evaluate_all('es => es.map(e => e.getAttribute("aria-label"))'):
        if m := re.match(r'Column (\d), row (\d): (your|\w+’s) (\w+)', label):
            out[(m[3] == 'your', m[4])] = (int(m[1]), int(m[2]))
    return out


def until(pg, *want, step=200, most=70000):
    for _ in range(most // step):
        if phase(pg) in want:
            return phase(pg)
        pg.clock.run_for(step)
    return phase(pg)


def reach(pg, x, y):
    """Taps a penguin and reads the floes it lights"""
    floe(pg, x, y).click()
    return {tuple(map(int, re.match(r'Column (\d), row (\d)', l).groups())): 'open floe' not in l
            for l in pg.locator('.fg-floe[data-to]').evaluate_all('es => es.map(e => e.getAttribute("aria-label"))')}


def hunt(pg):
    """A move for the glider, which slides along to the leader and takes it; for the others only once it is gone"""
    ps = pieces(pg)
    leader = ps[(False, 'leader')]
    best = None
    for (mine, rank), at in ps.items():
        if not mine or (rank != 'glider' and (True, 'glider') in ps):
            continue
        for to, takes in reach(pg, *at).items():
            v = 100 if to == leader else 10 if takes else 0
            v -= (abs(to[0] - leader[0]) + abs(to[1] - leader[1])) * 0.5 + (3 if rank == 'leader' else 0)
            if best is None or v > best[0]:
                best = (v, at, to)
        floe(pg, *at).click()
    return best[1], best[2]


with sync_playwright() as p:
    b = p.chromium.launch()

    def play(query, settings='', **kw):
        ctx = b.new_context(**{'viewport': {'width': 1280, 'height': 900}, 'locale': 'en-US', 'bypass_csp': True, **kw})
        ctx.add_init_script("localStorage.setItem('xentinel-settings', JSON.stringify({ state: { countdown: false, muted: true, %s }, version: 2 })); localStorage.setItem('xentinel-seen-howto', JSON.stringify(['floe-gambit']));" % settings)
        ctx.set_default_timeout(8000)
        pg = ctx.new_page()
        pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.clock.install()
        pg.goto(f'{base}/play/floe-gambit?mode=solo&{query}')
        pg.wait_for_selector('.setup-actions .btn-primary')
        return pg

    def start(pg):
        pg.locator('.setup-actions .btn-primary').click()
        pg.wait_for_selector('.fg-board')
        return pg

    if 'asks' in parts:
        pg = play('depth=mid')
        kinds = pg.get_by_role('group', name='Questions that earn a move')
        check('setup offers four kinds, all on', kinds.locator('input:checked').count() == 4)
        shot(pg, 'setup')
        for depth in ('shallow', 'mid', 'deep'):
            pg = start(play(f'depth={depth}&time=45'))
            seen, single = [], True
            for i in range(8):
                kind, fits = solve(pg)
                seen.append(kind)
                single = single and len(fits) == 1
                if depth != 'mid' and i < 4:
                    pg.wait_for_timeout(120)
                    shot(pg, f'ask-{depth}-{kind}')
                # A wrong answer, so the board stays as it is unless Pip moves
                pg.keyboard.press(str((fits[0] + 1) % 4 + 1))
                until(pg, 'between', 'over')
                if phase(pg) == 'over':
                    break
                right = pg.locator('.fg-choice[data-state=right]').get_attribute('aria-label')
                single = single and right.startswith(f'{fits[0] + 1}:')
                until(pg, 'ask', 'over')
                if phase(pg) == 'over':
                    break
            check(f'{depth}: one answer fits each question, and it is the one marked right {seen}', single and len(set(seen)) == 4)

    if 'duel' in parts:
        pg = start(play('depth=shallow&time=45&rounds=3'))
        check('eight penguins, mine on the left', len(pieces(pg)) == 8 and all((x == 1) == mine and x in (1, 7) for (mine, _), (x, _) in pieces(pg).items()))
        check('the hopper jumps, the glider slides', set(reach(pg, *pieces(pg)[(True, 'hopper')])) == {(2, 1), (3, 2), (3, 4)} and 'jumps two floes' in pg.locator('.fg-caption').inner_text())
        check('a rival can be looked at, but not moved', len(reach(pg, *pieces(pg)[(False, 'glider')])) > 0 and '-' not in pg.locator('.fg-floe[data-to]').first.get_attribute('data-to'))
        before = pieces(pg)
        pg.locator('.fg-floe[data-to]').first.click()
        check('and nobody moves before earning it', pieces(pg) == before)
        kind, fits = solve(pg)
        pg.keyboard.press(str(fits[0] + 1))
        check('the first right answer earns the move', phase(pg) == 'move' and 'Make your move' in status(pg) and 'Your move' in sides(pg)[0])
        check('and the keys go to the board', 'fg-floe' in pg.evaluate('document.activeElement.className'))
        # By keyboard: the leader starts in focus, then steps right
        pg.keyboard.press('Enter')
        n = pg.locator('.fg-floe[data-to]').count()
        pg.wait_for_timeout(100)
        shot(pg, 'move')
        pg.keyboard.press('ArrowRight')
        pg.keyboard.press('Enter')
        check(f'arrows and Enter move the leader ({n} floes in reach)', n == 3 and pieces(pg)[(True, 'leader')] == (2, before[(True, 'leader')][1]) and phase(pg) == 'between')
        until(pg, 'ask')
        check('the next question follows', count(pg) == 'Question 2 of 30')
        for _ in range(29):
            if phase(pg) == 'over':
                break
            _, fits = solve(pg)
            pg.locator('.fg-choice').nth(fits[0]).click()
            if phase(pg) == 'move':
                at, to = hunt(pg)
                floe(pg, *at).click()
                floe(pg, *to).click()
            until(pg, 'ask', 'over')
        said = pg.locator('.ice-result').inner_text()
        check(f'answering first every time wins ({said}; {phase(pg)}, score {score(pg)}, {pg.locator(".fg-title").inner_text()})', phase(pg) == 'over' and 'You won the duel' in pg.locator('.fg-title').inner_text() and 'You took Pip’s leader, +1' in said and score(pg) == int(said.split('+')[1]))
        pg.wait_for_timeout(700)
        shot(pg, 'won')
        won = score(pg)
        pg.keyboard.press('Enter')
        check('a second duel starts from home', phase(pg) == 'ask' and len(pieces(pg)) == 8 and score(pg) == won)

    if 'lost' in parts:
        pg = start(play('depth=deep&time=20'))
        until(pg, 'over', step=2000, most=900000)
        said = pg.locator('.ice-result').inner_text()
        check(f'doing nothing loses it, for no points ({said})', 'Pip won' in pg.locator('.fg-title').inner_text() and '+' not in said and score(pg) == 0)
        shot(pg, 'lost')

    if 'clocks' in parts:
        pg = start(play('depth=deep&time=45'))
        # Wrong: Pip gets the question soon after
        _, fits = solve(pg)
        pg.keyboard.press(str((fits[0] + 1) % 4 + 1))
        check('a wrong answer sits out', 'Sits this one out' in sides(pg)[0] and pg.locator('.fg-choice[data-state=wrong]').count() == 1 and phase(pg) == 'ask')
        check('without giving the right one away', pg.locator('.fg-choice[data-state=right]').count() == 0)
        pg.keyboard.press(str(fits[0] + 1))
        check('and a second try counts for nothing', phase(pg) == 'ask')
        pg.clock.run_for(1700)
        check('Pip answers soon after', phase(pg) in ('pip', 'between'))
        until(pg, 'ask')
        # An earned move is lost after 20 s
        _, fits = solve(pg)
        pg.keyboard.press(str(fits[0] + 1))
        was = pieces(pg)
        pg.clock.run_for(19000)
        check('the move waits', phase(pg) == 'move')
        pg.clock.run_for(1300)
        check('20 s without a move loses it', phase(pg) == 'between' and 'That move is gone' in status(pg) and pieces(pg) == was)
        until(pg, 'ask')
        # Pausing
        i, clk = count(pg), pg.locator('.ice-clock').inner_text()
        pg.locator('.hud-btn[aria-label=Pause]').click()
        check('pausing hides the question', pg.locator('.fg-choice, .fg-prompt').count() == 0)
        pg.clock.run_for(60000)
        pg.click('button:has-text("Resume")')
        check('and holds the clock, for Pip too', count(pg) == i and abs(int(pg.locator('.ice-clock').inner_text()) - int(clk)) <= 1 and phase(pg) == 'ask')
        check('Pip answers first when left alone', until(pg, 'pip', most=200000) == 'pip')
        pg.wait_for_timeout(100)
        shot(pg, 'pip')

    if 'phone' in parts:
        for w, lang in ((390, 'en-US'), (320, 'id-ID')):
            for kind in 'tcgb':
                pg = start(play(f'depth=deep&kinds={kind}', viewport={'width': w, 'height': 844}, is_mobile=True, has_touch=True, locale=lang))
                pg.wait_for_timeout(250)
                ok = pg.evaluate("document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.fg-choice')].every(e => { const r = e.getBoundingClientRect(); return [...e.querySelectorAll('svg, .fg-num')].every(s => { const q = s.getBoundingClientRect(); return q.left >= r.left && q.right <= r.right && q.top >= r.top && q.bottom <= r.bottom }) }) && [...document.querySelectorAll('.fg-prompt > svg')].every(s => { const q = s.getBoundingClientRect(), r = s.parentElement.getBoundingClientRect(); return q.width > 60 && q.left >= r.left && q.right <= r.right && q.top >= r.top && q.bottom <= r.bottom })")
                check(f'{w} {lang} {kind}: pictures fit their places', ok)
                shot(pg, f'phone-{w}-{kind}')
            size = pg.locator('.fg-floe').first.bounding_box()['width']
            off = pg.evaluate("[...document.querySelectorAll('.fg-piece')].filter(e => { const r = e.getBoundingClientRect(), cx = r.x + r.width / 2, cy = r.y + r.height / 2; return ![...document.querySelectorAll('.fg-floe')].some(f => { const q = f.getBoundingClientRect(); return Math.hypot(q.x + q.width / 2 - cx, q.y + q.height / 2 - cy) < 2 }) }).length")
            check(f'{w}: floes are {size:.0f} px, and every penguin stands on one', size >= (44 if w == 390 else 34) and off == 0)

        # A short phone, where the board and the question do not both fit
        pg = start(play('depth=mid&time=45&kinds=t', settings="motion: 'reduced'", viewport={'width': 390, 'height': 680}, is_mobile=True, has_touch=True))
        seen = lambda s: pg.evaluate("s => [...document.querySelectorAll(s)].every(e => { const r = e.getBoundingClientRect(); return r.top >= 128 && r.bottom <= innerHeight })", s)
        pg.wait_for_timeout(200)
        check('short phone: the question is in view', seen('.fg-choice, .fg-title'))
        _, fits = solve(pg)
        pg.locator('.fg-choice').nth(fits[0]).tap()
        pg.wait_for_timeout(200)
        check('short phone: the board comes into view to move', phase(pg) == 'move' and seen('.fg-floe'))
        floe(pg, *pieces(pg)[(True, 'glider')]).tap()
        pg.locator('.fg-floe[data-to]').last.tap()
        until(pg, 'ask')
        pg.wait_for_timeout(200)
        check('short phone: and the next question after it', seen('.fg-choice, .fg-title'))

    if 'axe' in parts:
        for theme in ('ice', 'deep'):
            pg = play('depth=mid&time=45', settings=f"theme: '{theme}', motion: 'reduced'")
            pg.add_script_tag(path='node_modules/axe-core/axe.min.js')

            def audit():
                # axe waits on timers, so the stand-in clock is moved along a little while it works
                pg.evaluate("window.__axe = null; void axe.run().then(r => { window.__axe = r.violations.map(v => v.id + ': ' + v.nodes[0].target) })")
                for _ in range(100):
                    if (found := pg.evaluate('window.__axe')) is not None:
                        return found
                    pg.clock.run_for(10)
                    time.sleep(0.05)
                return ['axe never finished']

            bad = [audit()]
            start(pg)
            for i in range(4):
                bad.append(audit())
                _, fits = solve(pg)
                if phase(pg) == 'ask' and not i:
                    pg.keyboard.press(str(fits[0] + 1))
                    pg.keyboard.press('Enter')
                    bad.append(audit())
                    pg.wait_for_timeout(100)
                    shot(pg, f'{theme}-move')
                    pg.keyboard.press('ArrowRight')
                    pg.keyboard.press('Enter')
                elif phase(pg) == 'ask':
                    pg.keyboard.press(str((fits[0] + 1) % 4 + 1))
                until(pg, 'between', 'over')
                bad.append(audit())
                until(pg, 'ask', 'over')
            check(f'no accessibility violations, {theme} {[x for x in bad if x][:3] or ""}', all(x == [] for x in bad))

    def open_room(time_='45', rounds='3', depth='Shallow'):
        """Ana hosts on a desktop, Budi joins on a phone"""
        ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US', bypass_csp=True)
        ctx.add_init_script("if (!localStorage.getItem('xentinel-settings')) localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, motion: 'reduced' }, version: 2 }))")
        ctx.set_default_timeout(9000)
        host = page(ctx)
        host.goto(f'{base}/rooms?game=floe-gambit')
        host.get_by_role('group', name='Depth', exact=True).locator('label', has_text=depth).click()
        host.fill('#create-name', 'Ana')
        host.click('button:has-text("Open room")')
        host.wait_for_selector('[data-room-phase=lobby]')
        host.get_by_role('group', name='Seconds to answer').locator('label', has_text=time_).click()
        host.get_by_role('group', name='Rounds', exact=True).locator('label', has_text=rounds).first.click()
        code = re.search(r'room=(\w{6})', host.url).group(1)
        guest = join(ctx, code, 'Budi')
        host.click('button:has-text("Start game"):enabled')
        for pg in (host, guest):
            pg.wait_for_selector('.fg-board[data-phase=ask]')
        return ctx, code, host, guest

    def page(ctx):
        pg = ctx.new_page()
        pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        pg.on('pageerror', lambda e: errors.append(str(e)))
        return pg

    def join(ctx, code, name):
        pg = page(ctx)
        pg.set_viewport_size({'width': 390, 'height': 844})
        pg.goto(f'{base}/rooms?join={code}')
        pg.fill('#join-name', name)
        pg.click('button:has-text("Join room")')
        pg.wait_for_selector('[data-room-phase]')
        return pg

    def soon(pg, fn, most=6000):
        for _ in range(most // 100):
            try:
                if fn():
                    return True
            except Exception:
                pass
            pg.wait_for_timeout(100)
        return False

    seat = lambda pg, who: int(pg.locator('.room-scores .seat', has_text=who).locator('.seat-score').inner_text().split()[0])
    flip = lambda ps: {(not mine, rank): (8 - x, 5 - y) for (mine, rank), (x, y) in ps.items()}
    pick = lambda pg, i: pg.locator('.fg-choice').nth(i).click()

    if 'room' in parts:
        ctx, code, ana, budi = open_room()
        check('both phones get the same question', solve(ana) == solve(budi) and ana.locator('.fg-prompt > svg').get_attribute('aria-label') == budi.locator('.fg-prompt > svg').get_attribute('aria-label'))
        check('each sees their own home on the left', all(len(pieces(p)) == 8 and all((x == 1) == mine for (mine, _), (x, _) in pieces(p).items()) for p in (ana, budi)))
        budi.wait_for_timeout(300)
        shot(ana, 'room-ask')
        shot(budi, 'room-ask-phone')
        _, fits = solve(budi)
        pick(budi, (fits[0] + 1) % 4)
        check('a wrong answer sits out, on both phones', soon(ana, lambda: 'Sits this one out' in sides(ana)[1]) and 'Ana can still take it' in status(budi) and budi.locator('.fg-choice[data-state=right]').count() == 0)
        pick(ana, fits[0])
        check('the other earns the move', soon(budi, lambda: phase(budi) == 'move') and phase(ana) == 'move' and 'Make your move' in status(ana) and 'Ana had it first' in status(budi) and 'Moving' in sides(budi)[1])
        budi.wait_for_timeout(300)
        shot(budi, 'room-theirs-phone')
        was = pieces(budi)
        reach(budi, *was[(True, 'glider')])
        budi.locator('.fg-floe[data-to]').first.click()
        check('only the one who earned it can move', pieces(budi) == was and phase(ana) == 'move')
        at, to = hunt(ana)
        floe(ana, *at).click()
        floe(ana, *to).click()
        check('the move lands on both phones, each from its own side', soon(budi, lambda: pieces(budi) != was and pieces(budi) == flip(pieces(ana))) and 'Ana moved' in status(budi))
        check('and the next question follows', soon(budi, lambda: count(budi) == 'Question 2 of 30' and phase(budi) == 'ask'))
        # Budi, the guest, answers first and moves by keyboard
        was = pieces(budi)
        _, fits = solve(budi)
        budi.keyboard.press(str(fits[0] + 1))
        got = soon(budi, lambda: phase(budi) == 'move' and 'fg-floe' in budi.evaluate('document.activeElement.className'))
        for key in ('Enter', 'ArrowRight', 'Enter'):
            budi.keyboard.press(key)
        check('the guest earns and makes a move too', got and soon(ana, lambda: pieces(ana) == flip(pieces(budi)) and pieces(budi) != was))
        soon(ana, lambda: count(ana) == 'Question 3 of 30' and phase(ana) == 'ask')
        was = pieces(budi)
        budi.reload()
        check('a reload keeps the seat and the board', soon(budi, lambda: pieces(budi) == was and count(budi) == 'Question 3 of 30', 9000))
        for _ in range(8):
            _, fits = solve(ana)
            pick(ana, fits[0])
            soon(ana, lambda: phase(ana) == 'move')
            at, to = hunt(ana)
            floe(ana, *at).click()
            floe(ana, *to).click()
            if soon(ana, lambda: phase(ana) in ('ask', 'over') and phase(ana) != 'move') and phase(ana) == 'over':
                break
        said = lambda pg: pg.locator('.fg-end').inner_text()
        points = seat(ana, 'Ana')
        check(f'taking the leader wins it on both phones ({points})', soon(budi, lambda: 'Ana won the duel' in said(budi)) and 'You took Budi’s leader' in said(ana) and f'+{points}' in said(budi) and points in (13, 14) and seat(budi, 'Budi') == 0)
        budi.wait_for_timeout(300)
        shot(ana, 'room-over')
        shot(budi, 'room-over-phone')
        check('the phone fits its width', budi.evaluate('document.documentElement.scrollWidth <= innerWidth'))
        ana.click('button:has-text("Next round now")')
        check('a second duel starts from home', soon(budi, lambda: phase(budi) == 'ask' and count(budi) == 'Question 1 of 30' and all((x == 1) == m for (m, _), (x, _) in pieces(budi).items())))
        # Both wrong
        _, fits = solve(ana)
        for pg in (ana, budi):
            pick(pg, (fits[0] + 1) % 4)
        check('both wrong moves nobody', soon(budi, lambda: 'Nobody had it' in status(budi)))
        ana.click('button:has-text("End game")')
        check('ending the game shows the winner', soon(budi, lambda: 'Ana' in budi.locator('#results-title').inner_text()))

    if 'roomclock' in parts:
        ctx, code, ana, budi = open_room('20', '1')
        ana.add_script_tag(path='node_modules/axe-core/axe.min.js')
        budi.add_script_tag(path='node_modules/axe-core/axe.min.js')
        run = "axe.run().then(r => r.violations.map(v => v.id + ': ' + v.nodes[0].target))"
        bad = ana.evaluate(run) + budi.evaluate(run)
        check('nobody answering ends the question', soon(ana, lambda: 'Time is up' in status(ana) and phase(ana) == 'between', 24000) and soon(budi, lambda: phase(budi) == 'between'))
        soon(budi, lambda: phase(budi) == 'ask')
        _, fits = solve(budi)
        pick(budi, fits[0])
        soon(ana, lambda: phase(ana) == 'move')
        bad += ana.evaluate(run) + budi.evaluate(run)
        check('a move not made in time is lost', soon(ana, lambda: phase(ana) == 'between' and 'Budi took too long' in status(ana), 24000) and soon(budi, lambda: 'That move is gone' in status(budi)))
        check(f'no accessibility violations in a room {bad or ""}', not bad)

    if 'roomaway' in parts:
        ctx, code, ana, budi = open_room()
        budi.close()
        check('someone gone is counted down', soon(ana, lambda: 'Away' in sides(ana)[1], 12000))
        shot(ana, 'room-away')
        cita = join(ctx, code, 'Cita')
        check('a newcomer watches', soon(cita, lambda: 'You joined mid-match' in status(cita)) and cita.locator('.fg-choice:not([aria-disabled])').count() == 0 and not any(m for m, _ in pieces(cita)))
        shot(cita, 'room-watch')
        check('then the duel goes to whoever stayed', soon(ana, lambda: 'The other player left, so the duel is yours, +14' in ana.locator('.fg-end').inner_text(), 20000) and seat(ana, 'Ana') == 14)
        check('and the match ends there', 'Show results' in ana.locator('.fg-end').inner_text() and soon(ana, lambda: ana.locator('#results-title').count() == 1, 12000))
        ctx, code, ana, budi = open_room()
        ana.close()
        check('the host leaving hands it to the guest, who wins', soon(budi, lambda: 'so the duel is yours' in budi.locator('.fg-end').inner_text(), 35000))

    b.close()

print(f"\n{sum(r.startswith('PASS') for r in results)}/{len(results)} passed; console errors: {errors[:3] or 'none'}")
sys.exit(any(r.startswith('FAIL') for r in results) or bool(errors))
