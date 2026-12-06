"""Target Tide, played for real: solo and one shared device (rooms come in the next phase).

The test reads the target and the numbers off the sea, works out every number the
deal can make with a small search, and taps the merges in like a player would.

    npm run build && npx vite preview --port 4179
    python tests/e2e/flows_target_tide.py http://localhost:4179
"""
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['target-tide']));
"""
OPS = ('add', 'sub', 'mul', 'div')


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


def combine(a, op, b):
    if op == 'add':
        return a + b
    if op == 'sub':
        return a - b if a > b else None
    if op == 'mul':
        return a * b
    return a // b if a % b == 0 else None


def reachable(numbers):
    """Every number a merge can make, with the merges (as values) that make it last"""
    found = {}
    seen = set()

    def walk(tiles, steps):
        key = tuple(sorted(tiles))
        if key in seen:
            return
        seen.add(key)
        for i, a in enumerate(tiles):
            for j, b in enumerate(tiles):
                if i == j:
                    continue
                for op in OPS:
                    v = combine(a, op, b)
                    if v is None:
                        continue
                    path = steps + [(a, op, b)]
                    if v not in found or len(path) < len(found[v]):
                        found[v] = path
                    rest = [t for k, t in enumerate(tiles) if k not in (i, j)] + [v]
                    walk(rest, path)

    walk(list(numbers), [])
    return found


def sea(pg):
    target = int(pg.locator('.tide-target').inner_text())
    nums = [int(x) for x in pg.locator('.tide-floe-n').all_inner_texts()]
    return target, nums


def tap(pg, value):
    """Taps the first tile showing this value that isn't the one already picked"""
    i = pg.evaluate("""v => [...document.querySelectorAll('.tide-floe')].findIndex(b =>
        b.getAttribute('aria-pressed') !== 'true' && Number(b.querySelector('.tide-floe-n').textContent) === v)""", value)
    pg.locator('.tide-floe').nth(i).click()


def build(pg, steps):
    for a, op, b in steps:
        # A tile just made stays picked, so the next sign can follow straight on
        held = pg.locator('.tide-floe[aria-pressed=true] .tide-floe-n')
        if not (held.count() == 1 and int(held.inner_text()) == a):
            tap(pg, a)
        pg.locator(f'.tide-sign[data-op="{op}"]').click()
        tap(pg, b)


def score(pg, who=None):
    chip = pg.locator('.score-chip', has_text=who) if who else pg.locator('.score-chip').first
    return int(chip.locator('.score-value').inner_text())


def points(off):
    return 10 if off == 0 else 7 if off <= 5 else 5 if off <= 10 else 0


def pip(pg):
    return pg.locator('.ice-host .speech-line').first.text_content() or ''


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US')
    ctx.add_init_script(INIT)
    ctx.set_default_timeout(8000)

    # ---------- Setup ----------
    pg = open_page(ctx)
    pg.goto(base + '/play/target-tide?mode=solo&depth=shallow&n=10&big=3&ops=a&all=1')
    count = pg.get_by_role('group', name='Numbers', exact=True)
    check('setup offers 4, 6, 8 or 10 numbers', eventually(pg, lambda: count.locator('input[type=radio]').count() == 4))
    every = pg.get_by_role('switch', name='Use every number')
    check('a set that cannot reach small targets drops "every number"', not every.is_checked() and every.is_disabled())
    check('and says why choices are greyed out', 'can’t reach targets of 10 to 99' in pg.locator('.ctl-row, fieldset', has_text='Signs').first.inner_text())

    pg.goto(base + '/play/target-tide?mode=solo&depth=shallow&rounds=3&time=30')
    check('6 numbers by default', eventually(pg, lambda: count.locator('input[value="6"]').is_checked()))
    count.locator('label', has_text='4').click()
    check('the number count goes in the link', eventually(pg, lambda: 'n=4' in pg.url))
    pg.click('button:has-text("Start")')

    # ---------- Solo round 1: an exact hit ----------
    pg.wait_for_selector('.tide-floe')
    target, nums = sea(pg)
    check('four numbers and a two-digit target', len(nums) == 4 and 10 <= target <= 99 and target not in nums)
    ways = reachable(nums)
    check('the target can be reached exactly', target in ways)
    steps = ways[target]
    build(pg, steps)
    check('each merge leaves one tile fewer', pg.locator('.tide-floe').count() == 4 - len(steps))
    check('the new tile says what it was made from', pg.locator('.tide-floe[data-new] .tide-floe-how').count() == 1)
    check('on target before answering', pg.locator('.tide-off').inner_text() == 'On target')
    pg.click(f'button:has-text("Answer {target}")')
    check('an exact hit is right', eventually(pg, lambda: pg.locator('.ice-result[data-kind=right]').count() == 1))
    check('and scores 10', score(pg) == 10)
    check('the result says so', 'You: on target, +10' in pg.locator('.ice-result').inner_text())
    check('your working is shown line by line', pg.locator('.tide-working').first.locator('li').count() == len(steps))
    check('no other way is shown after an exact hit', pg.locator('.tide-working[data-tone=way]').count() == 0)
    check('Pip cheers', f'Spot on. {target}.' in pip(pg))
    pg.wait_for_timeout(300)
    pg.keyboard.press('Enter')

    # ---------- Solo round 2: dimming, undo, start over, a near answer ----------
    pg.wait_for_selector('.tide-floe')
    target, nums = sea(pg)
    low = min(nums)
    tap(pg, low)
    pg.locator('.tide-sign[data-op="sub"]').click()
    dim = pg.evaluate("[...document.querySelectorAll('.tide-floe')].filter(b => b.getAttribute('aria-pressed') !== 'true').every(b => b.getAttribute('aria-disabled') === 'true')")
    check('taking away from the smallest number dims every other tile', dim)
    check('and says why', 'bigger number first' in pg.locator('.tide-status').inner_text())
    pg.keyboard.press('Backspace')
    check('Backspace drops the sign first', pg.locator('.tide-sign[aria-pressed=true]').count() == 0 and pg.locator('.tide-floe[aria-pressed=true]').count() == 1)
    a, c = sorted(nums)[:2]
    build(pg, [(a, 'add', c)])
    check('a merge makes a + b', pg.locator('.tide-floe[data-new]').get_attribute('aria-label') == f'{a + c}, made from {a} + {c}')
    pg.click('button:has-text("Undo")')
    check('undo brings both numbers back', sorted(int(x) for x in pg.locator('.tide-floe-n').all_inner_texts()) == sorted(nums))
    build(pg, [(a, 'add', c)])
    pg.click('button:has-text("Start over")')
    check('start over brings every number back', pg.locator('.tide-floe').count() == 4)

    pg.keyboard.press('p')
    check('pausing hides the numbers', eventually(pg, lambda: pg.locator('.tide-floe').count() == 0 and pg.locator('.tide-hidden').count() == 1))
    pg.click('button:has-text("Resume")')
    check('resuming shows them again', eventually(pg, lambda: pg.locator('.tide-floe').count() == 4))

    ways = reachable(nums)
    near = sorted((v for v in ways if 0 < abs(v - target) <= 10 and v not in nums), key=lambda v: abs(v - target))
    before = score(pg)
    if near:
        v = near[0]
        build(pg, ways[v])
        pg.click(f'button:has-text("Answer {v}")')
        off = abs(v - target)
        check('a near answer scores by distance', eventually(pg, lambda: score(pg) == before + points(off)))
        check('the result names the distance', f'{off} away, +{points(off)}' in pg.locator('.ice-result').inner_text())
        check('one way to the target is shown', pg.locator('.tide-working[data-tone=way]').count() == 1)
    else:
        build(pg, ways[target])
        pg.click(f'button:has-text("Answer {target}")')
        check('(no near value in this deal) exact still scores', eventually(pg, lambda: score(pg) == before + 10))
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')

    # ---------- Solo round 3: the clock runs out with nothing made ----------
    pg.wait_for_selector('.tide-floe')
    before = score(pg)
    check('time with nothing made counts no answer', eventually(pg, lambda: 'No answer counted' in pg.locator('.ice-result').inner_text(), 34000))
    check('and shows one way', pg.locator('.tide-working[data-tone=way]').count() == 1)
    check('and scores nothing', score(pg) == before)
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')
    check('results show', eventually(pg, lambda: pg.locator('#results-title').is_visible()))
    check('results name the setup', '4 numbers, 1 big, + − × ÷, 30 s' in pg.locator('.results-kicker').inner_text())
    best = pg.evaluate("JSON.parse(localStorage.getItem('xentinel-scores')).state.best")
    check('best is kept per setup', 'target-tide/3/4-1-asmd-30' in best)

    # ---------- One device, two players ----------
    pg.goto(base + '/play/target-tide?mode=device&depth=shallow&rounds=3&n=4')
    pg.click('button:has-text("Start")')
    pg.wait_for_selector('.tide-floe')
    target, nums = sea(pg)
    ways = reachable(nums)
    check('nobody can tap tiles before buzzing', pg.locator('.tide-floe[tabindex="-1"]').count() == 4)
    check('buzzers are open', eventually(pg, lambda: pg.get_by_role('button', name='Buzz for Player 2').count() == 1))
    pg.keyboard.press('l')
    check('a key buzzes', eventually(pg, lambda: pg.locator('.score-chip[data-buzzed]', has_text='Player 2').count() == 1))
    check('the buzzer is told to build', eventually(pg, lambda: pg.locator('.tide-for').inner_text() == 'Player 2, build it'))
    near = sorted((v for v in ways if 0 < abs(v - target) <= 10 and v not in nums), key=lambda v: -abs(v - target))
    if near:
        v = near[0]
        off = abs(v - target)
        build(pg, ways[v])
        pg.click(f'button:has-text("Answer {v}")')
        check('a near claim stands', eventually(pg, lambda: f'Best so far: Player 2, {v}, {off} away' in pg.locator('.tide-best').inner_text()))
        check('Pip asks if anyone is closer', f'Player 2 is {off} away. Anyone closer?' in pip(pg))
        check('the claimer is out of the rest of the round', pg.locator('.score-chip[data-locked]', has_text='Player 2').count() == 1)
        check('a claim that stands scores nothing yet', score(pg, 'Player 2') == 0)
    pg.get_by_role('button', name='Buzz for Player 1').click()
    check('tapping a name buzzes too', eventually(pg, lambda: pg.locator('.tide-for').inner_text() == 'Player 1, build it'))
    check('every buzz builds from the dealt numbers', pg.locator('.tide-floe').count() == 4)
    build(pg, ways[target])
    pg.click(f'button:has-text("Answer {target}")')
    check('an exact hit wins the round at once', eventually(pg, lambda: 'Player 1: on target, +10' in pg.locator('.ice-result').inner_text()))
    check('only that player scores', score(pg, 'Player 1') == 10 and score(pg, 'Player 2') == 0)
    check('their working is shown', 'Working by Player 1' in pg.locator('.tide-ways').inner_text())
    pg.wait_for_timeout(300)
    eventually(pg, lambda: pg.evaluate("document.activeElement?.closest('.ice-reveal') != null"))
    pg.keyboard.press('Enter')
    check('Enter moves to the next round', eventually(pg, lambda: pg.locator('.ice-reveal').count() == 0))

    # Round 2: a claim stands, the other player can't beat it, the claim scores
    pg.wait_for_selector('.tide-floe')
    target, nums = sea(pg)
    ways = reachable(nums)
    near = sorted((v for v in ways if 0 < abs(v - target) <= 10 and v not in nums), key=lambda v: abs(v - target))
    if near:
        v = near[0]
        off = abs(v - target)
        eventually(pg, lambda: pg.get_by_role('button', name='Buzz for Player 1').count() == 1)
        pg.keyboard.press('a')
        check('round 2 opens buzzers again', eventually(pg, lambda: pg.locator('.tide-for').count() == 1))
        build(pg, ways[v])
        pg.click(f'button:has-text("Answer {v}")')
        eventually(pg, lambda: pg.locator('.tide-best').count() == 1)
        # The buzzers reopen in the commit after the claim lands, so wait for them like a player would
        check('buzzers reopen after a claim stands', eventually(pg, lambda: pg.get_by_role('button', name='Buzz for Player 2').count() == 1))
        pg.keyboard.press('l')
        check('the other player can still buzz', eventually(pg, lambda: pg.locator('.tide-for').inner_text() == 'Player 2, build it'))
        build(pg, ways[v])
        pg.click(f'button:has-text("Answer {v}")')
        check('with everyone out, the claim that stood scores', eventually(pg, lambda: f'Player 1: {v}, {off} away, +{points(off)}' in pg.locator('.ice-result').inner_text()))
        check('the round stays over once it scores', pg.locator('.ice-reveal').count() == 1 and pg.locator('.tide-floe[tabindex="-1"]').count() > 0)
        # The result shows as the round ends; the point lands in the commit after it
        check('the claim that is not closer scores nothing', eventually(pg, lambda: score(pg, 'Player 1') == 10 + points(off)) and score(pg, 'Player 2') == 0)
    else:
        results.append('SKIP  no near value in this deal for the standing-claim round')

    # ---------- Phone width ----------
    m = b.new_context(viewport={'width': 375, 'height': 740}, locale='en-US', is_mobile=True, has_touch=True)
    m.add_init_script(INIT)
    mp = open_page(m)
    mp.goto(base + '/play/target-tide?mode=solo&depth=deep&n=10&big=4')
    mp.click('button:has-text("Start")')
    mp.wait_for_selector('.tide-floe')
    check('no horizontal overflow on a phone', mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    water = mp.locator('.tide-water').bounding_box()
    tiles = [mp.locator('.tide-floe').nth(i).bounding_box() for i in range(10)]
    check('all ten tiles fit inside the water', all(water['x'] <= t['x'] and t['x'] + t['width'] <= water['x'] + water['width'] for t in tiles))
    check('tiles are big enough to tap', all(t['height'] >= 44 and t['width'] >= 44 for t in tiles))
    if len(sys.argv) > 2:
        mp.screenshot(path=sys.argv[2] + '/tide-phone.png', full_page=True)

    b.close()

print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
