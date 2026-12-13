"""Snapshot, played for real: a room of three phones.

The test studies the harbour the way a screen reader would, from the picture's label, then
plays the turns: a right pick by key, a miss that passes the question on with the choice
crossed out, a turn left to run out, and misses until a player is knocked out and the last
two stand.

Needs a build with Supabase keys (or VITE_ROOMS_LOCAL=1).

    VITE_ROOMS_LOCAL=1 npx vite build && npx vite preview --port 4179
    python tests/e2e/flows_snapshot.py http://localhost:4179
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['snapshot']));
"""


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


def pip(pg):
    return pg.locator('.room-pip .speech-line').first.text_content() or ''


def seat(pg, who):
    return int(pg.locator('.room-scores .seat', has_text=who).locator('.seat-score').inner_text().split()[0].replace('−', '-'))


def read_scene(label):
    """The harbour from its label"""
    boats = [dict(hull=h, number=int(n), flag=f) for h, n, f in re.findall(r'(\w+) boat number (\d+) with a (\w+) flag', label)]
    num = lambda pat: int(re.search(pat, label).group(1))
    return dict(
        boats=boats,
        penguins=num(r'(\d+) penguins'),
        crates=num(r'(\d+) crates'),
        gulls=num(r'(\d+) gulls'),
        buoys=re.search(r'Buoys: ([^.]*)\.', label).group(1).split(', '),
        bunting=re.search(r'Flags on the line: ([^.]*)\.', label).group(1).split(', '),
        lighthouse=re.search(r'has (\w+) stripes', label).group(1),
        clock=num(r"clock shows (\d+) o'clock"),
        things=re.search(r'Lying about: (.*)$', label).group(1).split(', '),
    )


def truth(s, q):
    """The right answer, in the words a choice shows"""
    if 'penguins' in q: return str(s['penguins'])
    if 'crates' in q: return str(s['crates'])
    if 'gulls' in q: return str(s['gulls'])
    if 'flags hung' in q: return str(len(s['bunting']))
    if m := re.search(r'How many (\w+) buoys', q): return str(s['buoys'].count(m.group(1)))
    if m := re.search(r'number was on the (\w+) boat', q): return str(next(b['number'] for b in s['boats'] if b['hull'] == m.group(1)))
    if m := re.search(r'flag on boat (\d+)', q): return next(b['flag'] for b in s['boats'] if b['number'] == int(m.group(1))).capitalize()
    if m := re.search(r'colour was boat (\d+)', q): return next(b['hull'] for b in s['boats'] if b['number'] == int(m.group(1))).capitalize()
    if 'furthest left' in q: return s['boats'][0]['hull'].capitalize()
    if 'furthest right' in q: return s['boats'][-1]['hull'].capitalize()
    if 'clock' in q: return f"{s['clock']} o'clock"
    if 'lighthouse' in q: return s['lighthouse'].capitalize()
    if 'in the harbour' in q: return 'THING'
    raise AssertionError('unknown question: ' + q)


def choices(pg):
    return pg.locator('.snap-choice .snap-choice-text').all_inner_texts()


def right_index(pg, s):
    q = pg.locator('.snap-q').inner_text()
    want = truth(s, q)
    texts = choices(pg)
    if want == 'THING':
        return next(i for i, x in enumerate(texts) if x.lower() in s['things'])
    return texts.index(want)


def wrong_index(pg, s):
    """A choice that is wrong and not yet crossed out"""
    r = right_index(pg, s)
    out = pg.locator('.snap-choice').evaluate_all('es => es.map(e => e.hasAttribute("data-out"))')
    return next(i for i in range(4) if i != r and not out[i])


def card(pg):
    return pg.locator('.snap-card-n').inner_text()


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US')
    ctx.add_init_script(INIT)
    ctx.set_default_timeout(8000)

    def page(phone=False):
        pg = ctx.new_page()
        if phone:
            pg.set_viewport_size({'width': 390, 'height': 844})
        pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        pg.on('pageerror', lambda e: errors.append(str(e)))
        return pg

    # ---------- The game page and the lobby ----------
    ana = page()
    ana.goto(base + '/play/snapshot')
    ana.get_by_role('group', name='Way to play', exact=True).wait_for()
    check('the setup greys solo out and picks the room', ana.locator('input[type=radio][value=solo]').is_disabled() and ana.locator('input[type=radio][value=room]').is_checked())
    ana.click('.setup-actions .btn-primary')
    check('Start opens a room for Snapshot', eventually(ana, lambda: '/rooms' in ana.url and 'game=snapshot' in ana.url))
    ana.goto(base + '/rooms?game=snapshot')
    ana.get_by_role('group', name='Depth', exact=True).locator('label', has_text='Deep').click()
    ana.get_by_role('group', name='Room size', exact=True).locator('label', has_text='4').click()
    ana.fill('#create-name', 'Ana')
    ana.click('button:has-text("Open room")')
    ana.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    code = re.search(r'room=([A-Z0-9]{6})', ana.url).group(1)
    check('the lobby names the rules', eventually(ana, lambda: 'Two lives each, 20 s a turn' in ana.locator('.lobby-game').inner_text()))
    phones = {}
    for n in ['Budi', 'Cita']:
        g = page(phone=True)
        g.goto(f'{base}/rooms?join={code}')
        g.fill('#join-name', n)
        g.click('button:has-text("Join room")')
        g.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
        phones[n] = g
    budi, cita = phones['Budi'], phones['Cita']
    # Start only once the host has all three in their seats, or a late one only watches
    check('all three are seated', eventually(ana, lambda: ana.locator('.seat[data-filled]').count() == 3 and ana.locator('button:has-text("Start game")').is_enabled()))
    ana.click('button:has-text("Start game")')

    # ---------- Studying ----------
    for pg in (ana, budi, cita):
        pg.wait_for_selector('.snap-board[data-stage=study] .snap-harbour', timeout=20000)
    started = ana.evaluate('performance.now()')
    label = ana.locator('.snap-harbour').get_attribute('aria-label')
    check('every phone draws the same harbour', budi.locator('.snap-harbour').get_attribute('aria-label') == label == cita.locator('.snap-harbour').get_attribute('aria-label'))
    s = read_scene(label)
    check(f'deep: three boats, each its own hull and number ({len(s["boats"])})', len(s['boats']) == 3 and len({x['hull'] for x in s['boats']}) == 3)
    check('the picture draws them all', ana.locator('.snap-harbour text').count() == 3)
    check('a bar drains for the study', ana.locator('.snap-study').count() == 1)
    check('the panel says what comes', 'Study the harbour: 20 seconds' in ana.locator('.ice-status').inner_text())
    check('Pip gives the time', '20 seconds' in pip(ana))
    check('the table seats three, two lives each', ana.locator('.snap-seat').count() == 3 and ana.locator('.snap-life:not([data-lost])').count() == 6)
    check('a phone shows the harbour in view', budi.evaluate("document.querySelector('.snap-scene').getBoundingClientRect().top < innerHeight / 2"))

    # ---------- Turn 1: Ana, right, by key ----------
    for pg in (ana, budi, cita):
        pg.wait_for_selector('.snap-board[data-stage=ask] .snap-card', timeout=24000)
    took = ana.evaluate('performance.now()') - started
    check(f'the harbour goes after its 20 s ({took / 1000:.1f} s)', 19000 <= took <= 22000 and ana.locator('.snap-harbour').count() == 0)
    check('every phone asks the same question', budi.locator('.snap-q').inner_text() == ana.locator('.snap-q').inner_text() == cita.locator('.snap-q').inner_text())
    check('Ana answers first; only her phone takes picks', ana.locator('button.snap-choice').count() == 4 and budi.locator('button.snap-choice').count() == 0 and 'Your turn' in card(ana) and "Ana's turn" in card(budi))
    check('the table shows who is answering', budi.locator('.snap-seat[data-turn]').inner_text().startswith('Ana'))
    check('the turn clock runs', ana.locator('.snap-card .ice-clock').count() == 1)
    r = right_index(ana, s)
    pick = choices(ana)[r]
    ana.keyboard.press(str(r + 1))
    check('a right pick moves to the next question and the next player', eventually(budi, lambda: 'Question 2 of 6' in card(budi) and 'Your turn' in card(budi)))
    check('every phone says how it went', f'Ana picked {pick}. Right.' in budi.locator('.snap-last').inner_text() and f'You picked {pick}. Right.' in ana.locator('.snap-last').inner_text())

    # ---------- Turn 2: Budi misses; the question passes on, crossed out ----------
    w = wrong_index(budi, s)
    miss = choices(budi)[w]
    budi.locator('button.snap-choice').nth(w).click()
    check('a miss passes the same question to the next player', eventually(cita, lambda: 'Your turn' in card(cita) and 'Question 2 of 6' in card(cita)))
    check('with the wrong choice crossed out and closed', cita.locator('button.snap-choice[data-out]').count() == 1 and cita.locator('button.snap-choice[data-out]').is_disabled() and miss in cita.locator('.snap-choice[data-out]').inner_text())
    check('and a life gone', f'Budi picked {miss}. Wrong, one life lost.' in cita.locator('.snap-last').inner_text() and ana.locator('.snap-seat', has_text='Budi').locator('.snap-life[data-lost]').count() == 1)

    # ---------- Turn 3: Cita lets the clock run out ----------
    check('a turn left alone runs out, costing a life', eventually(ana, lambda: 'Your turn' in card(ana), 24000) and 'Cita ran out of time. One life lost.' in ana.locator('.snap-last').inner_text())
    check('running out crosses nothing out', ana.locator('.snap-choice[data-out]').count() == 1)

    # ---------- Turns 4 and 5: Ana misses, Budi misses on his last life ----------
    ana.locator('button.snap-choice').nth(wrong_index(ana, s)).click()
    check('Budi is up with one life', eventually(budi, lambda: 'Your turn' in card(budi)) and budi.locator('.snap-choice[data-out]').count() == 2)
    budi.locator('button.snap-choice').nth(wrong_index(budi, s)).click()
    for pg in (ana, budi, cita):
        pg.wait_for_selector('.snap-board[data-stage=review] .snap-harbour', timeout=6000)
    check('a knockout leaves two standing, so the harbour shows again', ana.locator('.snap-harbour').get_attribute('aria-label') == label)
    last = cita.locator('.snap-last').inner_text()
    check(f'every phone says Budi is out and what it was ({last})', 'Budi is out.' in last and 'It was ' in last)
    check('the table marks Budi out', cita.locator('.snap-seat[data-out]').inner_text().startswith('Budi'))
    check('the two left standing score for outlasting him', eventually(cita, lambda: seat(cita, 'Ana') == 1 and seat(cita, 'Cita') == 1 and seat(cita, 'Budi') == 0))
    check('Pip names the last two', eventually(cita, lambda: 'Ana and Cita are the last two standing.' in pip(cita)))
    check('results come next', 'Results in' in ana.locator('.ice-next').inner_text())
    ana.click('button:has-text("Show results")')
    check('results show everywhere', eventually(budi, lambda: budi.locator('[data-room-phase="results"]').count() == 1))
    check('the last two share the win', 'A tie at the top' in budi.locator('#results-title').inner_text())
    check('no sideways scroll on a phone', budi.evaluate('document.documentElement.scrollWidth <= innerWidth'))

    b.close()

print()
print('console errors:', errors or 'none')
fails = [r for r in results if r.startswith('FAIL')]
print(f'{len(results) - len(fails)}/{len(results)} passed')
sys.exit(1 if fails or errors else 0)
