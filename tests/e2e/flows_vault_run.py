"""Vault Run, played for real: solo, as one team, and as two teams racing.

Every lock is solved from the words on the screen alone, the way a player would, and the
browser's clock is a stand-in, so minutes pass at once. The parts can run side by side,
three or so at a time: name one of them last. The room parts (race, crew) need a build with
VITE_ROOMS_LOCAL=1 and no Supabase keys, or with the keys and Supabase up.

    npx vite build && npx vite preview --port 4179
    python tests/e2e/flows_vault_run.py http://localhost:4179 [folder for screenshots] [door|deep|jam|clock|phone|axe|race|crew]
"""
import re
import sys
import time
from itertools import permutations
from playwright.sync_api import sync_playwright

base = sys.argv[1]
shots = sys.argv[2] if len(sys.argv) > 2 else None
parts = sys.argv[3:] or ['door', 'deep', 'jam', 'clock', 'phone', 'axe', 'race', 'crew']
errors, results = [], []

WORDS = 'ZERO ONE TWO THREE FOUR FIVE SIX SEVEN EIGHT NINE'.split()
SYMBOLS = '▲●■◆'


def check(name, cond):
    results.append(('PASS' if cond else 'FAIL') + '  ' + name)
    print(results[-1], flush=True)


def shot(pg, name):
    if shots:
        pg.screenshot(path=f'{shots}/vr-{name}.png', full_page=True)


def dial_test(s, last):
    """What a line about dials means for a code"""
    if m := re.match(r'([\d ]+) was tried\. Right digit, right dial: (\d)\. Right digit, wrong dial: (\d)$', s):
        g = [int(n) for n in m[1].split()]
        return lambda x: (p := sum(a == b for a, b in zip(g, x))) == int(m[2]) and len(set(g) & set(x)) - p == int(m[3])
    if m := re.match(r'Dial (\d) is (twice|three times) dial (\d)$', s):
        return lambda x: x[int(m[1]) - 1] == (2 if m[2] == 'twice' else 3) * x[int(m[3]) - 1]
    if m := re.match(r'Dial (\d) is (?:the same as|(\d) (more|less) than) dial (\d)( of the last code)?$', s):
        k = int(m[2] or 0) * (-1 if m[3] == 'less' else 1)
        return lambda x: x[int(m[1]) - 1] == (last if m[5] else x)[int(m[4]) - 1] + k
    if m := re.match(r'Dials (\d) and (\d) add up to (\d+)$', s):
        return lambda x: x[int(m[1]) - 1] + x[int(m[2]) - 1] == int(m[3])
    if m := re.match(r'All the dials add up to (\d+)$', s):
        return lambda x: sum(x) == int(m[1])
    if m := re.match(r'Dial (\d) is (odd|even)$', s):
        return lambda x: x[int(m[1]) - 1] % 2 == (m[2] == 'odd')
    left, n = s.split(' = ')
    code = re.sub('[▲●■◆]', lambda c: f'x[{SYMBOLS.index(c[0])}]', left).replace('−', '-').replace('×', '*')
    return lambda x: eval(code, {'x': x}) == int(n)


def row_test(s):
    """What a line about a row means; at gives each person's place"""
    if m := re.match(r'(\w+) stands just left of (\w+)$', s):
        return lambda at: at[m[2]] - at[m[1]] == 1
    if m := re.match(r'(\w+) stands somewhere left of (\w+)$', s):
        return lambda at: at[m[1]] < at[m[2]]
    if m := re.match(r'Standing between (\w+) and (\w+): (\d)$', s):
        return lambda at: abs(at[m[1]] - at[m[2]]) - 1 == int(m[3])
    if m := re.match(r'(\w+) and (\w+) do not stand next to each other$', s):
        return lambda at: abs(at[m[1]] - at[m[2]]) != 1
    if m := re.match(r'(\w+) does not stand at either end$', s):
        return lambda at: at[m[1]] not in (1, len(at))
    m = re.match(r'(\w+) is not in place (\d)$', s)
    return lambda at: at[m[1]] != int(m[2])


def series_digit(terms):
    """The digit that makes a line of six follow one of the rules"""
    ok = []
    for n in range(10):
        s = [n if x == '?' else int(x) for x in terms]
        d = [b - a for a, b in zip(s, s[1:])]
        if len(set(d)) == 1 or all(b == 2 * a for a, b in zip(s, s[1:])) or (d[0] > 0 and all(b - a == 1 for a, b in zip(d, d[1:]))) \
                or all(a == b for a, b in zip(d, d[2:])) or all(c == a + b for a, b, c in zip(s, s[1:], s[2:])):
            ok.append(n)
    assert len(ok) == 1, (terms, ok)
    return ok[0]


def solve(pg, *mates):
    """The kind of lock on the screen and every code its words allow, with the pieces on teammates' screens too"""
    rule = pg.locator('.vr-rule').inner_text()
    lines = sorted({x for one in (pg, *mates) for x in pieces(one)}, key=lambda x: (x.startswith('Dial'), x))
    names = pg.locator('.vr-dial-name').all_inner_texts()
    before = pg.locator('.vr-before strong')
    last = [int(n) for n in before.inner_text().split()] if before.count() else []
    if 'stand in a row' in rule:
        people = rule.split(' stand in a row')[0].split(', ')
        tests = [row_test(s) for s in lines]
        rows = [dict(zip(people, r)) for r in permutations(range(1, len(people) + 1))]
        return 'order', {tuple(at[n] for n in names) for at in rows if all(t(at) for t in tests)}
    if 'spelled out' in rule:
        key, words = lines[0], [s.split(': ')[1] for s in lines[1:]]
        m = re.search(r'dial (\d) of the last code', key)
        by = last[int(m[1]) - 1] if m else int(re.search(r'\d', key)[0]) if 'forward' in key else 0
        plain = lambda w: ''.join(chr(65 + ((25 - (ord(c) - 65)) if 'flipped' in key else (ord(c) - 65 - by - (i if key.startswith('The first') else 0)) % 26)) for i, c in enumerate(w))
        return 'cipher', {tuple(WORDS.index(plain(w)) for w in words)}
    if 'missing number' in rule:
        got = {int(s[5]): series_digit(s.split(': ')[1].split(', ')) for s in lines}
        return 'pattern', {tuple(got[i + 1] for i in range(len(names)))}
    tests = [dial_test(s, last) for s in lines]
    low = 1 if 'symbol' in rule else 0
    return 'pattern' if low else 'deduce', {x for x in permutations(range(low, 10), len(names)) if all(t(x) for t in tests)}


pieces = lambda pg: pg.locator('.vr-pieces li').all_inner_texts()
title = lambda pg: pg.locator('.vr-title').first.inner_text()
wheels = lambda pg: [int(v) for v in pg.locator('.vr-wheel').all_inner_texts()]
bolts = lambda pg: pg.locator('.vr-leaf svg').first.get_attribute('aria-label')
status = lambda pg: pg.locator('.vr-status').inner_text()
score = lambda pg: int(pg.locator('.score-value').first.inner_text())
try_btn = lambda pg: pg.locator('.vr-try')


def type_code(pg, code):
    pg.locator('.vr-wheel').first.focus()
    for n in code:
        pg.keyboard.press(str(n))


with sync_playwright() as p:
    b = p.chromium.launch()

    def play(query, settings='', **kw):
        ctx = b.new_context(**{'viewport': {'width': 1280, 'height': 900}, 'locale': 'en-US', 'bypass_csp': True, **kw})
        ctx.add_init_script("localStorage.setItem('xentinel-settings', JSON.stringify({ state: { countdown: false, muted: true, %s }, version: 2 })); localStorage.setItem('xentinel-seen-howto', JSON.stringify(['vault-run']));" % settings)
        ctx.set_default_timeout(8000)
        pg = ctx.new_page()
        pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.clock.install()
        pg.goto(f'{base}/play/vault-run?{query}')
        return pg

    def start(pg):
        pg.locator('.setup-actions .btn-primary').click()
        pg.wait_for_selector('.vr-board')
        return pg

    def open_all(pg, n, each=None):
        """Solves every lock by its words. The kinds met, and whether each had one answer"""
        kinds, single = [], True
        for i in range(n):
            kind, codes = solve(pg)
            single = single and len(codes) == 1
            kinds.append(kind)
            if each:
                each(i, kind)
            type_code(pg, sorted(codes)[0])
            pg.keyboard.press('Enter')
            pg.wait_for_function(f"document.querySelector('.vr-leaf svg').getAttribute('aria-label').startsWith('{i + 1} of')")
        return kinds, single

    if 'door' in parts:
        pg = play('mode=solo&depth=shallow')
        locks = pg.get_by_role('group', name='Locks on the door')
        locks.locator('label', has_text='4').click()
        pg.get_by_role('group', name='Minutes for the vault').locator('label', has_text='10').click()
        pg.wait_for_timeout(100)
        check('setup keeps its choices in the link', 'locks=4' in pg.url and 'time=10' in pg.url)
        shot(pg, 'setup')
        start(pg)
        check('starts at the first of four, all bolts shut', title(pg) == 'Lock 1 of 4' and bolts(pg) == '0 of 4 bolts open' and wheels(pg) == [0, 0, 0])
        check('no code before the first lock', pg.locator('.vr-before').count() == 0)
        # The dials, by mouse and by keys
        pg.get_by_role('button', name=re.compile('up$')).first.click()
        pg.get_by_role('button', name=re.compile('down$')).nth(1).click()
        check('arrows turn a dial, round past 0', wheels(pg) == [1, 9, 0])
        pg.locator('.vr-wheel').first.focus()
        for k in ('ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowRight', 'End'):
            pg.keyboard.press(k)
        check('and so do the arrow keys', wheels(pg) == [9, 0, 9])
        type_code(pg, (1, 2, 3))
        check('typing fills them in a row', wheels(pg) == [1, 2, 3])
        seen = {}
        kinds, single = open_all(pg, 4, lambda i, k: (pg.wait_for_timeout(600), shot(pg, f'lock-{k}'), seen.update({i: (title(pg), wheels(pg) if i else None)})))
        check(f'all four kinds, each with one answer in its words {kinds}', set(kinds) == {'order', 'cipher', 'pattern', 'deduce'} and single)
        check('each new lock starts at zeros', all(v == (f'Lock {i + 1} of 4', [0, 0, 0] if i else None) for i, v in seen.items()))
        said = pg.locator('.ice-result').inner_text()
        check(f'the door opens ({said})', title(pg) == 'The door is open' and re.match(r'4 of 4 locks, \+5\d$', said) is not None and pg.locator('.vr-door[data-open]').count() == 1)
        check('10 a lock and 1 per half minute left', score(pg) == 40 + 19 and pg.locator('.vr-dials').count() == 0)
        pg.wait_for_timeout(1500)
        shot(pg, 'open')
        check('the button for what is next has the focus', 'btn' in pg.evaluate('document.activeElement.className'))
        pg.keyboard.press('Enter')
        pg.wait_for_selector('#results-title')
        check('results name the setup', '4 locks, 10 min' in pg.locator('.results-kicker').inner_text())

    if 'deep' in parts:
        uses = []
        for depth in ('mid', 'deep'):
            pg = start(play(f'mode=solo&depth={depth}&locks=8&time=20&rounds=2'))
            chained = []
            kinds, single = open_all(pg, 8, lambda i, k: chained.append('last code' in ' '.join(pg.locator('.vr-pieces li').all_inner_texts())))
            check(f'{depth}: eight locks from their words {kinds}', single and len(set(kinds)) == 4 and title(pg) == 'The door is open')
            uses.append(sum(chained))
            check(f'{depth}: the first lock never asks for a last code', not chained[0])
            pg.wait_for_timeout(400)
            pg.locator('.vr-end .btn').click()
            check(f'{depth}: a second vault starts shut', pg.locator('.vr-end').count() == 0 and bolts(pg) == '0 of 8 bolts open' and score(pg) == 80 + 39)

        print('      locks that used the last code:', uses, flush=True)

    if 'jam' in parts:
        pg = start(play('mode=solo&depth=mid&locks=4&time=10'))
        right = sorted(solve(pg)[1])[0]
        wrong = tuple((n + 1) % 10 for n in right)
        type_code(pg, wrong)
        try_btn(pg).click()
        check(f'a wrong code jams ({try_btn(pg).inner_text()})', try_btn(pg).inner_text() == 'Jammed, 10 s' and try_btn(pg).get_attribute('aria-disabled') == 'true' and ' '.join(map(str, wrong)) in status(pg))
        shot(pg, 'jam')
        type_code(pg, right)
        pg.keyboard.press('Enter')
        try_btn(pg).click(force=True)
        check('the dials turn, but nothing opens while it is jammed', bolts(pg).startswith('0') and wheels(pg) == list(right))
        pg.clock.run_for(8000)
        check(f'it counts down ({try_btn(pg).inner_text()})', re.match(r'Jammed, [12] s', try_btn(pg).inner_text()) is not None)
        pg.locator('.hud-btn[aria-label=Pause]').click()
        check('pausing hides the clues', pg.locator('.vr-pieces').count() == 0)
        pg.clock.run_for(30000)
        before = pg.locator('.vr-clock-n').inner_text() if pg.locator('.vr-clock-n').count() else ''
        pg.click('button:has-text("Resume")')
        check('and holds the jam and the clock', try_btn(pg).inner_text().startswith('Jammed') and pg.locator('.vr-clock-n').inner_text() == before and before.startswith('9:'))
        pg.clock.run_for(3000)
        check('then the lock is free', try_btn(pg).inner_text() == 'Try the code' and 'Try another' in status(pg))
        try_btn(pg).click()
        check('and the right code opens it', bolts(pg).startswith('1') and 'Lock 1 is open' in status(pg) and pg.locator('.vr-before').inner_text().endswith(' '.join(map(str, right))))

    if 'clock' in parts:
        pg = start(play('mode=solo&depth=shallow&locks=4&time=10'))
        type_code(pg, sorted(solve(pg)[1])[0])
        pg.keyboard.press('Enter')
        code = sorted(solve(pg)[1])[0]
        pg.clock.fast_forward(9 * 60000 + 5000)
        pg.clock.run_for(300)
        check('the last minute shows on the clock', pg.locator('.vr-clock[data-low]').count() == 1)
        pg.clock.fast_forward(60000)
        pg.clock.run_for(300)
        check('time runs out', title(pg) == 'Time is up' and score(pg) == 10 and '1 of 4 locks, +10' in pg.locator('.ice-result').inner_text())
        check('and the code it was is shown, with its clues', ' '.join(map(str, code)) in pg.locator('.vr-end').inner_text() and tuple(wheels(pg)) == code and pg.locator('.vr-pieces li').count() >= 3 and pg.locator('.vr-turn').count() == 0)
        shot(pg, 'timeup')
        # Nothing opened at all
        pg = start(play('mode=solo&depth=shallow&locks=4&time=10'))
        pg.clock.fast_forward(11 * 60000)
        pg.clock.run_for(300)
        check('no lock, no points', score(pg) == 0 and '0 of 4 locks, +0' in pg.locator('.ice-result').inner_text())
        # The clock can be hidden in Settings
        pg = start(play('mode=solo&depth=shallow', settings='showTimer: false'))
        check('no clock when Settings hide it', pg.locator('.vr-clock').count() == 0)

    if 'phone' in parts:
        for w, lang in ((390, 'en-US'), (320, 'id-ID')):
            pg = start(play('mode=solo&depth=deep&locks=4', viewport={'width': w, 'height': 844}, is_mobile=True, has_touch=True, locale=lang))
            pg.wait_for_timeout(500)
            fits = """document.documentElement.scrollWidth <= innerWidth && (() => { const f = document.querySelector('.vr-face').getBoundingClientRect(), cx = f.x + f.width / 2, cy = f.y + f.height / 2, r = f.width / 2; return [...document.querySelectorAll('.vr-wheel, .vr-dial-name, .vr-try')].every(e => { const q = e.getBoundingClientRect(); return [[q.left, q.top], [q.right, q.top], [q.left, q.bottom], [q.right, q.bottom]].every(([x, y]) => Math.hypot(x - cx, y - cy) <= r + 1) }) })()"""
            small = "[...document.querySelectorAll('.vr-turn, .vr-try')].map(e => { const r = e.getBoundingClientRect(); return [r.width, r.height] }).filter(([a, c]) => a < 36 || c < 36)"
            check(f'{w} {lang}: dials and button sit inside the door', pg.evaluate(fits))
            check(f'{w} {lang}: they are big enough to tap {pg.evaluate(small)}', not pg.evaluate(small))
            shot(pg, f'phone-{w}')

    if 'axe' in parts:
        run = "axe.run().then(r => r.violations.map(v => v.id + ': ' + v.nodes[0].target))"
        for theme in ('ice', 'deep'):
            pg = play('mode=solo&depth=shallow&locks=4&time=10', settings=f"theme: '{theme}', motion: 'reduced'")
            pg.add_script_tag(path='node_modules/axe-core/axe.min.js')

            def audit():
                # axe waits on timers, so the stand-in clock has to be moved along while it works
                pg.clock.run_for(400)
                pg.evaluate("window.__axe = null; void axe.run().then(r => { window.__axe = r.violations.map(v => v.id + ': ' + v.nodes[0].target) })")
                for _ in range(100):
                    if (found := pg.evaluate('window.__axe')) is not None:
                        return found
                    pg.clock.run_for(20)
                    time.sleep(0.05)
                return ['axe never finished']

            pg.wait_for_selector('.setup-actions .btn-primary')
            bad = [audit()]
            start(pg)
            for i in range(4):
                bad.append(audit())
                shot(pg, f'{theme}-{i}')
                type_code(pg, sorted(solve(pg)[1])[0])
                if i == 1:
                    pg.keyboard.press('ArrowUp')
                    pg.keyboard.press('Enter')
                    bad.append(audit())
                    pg.clock.run_for(11000)
                    pg.keyboard.press('ArrowDown')
                pg.keyboard.press('Enter')
            bad.append(audit())
            shot(pg, f'{theme}-open')
            check(f'no accessibility violations, {theme} {[x for x in bad if x] or ""}', all(x == [] for x in bad) and title(pg) == 'The door is open')

    def open_room(names, minutes='10'):
        """A host and guests in one browser; the first guest is on a phone"""
        ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US', bypass_csp=True)
        # Only when missing: a reload must keep the player's name
        ctx.add_init_script("localStorage.getItem('xentinel-settings') || localStorage.setItem('xentinel-settings', JSON.stringify({ state: { countdown: false, muted: true }, version: 2 }));")
        ctx.set_default_timeout(10000)
        ctx.clock.install()
        out, code = [], ''
        for i, name in enumerate(['Ana', *names]):
            g = ctx.new_page()
            g.on('console', lambda m: m.type == 'error' and errors.append(m.text))
            g.on('pageerror', lambda e: errors.append(str(e)))
            if i == 1:
                g.set_viewport_size({'width': 390, 'height': 844})
            if not i:
                g.goto(f'{base}/rooms?game=vault-run')
                g.get_by_role('group', name='Depth', exact=True).locator('label', has_text='Mid').click()
                g.fill('#create-name', name)
                g.click('button:has-text("Open room")')
                g.wait_for_selector('[data-room-phase="lobby"]')
                code = re.search(r'room=([A-Z0-9]{6})', g.url).group(1)
                g.get_by_role('group', name='Locks on the door').locator('label', has_text='4').click()
                g.get_by_role('group', name='Minutes for the vault').locator('label', has_text=minutes).click()
            else:
                g.goto(f'{base}/rooms?join={code}')
                g.fill('#join-name', name)
                g.click('button:has-text("Join room")')
                g.wait_for_selector('[data-room-phase="lobby"]')
            out.append(g)
        return out

    def begin(pages):
        pages[0].click('button:has-text("Start game"):enabled')
        for g in pages:
            g.wait_for_selector('.vr-board[data-phase=play]', timeout=20000)

    def soon(fn, tries=60):
        for _ in range(tries):
            try:
                if fn():
                    return True
            except Exception:
                pass
            time.sleep(0.1)
        return False

    team = lambda pg, name: pg.locator('.team', has=pg.locator('h3', has_text=name)).locator('.seat-name').all_inner_texts()
    race = lambda pg: pg.locator('.vr-race-n').all_inner_texts()

    def enter(pg, code):
        type_code(pg, code)
        pg.keyboard.press('Enter')

    if 'race' in parts:
        ana, budi, cita, dodi = pages = open_room(['Budi', 'Cita', 'Dodi'])
        check('four players split into two teams', soon(lambda: all((team(g, 'North'), team(g, 'South')) == (['Ana', 'Cita'], ['Budi', 'Dodi']) for g in pages)))
        check('only the host can move people', budi.locator('.seat-swap, .team-shuffle').count() == 0 and ana.locator('.seat-swap').count() == 4)
        for name in ('Budi', 'Dodi'):
            ana.get_by_role('button', name=f'Swap {name} to Team North').click()
        check('a team without players can not start', ana.locator('button:has-text("Start game")').is_disabled() and 'Each team needs a player' in ana.locator('#start-needs').inner_text())
        ana.click('button:has-text("Shuffle teams")')
        check('a shuffle makes two pairs, the same on every phone', soon(lambda: len(team(ana, 'North')) == len(team(ana, 'South')) == 2 and all(sorted(team(g, 'North')) == sorted(team(ana, 'North')) for g in pages)))
        # Ana with Budi, against Cita and Dodi
        for name, want in (('Budi', 'North'), ('Ana', 'North'), ('Cita', 'South'), ('Dodi', 'South')):
            if name not in team(ana, want):
                ana.get_by_role('button', name=f'Swap {name} to Team {want}').click()
        check('the host sets the teams by hand', soon(lambda: all((team(g, 'North'), team(g, 'South')) == (['Ana', 'Budi'], ['Cita', 'Dodi']) for g in pages)))
        ana.wait_for_timeout(300)
        shot(ana, 'lobby')
        shot(budi, 'lobby-phone')
        begin(pages)
        whole = set(pieces(ana)) | set(pieces(budi))
        check(f'teammates hold different pieces ({len(pieces(ana))} + {len(pieces(budi))})', len(whole) == len(pieces(ana)) + len(pieces(budi)) and pieces(ana) and pieces(budi) and f'of {len(whole)} pieces' in ana.locator('.vr-hand').inner_text())
        check('both teams have the same vault', whole == set(pieces(cita)) | set(pieces(dodi)))
        ana.wait_for_timeout(500)
        shot(ana, 'race')
        shot(budi, 'race-phone')
        check('the phone fits its width', budi.evaluate('document.documentElement.scrollWidth <= innerWidth'))
        for g, who in ((ana, 'desktop'), (budi, 'phone')):
            check(f'dials sit inside the door, {who}', g.evaluate("(() => { const f = document.querySelector('.vr-face').getBoundingClientRect(), cx = f.x + f.width / 2, cy = f.y + f.height / 2; return [...document.querySelectorAll('.vr-wheel, .vr-dial-name, .vr-try')].every(e => { const q = e.getBoundingClientRect(); return [[q.left, q.top], [q.right, q.top], [q.left, q.bottom], [q.right, q.bottom]].every(([x, y]) => Math.hypot(x - cx, y - cy) <= f.width / 2 + 1) }) })()"))
        ana.add_script_tag(path='node_modules/axe-core/axe.min.js')
        bad = ana.evaluate("axe.run().then(r => r.violations.map(v => v.id + ': ' + v.nodes[0].target))")
        check(f'no accessibility violations in a race {bad or ""}', not bad)

        # A wrong code jams one team, on both its phones
        kind, codes = solve(ana, budi)
        right = sorted(codes)[0]
        check(f'their pieces together give one code ({kind})', len(codes) == 1)
        enter(budi, tuple((n + 1) % 10 for n in right))
        check('a wrong code jams the whole team', soon(lambda: all(try_btn(g).inner_text().startswith('Jammed') for g in (ana, budi))) and 'Budi tried' in status(ana))
        check('and not the other team', try_btn(cita).inner_text() == 'Try the code')
        enter(ana, right)
        time.sleep(0.4)
        check('nothing opens while jammed', race(ana) == ['0 of 4', '0 of 4'])
        enter(dodi, sorted(solve(cita, dodi)[1])[0])
        check('the other team moves ahead, and everyone sees it', soon(lambda: all(race(g) == ['0 of 4', '1 of 4'] for g in pages)))
        check('the winners of a lock are told who opened it', 'Dodi opened lock 1' in status(cita) and title(cita) == 'Lock 2 of 4' and title(ana) == 'Lock 1 of 4')
        ana.clock.run_for(10500)
        check('the jam ends', soon(lambda: try_btn(ana).inner_text() == 'Try the code' and try_btn(budi).inner_text() == 'Try the code'))
        for i in range(4):
            g, mate = ((ana, budi), (budi, ana))[i % 2]
            kind, codes = solve(ana, budi)
            enter(g, sorted(codes)[0])
            if not soon(lambda: race(cita)[0] == f'{i + 1} of 4'):
                check(f'lock {i + 1} opens ({kind} {codes})', False)
        check('the first team out ends it on every phone', soon(lambda: all('Team North is out first' in title(g) for g in pages)))
        check('winners and losers see their own locks', '4 of 4 locks' in ana.locator('.ice-result').inner_text() and '1 of 4 locks, +10' in cita.locator('.ice-result').inner_text() and 'The code of lock 2 was' in cita.locator('.vr-end').inner_text())
        ana.wait_for_timeout(1000)
        shot(ana, 'race-won')
        shot(cita, 'race-lost')
        ana.click('button:has-text("Show results")')
        check('the results name the team', soon(lambda: all('Team North wins' in g.locator('#results-title').inner_text() for g in pages)) and '10' in cita.locator('.team', has_text='Team South').locator('.team-name').inner_text())
        shot(budi, 'race-results')
        ana.click('button:has-text("Back to lobby")')
        check('the teams stay for a rematch', soon(lambda: team(ana, 'North') == ['Ana', 'Budi']))

    if 'crew' in parts:
        ana, budi = pages = open_room(['Budi'])
        check('two players are one team', 'You play as one team' in budi.locator('.team-note').inner_text() and ana.locator('.team, .team-shuffle').count() == 0)
        begin(pages)
        check('no race for one team', ana.locator('.vr-race').count() == 0)
        first = sorted(solve(ana, budi)[1])[0]
        enter(budi, first)
        check('one opens it for both', soon(lambda: title(ana) == title(budi) == 'Lock 2 of 4') and ana.locator('.vr-before').inner_text().endswith(' '.join(map(str, first))))
        # A phone that reloads gets the clock as it stands
        ana.clock.run_for(63000)
        left = lambda g: (lambda m: int(m[0]) * 60 + int(m[1]))(g.locator('.vr-clock-n').inner_text().split(':'))
        budi.reload()
        budi.wait_for_selector('.vr-board[data-phase=play]', timeout=15000)
        check(f'a reload keeps the clock ({left(ana)} s, {left(budi)} s)', soon(lambda: abs(left(ana) - left(budi)) <= 12 and left(budi) < 550) and title(budi) == 'Lock 2 of 4')
        check('and the pieces', len(solve(ana, budi)[1]) == 1)
        # The host leaves: the last player holds every piece, and hosts
        was = left(budi)
        ana.close()
        check('whoever is left holds every piece', soon(lambda: budi.locator('.vr-hand').count() == 0 and len(solve(budi)[1]) == 1))
        for _ in range(15):
            budi.clock.run_for(1000)
        check('and takes over as host, with the clock where it was', soon(lambda: budi.locator('.judge').count() == 1) and was - 40 < left(budi) <= was - 14)
        enter(budi, sorted(solve(budi)[1])[0])
        check('the vault goes on', soon(lambda: title(budi) == 'Lock 3 of 4'))
        for _ in range(12):
            budi.clock.fast_forward(50000)
            time.sleep(0.05)
        check('time runs out for the team', soon(lambda: title(budi) == 'Time is up') and '2 of 4 locks, +20' in budi.locator('.ice-result').inner_text())
        budi.clock.run_for(16000)
        check('and the results follow by themselves', soon(lambda: 'Your team scored 20' in budi.locator('#results-title').inner_text()))

    b.close()

print(f"\n{sum(r.startswith('PASS') for r in results)}/{len(results)} passed; console errors: {errors or 'none'}")
sys.exit(any(r.startswith('FAIL') for r in results) or bool(errors))
