"""Fold Lines, played for real: solo and one shared device (rooms come in the next phase).

The test reads the net off the page the way a screen reader would, folds it its own way,
and works out every answer itself, so the game's folding is checked from outside:

  Wrapping a net round a cube is the same as rolling a die across the net and stamping
  each square onto whichever face touches it. The net on screen is the printed side;
  the die rolls on the back, which is the same net mirrored left to right.

    npm run build && npx vite preview --port 4179
    python tests/e2e/flows_fold_lines.py http://localhost:4179
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['fold-lines']));
"""

# ---------- Folding, the test's own way ----------

NORMAL = {'bottom': (0, 0, -1), 'top': (0, 0, 1), 'north': (0, 1, 0), 'south': (0, -1, 0), 'east': (1, 0, 0), 'west': (-1, 0, 0)}
ROLL = {
    # Where each position's face goes when the die tips that way
    (1, 0): {'east': 'bottom', 'top': 'east', 'west': 'top', 'bottom': 'west'},
    (-1, 0): {'west': 'bottom', 'top': 'west', 'east': 'top', 'bottom': 'east'},
    (0, -1): {'north': 'bottom', 'top': 'north', 'south': 'top', 'bottom': 'south'},
    (0, 1): {'south': 'bottom', 'top': 'south', 'north': 'top', 'bottom': 'north'},
}


def read_net(label):
    """'Cube net. Row 1: diamond in column 2. Row 2: ...' as {(column, row): symbol}"""
    cells = {}
    for row, items in re.findall(r'Row (\d+): ([^.]+)', label):
        for sym, col in re.findall(r'(\w+) in column (\d+)', items):
            cells[(int(col), int(row))] = sym
    return cells


def wrap(cells):
    """Rolls a die over the mirrored net: gives each symbol's outward direction on the cube"""
    mirrored = {(-x, y): s for (x, y), s in cells.items()}
    start = next(iter(mirrored))
    side = {}
    seen = set()

    def visit(at, die):
        # die maps each position to the face there, named by where that face started;
        # the square stamps the face on the bottom, which points the way it started
        seen.add(at)
        side[mirrored[at]] = NORMAL[die['bottom']]
        for step, moves in ROLL.items():
            nxt = (at[0] + step[0], at[1] + step[1])
            if nxt in mirrored and nxt not in seen:
                visit(nxt, {moves.get(pos, pos): face for pos, face in die.items()})

    visit(start, {p: p for p in NORMAL})
    assert len(side) == 6 and len(set(side.values())) == 6, 'not a cube net'
    return side


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def solve(side, sky, choices):
    """The right answer to the question on the sky, from the choices' labels"""
    by_dir = {v: k for k, v in side.items()}
    m = re.match(r'Which symbol is opposite the (\w+)\?', sky)
    if m:
        n = side[m.group(1)]
        return by_dir[(-n[0], -n[1], -n[2])]
    m = re.match(r'Do the (\w+) and the (\w+) touch\?', sky)
    if m:
        a, b = side[m.group(1)], side[m.group(2)]
        return 'Yes' if sum(x * y for x, y in zip(a, b)) == 0 else 'No'
    m = re.match(r'The (\w+) faces you and the (\w+) is on your right\. Which is on top\?', sky)
    if m:
        return by_dir[cross(side[m.group(1)], side[m.group(2)])]
    assert sky == 'Which cube does it fold into?', sky
    right = []
    for c in choices:
        t, l, r = re.match(r'Cube \d+: (\w+) on top, (\w+) on the front left, (\w+) on the front right', c).groups()
        if cross(side[l], side[r]) == side[t]:
            right.append(c)
    assert len(right) == 1, right
    return right[0]


# ---------- Driving the page ----------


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


def score(pg, who=None):
    chip = pg.locator('.score-chip', has_text=who) if who else pg.locator('.score-chip').first
    return int(chip.locator('.score-value').inner_text())


def pip(pg):
    return pg.locator('.ice-host .speech-line').first.text_content() or ''


def sky(pg):
    return pg.locator('.fl-sky-text').inner_text().replace('\n', ' ')


def study(pg):
    """Reads the net while it is up, then waits for the question"""
    pg.wait_for_selector('.fl-net', timeout=10000)
    side = wrap(read_net(pg.locator('.fl-net').get_attribute('aria-label')))
    pg.wait_for_selector('.fl-choice', timeout=15000)
    return side


def choices(pg):
    return pg.locator('.fl-choice').evaluate_all('els => els.map(e => e.getAttribute("aria-label"))')


def answer_of(pg, side):
    return solve(side, sky(pg), choices(pg))


def click_choice(pg, label):
    pg.locator(f'.fl-choice[aria-label="{label}"]').click()


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US')
    ctx.add_init_script(INIT)
    ctx.set_default_timeout(8000)

    # ---------- Setup ----------
    pg = open_page(ctx)
    pg.goto(base + '/play/fold-lines?mode=solo&depth=deep')
    kinds = pg.get_by_role('group', name='Questions', exact=True)
    kinds.wait_for()
    check('setup offers all four kinds of question, all on', kinds.locator('input[type=checkbox]').count() == 4 and kinds.locator('input:checked').count() == 4)
    check('one device is on offer', not pg.get_by_role('group', name='Way to play', exact=True).locator('input[value="device"]').is_disabled())
    clock = pg.get_by_role('group', name='Seconds to answer', exact=True)
    check('10, 15 or 20 seconds to answer, 15 by default', clock.locator('input[type=radio]').count() == 3 and clock.locator('input[value="15"]').is_checked())
    check('5, 8 or 10 rounds, 8 by default', pg.get_by_role('group', name='Rounds', exact=True).locator('input[value="8"]').is_checked())
    for name in ['Touching', 'On top', 'Which cube']:
        kinds.locator('label', has_text=name).click()
    check('the kinds go in the link', eventually(pg, lambda: 'kinds=o' in pg.url))
    check('the last kind cannot be switched off', eventually(pg, lambda: kinds.locator('label', has_text='Opposite').locator('input').is_disabled()))
    clock.locator('label', has_text='10').click()
    pg.get_by_role('group', name='Rounds', exact=True).locator('label', has_text='5').click()
    eventually(pg, lambda: 'time=10' in pg.url and 'rounds=5' in pg.url)
    pg.click('button:has-text("Start")')

    # ---------- Round 1: study, a pause that deals again, then a right answer ----------
    pg.wait_for_selector('.fl-net')
    check('the net is up with a count to the fold', 'Folds in' in pg.locator('.fl-sky-label').inner_text() and sky(pg) in ('5 s', '4 s'))
    check('the net is a real cube net of six symbols', len(read_net(pg.locator('.fl-net').get_attribute('aria-label'))) == 6)
    first = pg.locator('.fl-net').get_attribute('aria-label')
    pg.wait_for_timeout(1500)
    pg.keyboard.press('p')
    check('pausing hides the net', eventually(pg, lambda: pg.locator('.fl-net').count() == 0))
    pg.click('button:has-text("Resume")')
    check('resuming deals a new net with the full time', eventually(pg, lambda: pg.locator('.fl-net').count() == 1) and sky(pg) == '5 s' and pg.locator('.fl-net').get_attribute('aria-label') != first)
    side = study(pg)
    check('the question is about the opposite face', sky(pg).startswith('Which symbol is opposite the'))
    check('five symbols to pick from', len(choices(pg)) == 5)
    check('the first answer has the focus', eventually(pg, lambda: pg.evaluate("document.activeElement?.classList.contains('fl-choice')")))
    right = answer_of(pg, side)
    click_choice(pg, right)
    check('the answer the test folded is the one the game marks right', eventually(pg, lambda: 'You: right, +10' in pg.locator('.ice-result').inner_text()) and score(pg) == 10)
    check('the net comes back with the faces marked', pg.locator('.fl-square[data-mark=ask]').count() == 1 and pg.locator('.fl-square[data-mark=answer]').count() == 1)
    check('the answer is marked right', pg.locator('.fl-choice[data-state=right]').get_attribute('aria-label') == f'{right}, the right answer')
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')

    # ---------- Round 2: a wrong pick ----------
    side = study(pg)
    right = answer_of(pg, side)
    wrong = next(c for c in choices(pg) if c != right)
    click_choice(pg, wrong)
    check('a wrong pick scores nothing and names the answer', eventually(pg, lambda: f'Not that one. It was {right}' in pg.locator('.ice-result').inner_text()) and score(pg) == 10)
    check('the pick and the answer are both marked', pg.locator('.fl-choice[data-state=wrong]').get_attribute('aria-label') == f'{wrong}, picked, not right' and pg.locator('.fl-choice[data-state=right]').count() == 1)
    check('Pip gives the answer', f'It was {right}.' in pip(pg))
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')

    # ---------- Round 3: the clock runs out ----------
    side = study(pg)
    right = answer_of(pg, side)
    check('time up names the answer', eventually(pg, lambda: f'Time. It was {right}' in pg.locator('.ice-result').inner_text(), 13000))
    check('and scores nothing', score(pg) == 10)
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')
    for _ in range(2):
        side = study(pg)
        click_choice(pg, answer_of(pg, side))
        pg.wait_for_selector('.ice-result')
        pg.wait_for_timeout(300)
        pg.click('.ice-reveal button')
    check('results show', eventually(pg, lambda: pg.locator('#results-title').is_visible()))
    check('results name the setup', 'Opposite, 10 s to answer' in pg.locator('.results-kicker').inner_text() or 'opposite, 10 s to answer' in pg.locator('.results-kicker').inner_text())
    check('the score adds up: three right of five', '30' in pg.locator('#results-title').inner_text() and pg.locator('.results-stats dd').nth(2).inner_text() == '60%')

    # ---------- Every other kind, answered the test's way ----------
    for kind, ask in [('t', 'Do the'), ('p', 'faces you and'), ('c', 'Which cube')]:
        pg.goto(base + f'/play/fold-lines?mode=solo&depth=mid&kinds={kind}&rounds=5')
        pg.click('button:has-text("Start")')
        agreed = 0
        for r in range(3):
            side = study(pg)
            if r == 0:
                check(f'only "{ask}" questions when that is the one kind on', ask in sky(pg))
            click_choice(pg, answer_of(pg, side))
            pg.wait_for_selector('.ice-result')
            agreed += 'right, +10' in pg.locator('.ice-result').inner_text()
            pg.wait_for_timeout(300)
            pg.click('.ice-reveal button')
        check(f'all three "{ask}" answers the test folded are the ones the game marks right', agreed == 3)
        if kind == 'p':
            side = study(pg)
            check('the on-top question draws the cube with a question mark on top', pg.locator('.fl-water .fl-cube text').text_content() == '?')
        if kind == 'c':
            side = study(pg)
            check('four cubes to pick from, each named face by face', len(choices(pg)) == 4 and all(c.startswith('Cube ') for c in choices(pg)))
            right = answer_of(pg, side)
            click_choice(pg, right)
            pg.wait_for_selector('.ice-result')
            check('the right cube’s three faces are marked on the net', pg.locator('.fl-square[data-mark=answer]').count() == 3)

    # ---------- One device, two players ----------
    pg.goto(base + '/play/fold-lines?mode=device&depth=deep&kinds=o&rounds=5')
    pg.click('button:has-text("Start")')
    pg.wait_for_selector('.fl-net')
    pg.keyboard.press('a')
    check('buzzers stay shut while the net is up', pg.locator('.score-chip[data-buzzed]').count() == 0)
    side = study(pg)
    right = answer_of(pg, side)
    wrong = next(c for c in choices(pg) if c != right)
    check('the answers show before anyone buzzes, but do nothing', pg.locator('.fl-choice[aria-disabled]').count() == 5)
    pg.locator(f'.fl-choice[aria-label="{right}"]').click(force=True)
    check('a pick before a buzz counts for no one', pg.locator('.ice-result').count() == 0)
    pg.keyboard.press('l')
    check('a key buzzes once the question is up', eventually(pg, lambda: pg.locator('.score-chip[data-buzzed]', has_text='Player 2').count() == 1))
    check('the buzzer gets the answers, focus on the first', eventually(pg, lambda: pg.locator('.fl-choices').get_attribute('aria-label') == 'Player 2, pick one' and pg.evaluate("document.activeElement?.classList.contains('fl-choice')")))
    click_choice(pg, wrong)
    check('a wrong pick locks that player out', eventually(pg, lambda: pg.locator('.score-chip[data-locked]', has_text='Player 2').count() == 1))
    check('without giving the wrong pick away', pg.locator('.fl-choice[data-state]').count() == 0 and pg.locator('.ice-result').count() == 0)
    check('Pip asks the others', eventually(pg, lambda: 'Not Player 2. Anyone else?' in pip(pg)))
    pg.get_by_role('button', name='Buzz for Player 1').click()
    check('tapping a name buzzes too', eventually(pg, lambda: pg.locator('.fl-choices').get_attribute('aria-label') == 'Player 1, pick one'))
    click_choice(pg, right)
    check('the right pick scores for whoever buzzed', eventually(pg, lambda: 'Player 1: right, +10' in pg.locator('.ice-result').inner_text()))
    check('only that player scores', score(pg, 'Player 1') == 10 and score(pg, 'Player 2') == 0)
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')

    side = study(pg)
    right = answer_of(pg, side)
    pg.keyboard.press('a')
    check('whoever buzzes and does not pick in time is locked out', eventually(pg, lambda: pg.locator('.score-chip[data-locked]', has_text='Player 1').count() == 1, 10000))
    pg.keyboard.press('l')
    eventually(pg, lambda: pg.locator('.fl-choices').get_attribute('aria-label') == 'Player 2, pick one')
    click_choice(pg, next(c for c in choices(pg) if c != right))
    check('when everyone misses, Pip gives the answer', eventually(pg, lambda: f'Nobody. It was {right}.' in pip(pg)) and 'Nobody had it' in pg.locator('.ice-result').inner_text())

    # ---------- Reduced motion: the net still folds away ----------
    rm = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US', reduced_motion='reduce')
    rm.add_init_script(INIT)
    rp = open_page(rm)
    rp.goto(base + '/play/fold-lines?mode=solo&depth=deep')
    rp.click('button:has-text("Start")')
    check('asking for less motion still gets to the question', eventually(rp, lambda: rp.locator('.fl-choice').count() > 0, 9000))
    rm.close()

    # ---------- Phone width ----------
    m = b.new_context(viewport={'width': 375, 'height': 740}, locale='en-US', is_mobile=True, has_touch=True)
    m.add_init_script(INIT)
    mp = open_page(m)
    mp.goto(base + '/play/fold-lines?mode=solo&depth=deep&kinds=c')
    mp.click('button:has-text("Start")')
    mp.wait_for_selector('.fl-net')
    water = mp.locator('.fl-water').bounding_box()
    net = mp.locator('.fl-net').bounding_box()
    check('the net fits inside the water on a phone', water['x'] <= net['x'] and net['x'] + net['width'] <= water['x'] + water['width'])
    side = study(mp)
    sizes = mp.locator('.fl-choice').evaluate_all('els => els.map(e => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height) })')
    check('the cube answers are big enough to tap', len(sizes) == 4 and min(sizes) >= 44)
    check('no horizontal overflow on a phone', mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    click_choice(mp, answer_of(mp, side))
    check('a right cube on a phone scores', eventually(mp, lambda: 'right, +10' in mp.locator('.ice-result').inner_text()))
    if len(sys.argv) > 2:
        mp.screenshot(path=sys.argv[2] + '/fold-phone.png', full_page=True)

    b.close()

print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
