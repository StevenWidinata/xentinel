"""Vault Run, played for real, solo.

Every lock is solved from the words on the screen alone, the way a player would, and the
browser's clock is a stand-in, so minutes pass at once. The parts can run side by side,
three or so at a time: name one of them last.

    npx vite build && npx vite preview --port 4179
    python tests/e2e/flows_vault_run.py http://localhost:4179 [folder for screenshots] [door|deep|jam|clock|phone|axe]
"""
import re
import sys
import time
from itertools import permutations
from playwright.sync_api import sync_playwright

base = sys.argv[1]
shots = sys.argv[2] if len(sys.argv) > 2 else None
parts = sys.argv[3:] or ['door', 'deep', 'jam', 'clock', 'phone', 'axe']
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


def solve(pg):
    """The kind of lock on the screen and every code its words allow"""
    rule = pg.locator('.vr-rule').inner_text()
    lines = pg.locator('.vr-pieces li').all_inner_texts()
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

    b.close()

print(f"\n{sum(r.startswith('PASS') for r in results)}/{len(results)} passed; console errors: {errors or 'none'}")
sys.exit(any(r.startswith('FAIL') for r in results) or bool(errors))
