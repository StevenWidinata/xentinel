"""Star Siege, played for real: a room of three phones.

The test reads each puzzle's words off the page, solves it itself by trying everything,
and then answers right, wrong or not at all. The parts can run side by side: name one or
more last. Needs a build with VITE_ROOMS_LOCAL=1 and no Supabase keys, or with the keys and
Supabase up.

    python tests/e2e/flows_star_siege.py http://localhost:4179 [folder for screenshots] [play|knockout|clock|looks]
"""
import re
import sys
from itertools import permutations, product
from playwright.sync_api import sync_playwright

base = sys.argv[1]
shots = sys.argv[2] if len(sys.argv) > 2 else None
parts = sys.argv[3:] or ['play', 'knockout', 'clock', 'looks']
errors, results = [], []
sys.stdout.reconfigure(encoding='utf-8')


def check(name, cond):
    results.append(('PASS' if cond else 'FAIL') + '  ' + name)
    print(results[-1], flush=True)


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
        pg.screenshot(path=f'{shots}/ss-{name}.png', full_page=True)


def kind(pg):
    return pg.locator('.ss-board').get_attribute('data-kind')


def texts(pg, sel):
    return [x.strip() for x in pg.locator(sel).all_text_contents()]


def choices(pg):
    return texts(pg, '.ss-choice .visually-hidden')


def solve(pg):
    """The index of the right choice, worked out from the words on the page"""
    k, ask, hint, cs = kind(pg), pg.locator('.ss-ask').inner_text(), pg.locator('.ss-hint').inner_text(), choices(pg)
    if k == 'seats':
        people = pg.locator('.ss-names').inner_text().split(', ')
        rules = {
            r'(\w+) sits somewhere left of (\w+)': lambda at, n, a, b: at[a] < at[b],
            r'(\w+) and (\w+) sit side by side': lambda at, n, a, b: abs(at[a] - at[b]) == 1,
            r'(\w+) and (\w+) do not sit side by side': lambda at, n, a, b: abs(at[a] - at[b]) > 1,
            r'(\w+) sits at one end': lambda at, n, a: at[a] in (1, n),
            r'(\w+) does not sit at an end': lambda at, n, a: at[a] not in (1, n),
            r'(\w+) is not in seat (\d)': lambda at, n, a, s: at[a] != int(s),
        }
        clues = [next((fn, m.groups()) for pat, fn in rules.items() if (m := re.fullmatch(pat, c))) for c in texts(pg, '.ss-clues li')]
        fits = [row for row in permutations(people) if all(fn({p: i + 1 for i, p in enumerate(row)}, len(row), *g) for fn, g in clues)]
        found = {row[int(re.search(r'\d', ask)[0]) - 1] for row in fits}
    elif k == 'suspects':
        truths = 1 if 'Only one of the four is telling' in hint else 3 if 'is lying' in hint else 2
        who, quotes = texts(pg, '.ss-who'), texts(pg, '.ss-quote')

        def true(speaker, q, guilty):
            if q == 'It was not me':
                return guilty != speaker
            if m := re.fullmatch(r'It was not (\w+)', q):
                return guilty != m[1]
            if m := re.fullmatch(r'It was (\w+) or (\w+)', q):
                return guilty in m.groups()
            return guilty == re.fullmatch(r'It was (\w+)', q)[1]
        found = {g for g in who if sum(true(w, q, g) for w, q in zip(who, quotes)) == truths}
    elif k == 'scales':
        rows = [[{w: int(n) for n, w in re.findall(r'(\d+) × (\w+)', side)} for side in s.split(' balance ')] for s in texts(pg, '.ss-scale .visually-hidden')]
        items = sorted({w for r in rows for side in r for w in side} - {'pebble'})
        fits = [dict(zip(items, v), pebble=1) for v in product(range(1, 13), repeat=len(items))]
        fits = [w for w in fits if all(sum(n * w[i] for i, n in l.items()) == sum(n * w[i] for i, n in r.items()) for l, r in rows)]
        found = {str(w[re.search(r'as one (\w+)', ask)[1]]) for w in fits}
    elif k == 'lock':
        n, top = map(int, re.match(r'(\d) digits from 1 to (\d)', hint).groups())
        tries = []
        for li in texts(pg, '.ss-tries li'):
            code = re.search(r'Tried ([\d ]+):', li)[1].split()
            placed, moved = re.search(r'(\d) in the right place', li), re.search(r'(\d) right but', li.split(':')[1].replace('place', 'place '))
            tries.append((code, int(placed[1]) if placed else 0, int(moved[1]) if moved else 0))
        rate = lambda c, s: (sum(x == y for x, y in zip(c, s)), sum(x in s for x in c) - sum(x == y for x, y in zip(c, s)))
        found = {' '.join(c) for c in permutations([str(i + 1) for i in range(top)], n) if all(rate(t, c) == (p, m) for t, p, m in tries)}
    elif k == 'must':
        lines = [x.lower() for x in texts(pg, '.ss-clues li')]
        pairs = [('the lamp is lit', 'the lamp is dark'), ('the gate is open', 'the gate is shut'), ('the bell is ringing', 'the bell is silent'),
                 ('the flag is up', 'the flag is down'), ('the fire is burning', 'the fire is out'), ('the boat is in', 'the boat is away')]
        worlds = [set(w) for w in product(*pairs)]
        for line in lines:
            if m := re.fullmatch(r'if (.+), then (.+)', line):
                worlds = [w for w in worlds if m[1] not in w or m[2] in w]
            else:
                worlds = [w for w in worlds if line in w]
        found = {c for c in cs if worlds and all(c.lower() in w for w in worlds)}
    else:
        tiles = [re.fullmatch(r'(\d) × (\w+), (.+)', x).groups() for x in texts(pg, '.ss-grid .visually-hidden')[:8]]
        lanes = [lambda r, c: r, lambda r, c: c, lambda r, c: (c - r) % 3, lambda r, c: (r + c) % 3]
        want = []
        for f in range(3):
            v = [x[f] for x in tiles]
            ok = {next(v[i] for i in range(8) if ln(i // 3, i % 3) == ln(2, 2)) for ln in lanes
                  if all(len({v[i] for i in range(8) if ln(i // 3, i % 3) == g}) == 1 for g in range(3))}
            assert len(ok) == 1, (tiles, ok)
            want.append(ok.pop())
        found = {f'{want[0]} × {want[1]}, {want[2]}'}
    assert len(found) == 1 and next(iter(found)) in cs, (k, ask, found, cs)
    return cs.index(found.pop())


def pick(pg, right=True, keys=False):
    i = solve(pg)
    pg.wait_for_timeout(420)
    i = i if right else (i + 1) % 4
    if keys:
        pg.keyboard.press(str(i + 1))
    else:
        pg.locator('.ss-choice').nth(i).click()


def phase(pg):
    return pg.locator('.ss-board').get_attribute('data-phase')


def stars(pg, who):
    return int(pg.locator('.room-scores .seat', has_text=who).locator('.seat-score').inner_text().split()[0])


def all_stars(pg):
    return [stars(pg, w) for w in ('Ana', 'Budi', 'Cita')]


def pip(pg):
    return pg.locator('.room-pip .speech-line').first.text_content() or ''


def result(pg):
    return pg.locator('.ice-result').inner_text() if pg.locator('.ice-result').count() else ''


def status(pg):
    return pg.locator('.ss-status').inner_text()


def next_puzzle(host, *others):
    n = int(re.search(r'\d+', host.locator('.match-head p').inner_text())[0])
    host.click('button:has-text("Next puzzle now")')
    for pg in (host, *others):
        assert eventually(pg, lambda: f'Round {n + 1} ' in pg.locator('.match-head p').inner_text() and phase(pg) == 'solve'), 'next puzzle'


with sync_playwright() as p:
    b = p.chromium.launch()

    def room(depth, theme='deep', lang='en-US'):
        ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale=lang, bypass_csp=True)
        ctx.add_init_script("localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false, theme: '%s' }, version: 1 }))" % theme)
        ctx.set_default_timeout(10000)

        def page():
            pg = ctx.new_page()
            pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
            pg.on('pageerror', lambda e: errors.append(str(e)))
            return pg
        ana = page()
        ana.goto(base + '/rooms?game=star-siege')
        ana.locator(f'label:has(input[value={depth}])').first.click()
        ana.fill('#create-name', 'Ana')
        ana.locator('form button[type=submit], button:has-text("Open room")').first.click()
        ana.wait_for_selector('[data-room-phase="lobby"]')
        code = re.search(r'room=([A-Z0-9]{6})', ana.url).group(1)
        out = [ana]
        for n in ('Budi', 'Cita'):
            pg = page()
            pg.goto(f'{base}/rooms?join={code}')
            pg.fill('#join-name', n)
            pg.locator('form:has(#join-name) button[type=submit], button:has-text("Join room")').first.click()
            pg.wait_for_selector('[data-room-phase="lobby"]')
            out.append(pg)
            if n == 'Budi' and lang == 'en-US' and 'play' in parts:
                eventually(ana, lambda: ana.locator('.seat[data-filled]').count() == 2)
                check('two players are not enough to start', ana.locator('.lobby-actions .btn-primary').is_disabled() and 'at least 3 players' in ana.locator('#start-needs').inner_text())
        eventually(ana, lambda: ana.locator('.seat[data-filled]').count() == 3 and ana.locator('.lobby-actions .btn-primary').is_enabled())
        out[2].set_viewport_size({'width': 390, 'height': 844})
        out[2].evaluate('scrollTo(0, document.body.scrollHeight)')
        ana.locator('.lobby-actions .btn-primary').click()
        for pg in out:
            pg.wait_for_selector('.ss-board[data-phase=solve] .ss-choice', timeout=20000)
        return out

    if 'play' in parts:
        ana, budi, cita = room('mid')
        check('everyone starts with ten stars', all_stars(cita) == [10, 10, 10] and '10 stars' in cita.locator('.room-scores').inner_text())
        check('every phone has the same puzzle', len({(pg.locator('.ss-ask').inner_text(), tuple(choices(pg))) for pg in (ana, budi, cita)}) == 1)
        cita.wait_for_timeout(500)
        check('on a phone the puzzle starts in view', 60 <= cita.locator('.ss-sky').bounding_box()['y'] <= 400)
        pick(budi, right=False)
        check('a wrong answer costs a star, given to nobody', eventually(ana, lambda: all_stars(ana) == [10, 9, 10]))
        check('and locks its player out', 'you sit this puzzle out' in status(budi) and budi.locator('.ss-choice[aria-disabled]').count() == 4 and budi.locator('.ss-choice[data-mark=right]').count() == 0)
        check('the others see someone missed it, and can go on', eventually(ana, lambda: '1 missed it so far' in status(ana)) and phase(ana) == 'solve')
        pick(cita)
        check('the first right answer raids everyone, on every phone', all(eventually(pg, lambda: phase(pg) == 'reveal' and all_stars(pg) == [9, 8, 12]) for pg in (ana, budi, cita)))
        check('each phone says who was first', result(cita) == 'First. You take 2 stars' and result(ana) == 'Cita was first and takes 2 stars')
        rows = ana.locator('.ss-standings li').all_inner_texts()
        check(f'the standings show each change {rows}', [re.sub(r'\s+', ' ', r) for r in rows] == ['Cita +2 12', 'Ana (you) −1 9', 'Budi −2 8'])
        box, nxt = ana.locator('.ss-choice').last.bounding_box(), ana.locator('.ice-reveal button').bounding_box()
        check('the next button comes in below the choices, not under a finger', nxt['y'] >= box['y'] + box['height'])
        check('the right choice shows once it is over', ana.locator('.ss-choice[data-mark=right]').count() == 1)
        check('Pip names the raider', eventually(ana, lambda: 'Cita raids the lot of you.' in pip(ana)))
        seen = [kind(ana)]
        shot(cita, 'play-reveal-phone')
        next_puzzle(ana, budi, cita)
        ana.wait_for_timeout(100)
        for i, who in enumerate([ana, budi, ana, budi, cita]):
            seen.append(kind(who))
            pick(who, keys=who is not cita)
            check(f'{seen[-1]}: solved from its words', all(eventually(pg, lambda: phase(pg) == 'reveal') for pg in (ana, budi, cita)) and result(who).startswith('First.'))
            if i < 4:
                next_puzzle(ana, budi, cita)
        check(f'six puzzles, six kinds {seen}', len(set(seen)) == 6)
        check('stars only move by raids now', all_stars(ana) == [9 + 4 - 3, 8 + 4 - 3, 12 + 2 - 4])
        next_puzzle(ana, budi, cita)
        for pg in (ana, budi, cita):
            pick(pg, right=False)
        check('when everyone misses, the puzzle ends with no raid', eventually(budi, lambda: result(budi) == 'Everyone missed it. No raid') and all_stars(budi) == [9, 8, 9])

    if 'knockout' in parts:
        ana, budi, cita = room('shallow')
        # Ana wins ten times: nine raids leave the others on one star; a wrong answer first puts Budi out alone
        for i in range(9):
            pick(ana, keys=True)
            assert eventually(cita, lambda: phase(cita) == 'reveal')
            next_puzzle(ana, budi, cita)
        check('nine raids later', eventually(cita, lambda: all_stars(cita) == [28, 1, 1]))
        pick(budi, right=False)
        check('a wrong answer on the last star puts you out', eventually(ana, lambda: all_stars(ana) == [27 + 1, 0, 1]))
        pick(ana, right=False)
        pick(cita, right=False)
        check('the last one in ends the match at once', eventually(budi, lambda: phase(budi) == 'reveal' and all_stars(budi) == [27, 0, 0]))
        check('the standings say who is out', budi.locator('.ss-standings li[data-out]').count() == 2 and 'Results in' in budi.locator('.ice-next').inner_text())
        check('Pip names the last one', eventually(cita, lambda: 'Ana holds the last of the stars.' in pip(cita)))
        ana.click('button:has-text("Show results")')
        check('and Ana wins', eventually(cita, lambda: 'Ana' in cita.locator('#results-title').inner_text()) and '27 stars' in cita.locator('.room-scores').inner_text())

    if 'clock' in parts:
        ana, budi, cita = room('shallow')
        for _ in range(9):
            pick(budi, right=False)
            pick(ana)
            assert eventually(cita, lambda: phase(cita) == 'reveal')
            out = stars(ana, 'Budi') == 0
            next_puzzle(ana, budi, cita)
            if out:
                break
        check('someone out may solve along', eventually(budi, lambda: 'Solve along' in status(budi)) and stars(ana, 'Budi') == 0)
        before = all_stars(ana)
        pick(budi)
        check('their right answer moves nothing and ends nothing', 'It would have been a raid' in status(budi) and not eventually(ana, lambda: phase(ana) != 'solve' or all_stars(ana) != before, 1200))
        pick(cita, right=False)
        ana.close()
        check('when the host leaves, the next player runs the room and the stuck puzzle ends', eventually(budi, lambda: phase(budi) == 'reveal', 30000) and result(budi) == 'Everyone missed it. No raid')
        check('with one player here still in, the results are next', eventually(cita, lambda: cita.locator('.results-room').count() == 1, 14000))
        ana, budi, cita = room('shallow')
        check('nobody answers: the clock ends it with no raid', eventually(ana, lambda: result(ana) == 'Time. No raid', 64000) and all_stars(ana) == [10, 10, 10])

    if 'looks' in parts:
        for theme, lang, depth in (('ice', 'en-US', 'deep'), ('deep', 'id-ID', 'deep')):
            ana, budi, cita = room(depth, theme, lang)
            for pg in (ana, cita):
                pg.add_script_tag(path='node_modules/axe-core/axe.min.js')
            bad, wide, small = [], [], []
            for i in range(6):
                k = kind(ana)
                ana.wait_for_timeout(450)
                for pg, w in ((ana, 1280), (cita, 390)):
                    pg.bring_to_front()
                    bad += pg.evaluate("axe.run().then(r => r.violations.map(v => v.id + ': ' + v.nodes[0].target))")
                    shot(pg, f'{lang}-{k}-{w}')
                cita.set_viewport_size({'width': 320, 'height': 700})
                cita.wait_for_timeout(100)
                if cita.evaluate("document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll('.ss-sky, .ss-choice, .ss-sitter, .ss-tries li')].some(e => e.scrollWidth > e.clientWidth + 1)"):
                    wide.append(k)
                cita.set_viewport_size({'width': 390, 'height': 844})
                if cita.locator('.ss-choice').last.bounding_box()['height'] < 44:
                    small.append(k)
                # Ana tries until the puzzle is over: this part is about looks, in any language
                for pg in (ana, budi, cita):
                    if phase(pg) == 'solve':
                        pg.locator('.ss-choice').nth(0 if pg is ana else 1 if pg is budi else 2).click()
                        pg.wait_for_timeout(200)
                if not eventually(ana, lambda: phase(ana) == 'reveal', 3000):
                    check(f'{k} ended', False)
                for pg, w in ((ana, 1280), (cita, 390)):
                    pg.bring_to_front()
                    bad += pg.evaluate("axe.run().then(r => r.violations.map(v => v.id + ': ' + v.nodes[0].target))")
                    shot(pg, f'{lang}-{k}-{w}-over')
                if i < 5:
                    n = ana.locator('.match-head p').inner_text()
                    ana.locator('.ice-reveal button').click()
                    for pg in (ana, budi, cita):
                        eventually(pg, lambda: pg.locator('.match-head p').inner_text() != n and phase(pg) == 'solve')
            check(f'{theme} {lang}: no accessibility violations {sorted(set(bad)) or ""}', not bad)
            check(f'{theme} {lang}: every puzzle fits a 320 px phone {wide or ""}', not wide)
            check(f'{theme} {lang}: choices are big enough to tap {small or ""}', not small)
            ana.context.close()

    b.close()

print()
print('console errors:', errors or 'none')
fails = [r for r in results if r.startswith('FAIL')]
print(f'{len(results) - len(fails)}/{len(results)} passed')
sys.exit(1 if fails or errors else 0)
