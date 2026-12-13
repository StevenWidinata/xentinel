"""Glint Grid, played for real: solo, and a room of two phones.

The test reads the gems off the grid while they show, puts them back (right, in the wrong
squares, with wrong numbers, then too slowly) and answers every question from what it saw.

The room part needs a build with Supabase keys (or VITE_ROOMS_LOCAL=1).

    VITE_ROOMS_LOCAL=1 npx vite build && npx vite preview --port 4179
    python tests/e2e/flows_glint_grid.py http://localhost:4179
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []
SIZE = 5  # shallow
LABEL = re.compile(r'^row (\d+), column (\d+): (\w+ \w+), (\d)$')

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['glint-grid']));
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


def score(pg):
    return int(pg.locator('.score-value').first.inner_text().replace('−', '-'))


def pip(pg):
    return pg.locator('.ice-host .speech-line, .room-pip .speech-line').first.text_content() or ''


def seat(pg, who):
    return int(pg.locator('.room-scores .seat', has_text=who).locator('.seat-score').inner_text().split()[0].replace('−', '-'))


def result(pg):
    return pg.locator('.ice-result').inner_text() if pg.locator('.ice-result').count() else ''


def phase(pg):
    return pg.locator('.gg-board').get_attribute('data-phase')


def read_gems(pg):
    """{gem name: (cell, number)} from the grid while the gems show"""
    gems = {}
    for i, label in enumerate(pg.locator('.gg-grid .gg-cell').evaluate_all('es => es.map(e => e.getAttribute("aria-label") || "")')):
        m = LABEL.match(label)
        if m:
            r, c, name, n = m.groups()
            assert (int(r) - 1) * SIZE + int(c) - 1 == i
            gems[name] = (i, int(n))
    return gems


def look(pg):
    pg.wait_for_selector('.gg-board[data-phase=look]')
    eventually(pg, lambda: len(read_gems(pg)) > 0, 3000)
    gems = read_gems(pg)
    pg.wait_for_selector('.gg-board[data-phase=place]', timeout=20000)
    return gems


def tray_names(pg):
    return pg.locator('.gg-tray-gem').evaluate_all('es => es.map(e => e.getAttribute("aria-label"))')


def place(pg, name, cell, number):
    """Takes the gem in hand if it isn't already, gives it its number by key, then puts it down.
    A gem with a number moves the hand on as it lands, so the number goes first"""
    i = tray_names(pg).index(name)
    gem = pg.locator('.gg-tray-gem').nth(i)
    if gem.get_attribute('aria-pressed') != 'true':
        gem.click()
    pg.keyboard.press(str(number))
    pg.locator('button.gg-cell').nth(cell).click()


def free_cells(gems, n):
    taken = {c for c, _ in gems.values()}
    return [c for c in range(SIZE * SIZE) if c not in taken][:n]


def question(pg):
    return pg.locator('.gg-ask .ctl-label, .gg-ask .gg-ask-q').first.inner_text()


def truth(gems, q):
    """The right answer to a question, from the gems as they were, and how to give it"""
    nums = list(gems.values())
    if m := re.search(r'gems in row (\d+)', q):
        return 'type', sum(n for c, n in nums if c // SIZE == int(m.group(1)) - 1)
    if m := re.search(r'gems in column (\d+)', q):
        return 'type', sum(n for c, n in nums if c % SIZE == int(m.group(1)) - 1)
    if m := re.search(r'gem in row (\d+), column (\d+)', q):
        cell = (int(m.group(1)) - 1) * SIZE + int(m.group(2)) - 1
        return 'type', next(n for c, n in nums if c == cell)
    if m := re.search(r'Where was the (\w+ \w+)\?', q):
        return 'cell', gems[m.group(1)][0]
    if m := re.search(r'number above (\d)', q):
        return 'type', sum(1 for _, n in nums if n > int(m.group(1)))
    if 'biggest' in q or 'smallest' in q:
        return 'pick', 'biggest' if 'biggest' in q else 'smallest'
    raise AssertionError('unknown question: ' + q)


def answer(pg, gems, right, kinds):
    q = question(pg)
    how, a = truth(gems, q)
    kinds.add(how)
    if how == 'type':
        box = pg.locator('.ice-answer-input')
        box.fill(str(a if right else a + 1))
        box.press('Enter')
    elif how == 'cell':
        cell = a if right else free_cells(gems, 1)[0]
        pg.locator('button.gg-cell').nth(cell).click()
    else:
        names = pg.locator('.gg-choice').all_inner_texts()
        by = sorted(names, key=lambda x: gems[x][1])
        want = by[-1] if a == 'biggest' else by[0]
        pick = want if right else next(x for x in names if x != want)
        pg.locator('.gg-choice', has_text=pick).click()
    return q


def answer_all(pg, gems, right, n, kinds):
    for k in range(n):
        eventually(pg, lambda: f'Question {k + 1} of {n}' in pg.locator('.gg-ask-n').inner_text(), 3000)
        answer(pg, gems, right, kinds)


def done(pg):
    pg.get_by_role('button', name='Done', exact=True).click()


def next_round(pg):
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US')
    ctx.add_init_script(INIT)
    ctx.set_default_timeout(8000)
    kinds = set()

    # ---------- Setup ----------
    pg = open_page(ctx)
    pg.goto(base + '/play/glint-grid?depth=shallow')
    way = pg.get_by_role('group', name='Way to play', exact=True)
    check('solo and a room are offered', eventually(pg, lambda: way.locator('input[type=radio]').count() == 2))
    clock = pg.get_by_role('group', name='Seconds to place', exact=True)
    check('setup offers 45, 60 or 90 seconds, 60 by default', clock.locator('input[type=radio]').count() == 3 and clock.locator('input[value="60"]').is_checked())
    qs = pg.get_by_role('group', name='Questions after placing', exact=True)
    check('3 or 5 questions, 3 by default', qs.locator('input[type=radio]').count() == 2 and qs.locator('input[value="3"]').is_checked())
    rounds = pg.get_by_role('group', name='Rounds', exact=True)
    check('3, 5 or 8 rounds, 3 by default', rounds.locator('input[type=radio]').count() == 3 and rounds.locator('input[value="3"]').is_checked())
    clock.locator('label', has_text='45').click()
    check('the clock goes in the link', eventually(pg, lambda: 'time=45' in pg.url))
    pg.click('button:has-text("Start")')

    # ---------- Round 1: look, with a pause in it, then everything right ----------
    pg.wait_for_selector('.gg-board[data-phase=look]')
    started = pg.evaluate('performance.now()')
    check('Pip gives the gems and the time to look', '4 gems, 10 seconds' in pip(pg))
    check('the gems show on a 5 by 5 grid, nothing to tap yet', pg.locator('.gg-grid .gg-cell').count() == 25 and pg.locator('button.gg-cell').count() == 0)
    check('rows and columns are numbered along the edges', pg.locator('.gg-frame > .gg-label').count() == 5 and pg.locator('.gg-rows .gg-label').count() == 5)
    gems = read_gems(pg)
    check('shallow shows 4 gems, no two alike', len(gems) == 4)
    pg.wait_for_timeout(1000)
    pg.keyboard.press('p')
    check('pausing hides the gems', eventually(pg, lambda: pg.locator('.gg-hidden').count() == 1 and pg.locator('.gg-grid').count() == 0))
    pg.wait_for_timeout(2500)
    pg.click('button:has-text("Resume")')
    check('resuming shows the same gems', eventually(pg, lambda: read_gems(pg) == gems))
    pg.wait_for_selector('.gg-board[data-phase=place]', timeout=20000)
    took = pg.evaluate('performance.now()') - started
    check(f'the gems show for 10 s, the pause not counted ({took / 1000:.1f} s with a 2.5 s pause)', 12300 <= took <= 14300)

    check('the gems vanished: 25 empty squares to tap', pg.locator('button.gg-cell').count() == 25 and pg.locator('.gg-grid .gg-gem').count() == 0)
    check('the tray holds the 4 gems with no numbers', sorted(tray_names(pg)) == sorted(gems) and pg.locator('.gg-tray .gg-gem-n').count() == 0)
    check('the first gem is in hand', pg.locator('.gg-tray-gem').first.get_attribute('aria-pressed') == 'true')
    check('Done waits for a gem', pg.get_by_role('button', name='Done', exact=True).is_disabled())
    check('the placing clock runs', pg.locator('.gg-place .ice-clock').count() == 1)
    check('Pip says to put them back', 'Put each one back' in pip(pg))
    check('the grid takes one tab stop', pg.locator('button.gg-cell[tabindex="0"]').count() == 1)

    first = tray_names(pg)[0]
    cell, number = gems[first]
    wrong = free_cells(gems, 1)[0]
    btns = pg.locator('button.gg-cell')
    btns.nth(0).focus()
    for _ in range(wrong % SIZE):
        pg.keyboard.press('ArrowRight')
    for _ in range(wrong // SIZE):
        pg.keyboard.press('ArrowDown')
    pg.keyboard.press('Space')
    check('arrow keys move through the grid and Space puts the gem down', btns.nth(wrong).locator('.gg-gem').count() == 1)
    check('a gem down with no number shows a question mark', btns.nth(wrong).locator('.gg-gem-n').inner_text() == '?')
    check('it stays in hand until it has a number', pg.locator('.gg-tray-gem').first.get_attribute('aria-pressed') == 'true')
    pg.get_by_role('group', name=f'Number for the {first}').get_by_role('button', name=str(number), exact=True).click()
    check('the pad numbers it, and the next gem comes into hand', btns.nth(wrong).locator('.gg-gem-n').inner_text() == str(number) and pg.locator('.gg-tray-gem').nth(1).get_attribute('aria-pressed') == 'true')
    btns.nth(wrong).click()
    check('tapping a placed gem picks it up again', pg.locator('.gg-tray-gem').first.get_attribute('aria-pressed') == 'true' and btns.nth(wrong).get_attribute('data-mark') == 'held')
    btns.nth(wrong).click()
    check('tapping it once more lifts it back to the tray', btns.nth(wrong).locator('.gg-gem').count() == 0 and '0 of 4 placed' in pg.locator('.gg-count').inner_text())
    for name, (c, n) in gems.items():
        place(pg, name, c, n)
    check('the panel counts every gem down', '4 of 4 placed' in pg.locator('.gg-count').inner_text() and 'Every gem is down' in pg.locator('.gg-place').inner_text())
    done(pg)
    check('questions follow, with their own clock', eventually(pg, lambda: phase(pg) == 'ask') and pg.locator('.gg-ask .ice-clock').count() == 1)
    check('Pip asks from memory', 'From memory now' in pip(pg))
    check('the grid is empty while asking', pg.locator('.gg-grid .gg-gem').count() == 0)
    answer_all(pg, gems, True, 3, kinds)
    check('everything right scores 3 a gem and 2 a question', eventually(pg, lambda: '4 of 4 in place, 4 numbers, 3 of 3 answers, +18' in result(pg)) and score(pg) == 18)
    check('every gem is marked in its square', pg.locator('.gg-cell[data-mark=right]').count() == 4)
    check('every question is listed as right', pg.locator('.gg-answer[data-right]').count() == 3)
    check('a key explains the marks', pg.locator('.gg-legend li').count() == 4)
    check('Pip cheers', 'Every gem, every number, every answer.' in pip(pg))
    next_round(pg)

    # ---------- Round 2: right numbers in the wrong squares, wrong answers ----------
    gems = look(pg)
    spots = free_cells(gems, 4)
    for (name, (_, n)), c in zip(gems.items(), spots):
        place(pg, name, c, n)
    done(pg)
    answer_all(pg, gems, False, 3, kinds)
    check('right numbers in wrong squares score 1 each, wrong answers nothing', eventually(pg, lambda: '0 of 4 in place, 4 numbers, 0 of 3 answers, +4' in result(pg)) and score(pg) == 22)
    check('the real squares show, with a ghost where each went', pg.locator('.gg-cell[data-mark=missed]').count() == 4 and pg.locator('.gg-cell[data-mark=ghost]').count() == 4)
    check('each answer is listed beside the right one', pg.locator('.gg-answer:not([data-right])').count() == 3 and pg.locator('.gg-answer').first.inner_text().count('It was') == 1)
    check('Pip counts what landed', '0 of 4 in place, 0 of 3 answers right.' in pip(pg))
    next_round(pg)

    # ---------- Round 3: wrong numbers, the placing clock runs out, a question too ----------
    gems = look(pg)
    names = list(gems)
    for name in names[:2]:
        c, n = gems[name]
        place(pg, name, c, n % 9 + 1)
    check('the placing clock running out moves on to the questions', eventually(pg, lambda: phase(pg) == 'ask', 47000))
    answer_all(pg, gems, False, 2, kinds)
    check('a question left alone times out', eventually(pg, lambda: phase(pg) == 'reveal', 18000))
    check('two gems in place with wrong numbers score 4', '2 of 4 in place, 0 numbers, 0 of 3 answers, +4' in result(pg) and score(pg) == 26)
    check('a wrong number shows beside the real one', pg.locator('.gg-their-n').count() == 2)
    check('the question that ran out shows no answer', 'no answer' in pg.locator('.gg-answer').nth(2).inner_text())
    next_round(pg)
    check('results show', eventually(pg, lambda: pg.locator('#results-title').is_visible()))
    check('results name the setup', '45 s to place, 3 questions' in pg.locator('.results-kicker').inner_text())
    check(f'more than one way of answering came up ({", ".join(sorted(kinds))})', len(kinds) >= 2)

    # ---------- Room: two phones ----------
    host = open_page(ctx)
    host.goto(base + '/rooms?game=glint-grid')
    host.get_by_role('group', name='Depth', exact=True).locator('label', has_text='Shallow').click()
    host.fill('#create-name', 'Ana')
    host.click('button:has-text("Open room")')
    host.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    code = re.search(r'room=([A-Z0-9]{6})', host.url).group(1)
    host.get_by_role('group', name='Seconds to place', exact=True).locator('label', has_text='45').click()
    check('lobby shows the setup', eventually(host, lambda: '45 s to place, 3 questions' in host.locator('.lobby-game').inner_text()))

    guest = open_page(ctx)
    guest.goto(f'{base}/rooms?join={code}')
    guest.fill('#join-name', 'Budi')
    guest.click('button:has-text("Join room")')
    guest.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    check('guest sees the setup', eventually(guest, lambda: '45 s to place, 3 questions' in guest.locator('.lobby-game').inner_text()))
    eventually(host, lambda: host.locator('button:has-text("Start game")').is_enabled())
    host.click('button:has-text("Start game")')

    # Round 1: both place every gem; the host answers everything right, the guest everything wrong
    host.wait_for_selector('.gg-board[data-phase=look]', timeout=20000)
    guest.wait_for_selector('.gg-board[data-phase=look]', timeout=20000)
    check('no buzzer in a room where everyone places', host.locator('.buzzer').count() == 0 and guest.locator('.buzzer').count() == 0)
    check('every phone shows the same gems', eventually(guest, lambda: len(read_gems(guest)) == 4 and read_gems(guest) == read_gems(host)))
    gems = look(guest)
    host.wait_for_selector('.gg-board[data-phase=place]', timeout=5000)
    check('the gems vanish on every phone at once', host.locator('button.gg-cell').count() == 25)
    for name, (c, n) in gems.items():
        place(guest, name, c, n)
    done(guest)
    check('the guest waits after Done', eventually(guest, lambda: 'Your gems are down. Waiting for the others' in guest.locator('.ice-status').inner_text()))
    check('and sees how many are in', eventually(guest, lambda: '1 of 2 answered' in guest.locator('.ice-status').inner_text()))
    check('placed gems can no longer move', guest.locator('button.gg-cell').count() == 0 and guest.locator('.gg-grid .gg-gem').count() == 4)
    for name, (c, n) in gems.items():
        place(host, name, c, n)
    done(host)
    check('everyone is down, so the questions start on both phones', eventually(guest, lambda: phase(guest) == 'ask') and eventually(host, lambda: phase(host) == 'ask'))
    for k in range(3):
        eventually(guest, lambda: f'Question {k + 1} of 3' in guest.locator('.gg-ask-n').inner_text(), 3000)
        eventually(host, lambda: f'Question {k + 1} of 3' in host.locator('.gg-ask-n').inner_text(), 3000)
        if k == 0:
            check('both phones ask the same question', question(guest) == question(host))
        answer(guest, gems, False, kinds)
        if k == 0:
            check('an answer locks in and waits for the others', eventually(guest, lambda: 'Answer in. Waiting for the others' in guest.locator('.gg-ask').inner_text()) and 'Question 1 of 3' in guest.locator('.gg-ask-n').inner_text())
        answer(host, gems, True, kinds)
    check('after the last answer the round is revealed', eventually(guest, lambda: guest.locator('.gg-rank').count() == 2))
    check('most points first', guest.locator('.gg-rank').first.locator('.gg-rank-name').inner_text() == 'Ana')
    check('your own row is marked', guest.locator('.gg-rank[data-me] .gg-rank-name').inner_text() == 'Budi (you)')
    check('each row says how it went and how quickly', re.match(r'4 of 4 in place, 3 of 3 right, \d+\.\d s', guest.locator('.gg-rank').first.locator('.gg-rank-how').inner_text()) is not None)
    check('quick right answers score 3 each', eventually(guest, lambda: seat(guest, 'Ana') == 21) and '4 of 4 in place, 4 numbers, 3 of 3 answers, +21' in host.locator('.ice-result').inner_text())
    check('wrong answers score nothing', eventually(guest, lambda: seat(guest, 'Budi') == 12) and '0 of 3 answers, +12' in guest.locator('.ice-result').inner_text())
    check('each phone lists its own answers', guest.locator('.gg-answer:not([data-right])').count() == 3 and host.locator('.gg-answer[data-right]').count() == 3)
    check('each phone marks its own gems', guest.locator('.gg-grid .gg-cell[data-mark=right]').count() == 4)
    check('Pip names whoever got everything', eventually(guest, lambda: 'Ana got every gem and every answer.' in pip(guest)))
    host.click('button:has-text("Next round now")')
    check('next round starts on every phone', eventually(guest, lambda: guest.locator('.gg-rank').count() == 0 and '2 of 3' in guest.locator('.match-head').inner_text()))

    # Round 2: the guest places two and presses Done, the host never does; then a question nobody on the host answers
    gems = look(guest)
    host.wait_for_selector('.gg-board[data-phase=place]', timeout=5000)
    names = list(gems)
    for name in names[:2]:
        place(guest, name, *gems[name])
    done(guest)
    check('the placing clock sends what the host has down', eventually(guest, lambda: phase(guest) == 'ask', 48000))
    answer(guest, gems, True, kinds)
    check('a question waits for its clock when someone has not answered', guest.locator('.gg-ask-n').inner_text() == 'Question 1 of 3')
    check('the clock closes it and the next comes up', eventually(guest, lambda: 'Question 2 of 3' in guest.locator('.gg-ask-n').inner_text(), 19000))
    answer(guest, gems, True, kinds)
    answer(host, gems, False, kinds)
    eventually(guest, lambda: 'Question 3 of 3' in guest.locator('.gg-ask-n').inner_text(), 3000)
    answer(guest, gems, False, kinds)
    answer(host, gems, False, kinds)
    check('round 2 is revealed', eventually(guest, lambda: guest.locator('.gg-rank').count() == 2))
    check('two gems and two quick answers score 12', '2 of 4 in place, 2 numbers, 2 of 3 answers, +12' in guest.locator('.ice-result').inner_text() and eventually(guest, lambda: seat(guest, 'Budi') == 24))
    check('nothing down and nothing right scores nothing', '0 of 4 in place, 0 numbers, 0 of 3 answers, +0' in host.locator('.ice-result').inner_text())
    check('the guest ranks first', guest.locator('.gg-rank').first.locator('.gg-rank-name').inner_text() == 'Budi (you)')
    check('Pip names the top score', eventually(guest, lambda: 'Budi scored the most, +12.' in pip(guest)))
    host.click('button:has-text("End game")')
    check('ending the game shows results everywhere', eventually(guest, lambda: guest.locator('[data-room-phase="results"]').count() == 1))
    check('the right player wins', 'Budi' in guest.locator('#results-title').inner_text())
    host.close()
    guest.close()

    # ---------- A phone ----------
    mp = open_page(b.new_context(viewport={'width': 390, 'height': 844}, locale='en-US', is_mobile=True, has_touch=True))
    mp.context.add_init_script(INIT)
    mp.goto(base + '/play/glint-grid?depth=deep&questions=5')
    mp.click('button:has-text("Start")')
    mp.wait_for_selector('.gg-board[data-phase=look]')
    eventually(mp, lambda: mp.locator('.gg-grid .gg-gem').count() == 7, 3000)
    check('deep shows 7 gems on a 7 by 7 grid', mp.locator('.gg-grid .gg-cell').count() == 49 and mp.locator('.gg-grid .gg-gem').count() == 7)
    check('the grid fits the phone', mp.evaluate("document.querySelector('.gg-frame').getBoundingClientRect().right <= innerWidth"))
    mp.wait_for_selector('.gg-board[data-phase=place]', timeout=20000)
    cell = mp.locator('button.gg-cell').first.bounding_box()
    check(f'squares are big enough to tap ({cell["width"]:.0f} px)', cell['width'] >= 36)
    check('no sideways scroll', mp.evaluate('document.documentElement.scrollWidth <= innerWidth'))
    mp.screenshot(path=sys.argv[2] if len(sys.argv) > 2 else 'glint-phone.png')

    b.close()

print()
print('console errors:', errors or 'none')
fails = [r for r in results if r.startswith('FAIL')]
print(f'{len(results) - len(fails)}/{len(results)} passed')
sys.exit(1 if fails or errors else 0)
