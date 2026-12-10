"""Buzz Rush, played for real on one shared device.

Questions are dealt at random, so the test answers the way a player would: it reads the
question and what is on the ice off the page, as a screen reader would, and works out
the answer itself for the sorts it knows (written sums, digits that flashed, days of the
week). Questions it cannot solve are skipped by both players answering wrong.

    npm run build && npx vite preview --port 4179
    python tests/e2e/flows_buzz_rush.py http://localhost:4179
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['buzz-rush']));
"""

ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh']
DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹'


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


# ---------- Reading the page ----------


def score(pg, who):
    raw = pg.locator('.score-chip', has_text=who).locator('.score-value').inner_text()
    return int(raw.replace('−', '-'))


def pip(pg):
    return pg.locator('.ice-host .speech-line').first.text_content() or ''


def sky(pg):
    return pg.locator('.fl-sky-text').inner_text().replace('\n', ' ')


def lines(pg):
    return pg.locator('.br-line').evaluate_all('els => els.map(e => e.getAttribute("aria-label") || "")')


def phase(pg):
    return pg.locator('.br-board').get_attribute('data-phase')


def asking(pg):
    pg.wait_for_selector('.br-board[data-phase=ask]', timeout=20000)


# ---------- Solving ----------


def evaluate(expr):
    js = expr.replace('×', '*').replace('÷', '/').replace('−', '-')
    js = re.sub(r'√(\d+)', lambda m: f'({m.group(1)}**0.5)', js)
    js = re.sub(r'(\d+)([' + SUP + ']+)', lambda m: f"({m.group(1)}**{''.join(str(SUP.index(c)) for c in m.group(2))})", js)
    js = js.replace('²', '**2').replace('³', '**3')
    m = re.fullmatch(r'(\d+)/(\d+) of (\d+)', js)
    if m:
        return int(m.group(1)) * int(m.group(3)) // int(m.group(2))
    m = re.fullmatch(r'(\d+)% of (\d+)', js)
    if m:
        return int(m.group(1)) * int(m.group(2)) // 100
    m = re.fullmatch(r'[Hh]alf of (\d+)', js)
    if m:
        return int(m.group(1)) // 2
    m = re.fullmatch(r'[Dd]ouble (\d+)', js)
    if m:
        return int(m.group(1)) * 2
    if not re.fullmatch(r'[\d+\-*/(). ]+', js):
        return None
    v = eval(js)
    return int(round(v))


def solve(question, shown, flashed):
    """The answer to a question the test knows how to work out, or None"""
    if question == 'Work it out' and len(shown) == 1:
        return evaluate(shown[0])
    digits = flashed[0].split() if flashed else []
    m = re.fullmatch(r'What was the (\w+) digit\?', question)
    if m:
        return int(digits[ORD.index(m.group(1))])
    if question == 'What did those numbers add up to?':
        return sum(map(int, digits))
    if question == 'What was the largest number?':
        return max(map(int, digits))
    if question == 'What was the smallest number?':
        return min(map(int, digits))
    if question.startswith('Type the digits backwards'):
        return int(''.join(reversed(digits)))
    if question == 'How many of the numbers were even?':
        return sum(int(d) % 2 == 0 for d in digits)
    m = re.fullmatch(r'Today is (\w+)\. What day (will it be in|was it) (\d+) days( ago)?\?', question)
    if m:
        n = int(m.group(3)) * (-1 if m.group(4) else 1)
        return DAYS[(DAYS.index(m.group(1)) + n) % 7]
    return None


def read_question(pg):
    """Waits for the question, noting what flashed first if it is a memory question"""
    pg.wait_for_selector('.br-board[data-phase=flash], .br-board[data-phase=ask]', timeout=20000)
    flashed = []
    if phase(pg) == 'flash':
        flashed = lines(pg)
    asking(pg)
    return sky(pg), lines(pg), flashed


# ---------- Playing ----------


def answer_as(pg, value):
    """Answers for whoever holds the buzzer: types a number, or picks the choice of that name"""
    if pg.locator('.ice-answer-input').count():
        pg.fill('.ice-answer-input', str(value))
        pg.keyboard.press('Enter')
    else:
        pg.locator('.br-choice', has=pg.locator('.visually-hidden', has_text=re.compile(f'^{re.escape(str(value))}$'))).click()


def wrong_answer(pg):
    if pg.locator('.ice-answer-input').count():
        pg.fill('.ice-answer-input', '99999')
        pg.keyboard.press('Enter')
    else:
        pg.keyboard.press('1')


def skip(pg):
    """Both players buzz and answer wrong (or the first pick is right), so the reveal comes quickly"""
    for key in ['a', 'l']:
        pg.keyboard.press(key)
        pg.wait_for_timeout(150)
        if pg.locator('.br-board[data-phase=reveal]').count():
            break
        wrong_answer(pg)
        pg.wait_for_timeout(200)
        if pg.locator('.br-board[data-phase=reveal]').count():
            break
    pg.wait_for_selector('.ice-reveal', timeout=15000)
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')


def until_solvable(pg, limit=40, typed=None):
    """Skips questions until one the test can answer comes up"""
    for _ in range(limit):
        question, shown, flashed = read_question(pg)
        answer = solve(question, shown, flashed)
        if answer is not None and (typed is None or (pg.locator('.br-choice').count() == 0) == typed):
            return question, shown, flashed, answer
        skip(pg)
    raise AssertionError('no solvable question came up')


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US')
    ctx.add_init_script(INIT)
    ctx.set_default_timeout(8000)

    # ---------- Setup ----------
    pg = open_page(ctx)
    pg.goto(base + '/play/buzz-rush')
    kinds = pg.get_by_role('group', name='Questions', exact=True)
    kinds.wait_for()
    way = pg.get_by_role('group', name='Way to play', exact=True)
    check('solo is not offered, one device is', way.locator('input[value="solo"]').is_disabled() and way.locator('input[value="device"]').is_checked())
    check('all four kinds of question, all on', kinds.locator('input[type=checkbox]').count() == 4 and kinds.locator('input:checked').count() == 4)
    clock = pg.get_by_role('group', name='Seconds to buzz', exact=True)
    check('10, 15 or 20 seconds to buzz, 15 by default', clock.locator('input[type=radio]').count() == 3 and clock.locator('input[value="15"]').is_checked())
    rounds = pg.get_by_role('group', name='Rounds', exact=True)
    check('10, 15 or 20 questions, 10 by default', rounds.locator('input[type=radio]').count() == 3 and rounds.locator('input[value="10"]').is_checked())
    for name in ['Memory', 'Logic', 'Spatial']:
        kinds.locator('label', has_text=name).click()
    check('the kinds go in the link', eventually(pg, lambda: 'kinds=m' in pg.url and 'kinds=mf' not in pg.url))
    check('the last kind cannot be switched off', eventually(pg, lambda: kinds.locator('label', has_text='Maths').locator('input').is_disabled()))
    clock.locator('label', has_text='10').click()
    rounds.locator('label', has_text='20').click()
    check('the clock and length go in the link', eventually(pg, lambda: 'time=10' in pg.url and 'rounds=20' in pg.url))
    pg.get_by_role('group', name='Depth', exact=True).locator('label', has_text='Shallow').click()
    pg.click('button:has-text("Start")')

    # ---------- Maths: a wrong answer costs 5, a right one scores 10 ----------
    question, shown, _, answer = until_solvable(pg)
    check('only maths when that is the one kind on', pg.locator('.fl-sky-label').inner_text() == 'Maths')
    check('the answers stay shut until someone buzzes', pg.locator('.ice-answer-input').count() == 0)
    p1, p2 = score(pg, 'Player 1'), score(pg, 'Player 2')
    pg.keyboard.press('l')
    check('a key buzzes and opens the answer field for that player', eventually(pg, lambda: pg.locator('.ice-answer label').inner_text() == 'Player 2, type the answer'))
    check('the field has the focus and the buzz key did not land in it', eventually(pg, lambda: pg.evaluate("document.activeElement?.classList.contains('ice-answer-input')")) and pg.input_value('.ice-answer-input') == '')
    pg.fill('.ice-answer-input', str(answer + 1))
    pg.keyboard.press('Enter')
    check('a wrong answer takes 5 points away', eventually(pg, lambda: score(pg, 'Player 2') == p2 - 5))
    check('and locks that player out', pg.locator('.score-chip[data-locked]', has_text='Player 2').count() == 1)
    check('without saying what the answer was', pg.locator('.ice-result').count() == 0)
    check('Pip asks the others', eventually(pg, lambda: 'Not Player 2. Minus 5. Anyone else?' in pip(pg)))
    pg.keyboard.press('l')
    check('a locked-out player cannot buzz again', pg.locator('.ice-answer-input').count() == 0)
    pg.get_by_role('button', name='Buzz for Player 1').click()
    check('tapping a name buzzes too', eventually(pg, lambda: pg.locator('.ice-answer label').inner_text() == 'Player 1, type the answer'))
    pg.fill('.ice-answer-input', str(answer))
    pg.keyboard.press('Enter')
    check(f'the answer the test worked out ({shown[0]} = {answer}) is the one the game takes', eventually(pg, lambda: 'Player 1: right, +10' in pg.locator('.ice-result').inner_text()))
    check('only that player scores', score(pg, 'Player 1') == p1 + 10 and score(pg, 'Player 2') == p2 - 5)
    check('the answer goes in its place on the ice', pg.locator('.br-filled').count() == 1 and pg.locator('.br-filled').inner_text() == str(answer))
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')

    # ---------- Buzzing and not answering ----------
    until_solvable(pg)
    p1 = score(pg, 'Player 1')
    pg.keyboard.press('a')
    check('whoever buzzes and does not answer in time loses 5 and is locked out', eventually(pg, lambda: pg.locator('.score-chip[data-locked]', has_text='Player 1').count() == 1, 12000) and score(pg, 'Player 1') == p1 - 5)
    pg.keyboard.press('l')
    eventually(pg, lambda: pg.locator('.ice-answer-input').count() == 1)
    wrong_answer(pg)
    check('when everyone misses, nobody had it and the answer is given', eventually(pg, lambda: 'Nobody had it. It was' in pg.locator('.ice-result').inner_text()))
    check('negative scores show a real minus sign', '−' in pg.locator('.score-chip', has_text='Player 1').locator('.score-value').inner_text() or score(pg, 'Player 1') >= 0)
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')

    # ---------- Nobody buzzes ----------
    question, _, _, answer = until_solvable(pg)
    before = score(pg, 'Player 1'), score(pg, 'Player 2')
    check('time up with no buzz gives the answer', eventually(pg, lambda: f'Time. It was {answer}' in pg.locator('.ice-result').inner_text(), 13000))
    check('and costs no one anything', (score(pg, 'Player 1'), score(pg, 'Player 2')) == before)
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')
    check('the next question starts at the top of the page', pg.evaluate('window.scrollY') == 0)

    # ---------- Memory: items flash, hide, then the question ----------
    pg.goto(base + '/play/buzz-rush?mode=device&depth=mid&kinds=f&rounds=20')
    pg.click('button:has-text("Start")')
    pg.wait_for_selector('.br-sheet[data-flash]', timeout=10000)
    check('a memory question shows its items first, with a band running down', sky(pg) == 'Remember what you see' and pg.locator('.br-flash-bar').count() == 1)
    pg.keyboard.press('a')
    check('buzzers stay shut while the items are up', pg.locator('.score-chip[data-buzzed]').count() == 0)
    first = lines(pg)
    pg.keyboard.press('p')
    check('pausing hides the items', eventually(pg, lambda: pg.locator('.br-sheet[data-flash]').count() == 0))
    pg.click('button:has-text("Resume")')
    check('resuming brings a new question, its items up again', eventually(pg, lambda: pg.locator('.br-sheet[data-flash]').count() == 1))
    asking(pg)
    check('once the items go under, the question takes the sky', sky(pg) != 'Remember what you see' and pg.locator('.br-flash-bar').count() == 0)
    skip(pg)
    question, shown, flashed, answer = until_solvable(pg, typed=True)
    check('what flashed is gone while the question is asked', all(f not in lines(pg) for f in flashed))
    pg.keyboard.press('a')
    eventually(pg, lambda: pg.locator('.ice-answer-input').count() == 1)
    answer_as(pg, answer)
    check(f'"{question}" from {flashed[0]}: the test’s answer {answer} is right', eventually(pg, lambda: 'Player 1: right, +10' in pg.locator('.ice-result').inner_text()))
    check('the reveal brings the items back with the answer', flashed[0] in lines(pg) and pg.locator('.br-filled').count() == 1)
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')

    # ---------- Four choices, picked with keys ----------
    pg.goto(base + '/play/buzz-rush?mode=device&depth=deep&kinds=l&rounds=20')
    pg.click('button:has-text("Start")')
    question, _, _, answer = until_solvable(pg, limit=80, typed=False)
    choices = pg.locator('.br-choice')
    check('four choices, quiet and shut before a buzz', choices.count() == 4 and pg.locator('.br-choice[aria-disabled]').count() == 4)
    labels = pg.locator('.br-choice .visually-hidden').all_inner_texts()
    right = labels.index(answer)
    wrong = (right + 1) % 4
    pg.keyboard.press(str(right + 1))
    check('a number key before a buzz picks nothing', pg.locator('.ice-result').count() == 0)
    pg.keyboard.press('a')
    check('the buzzer gets the choices, focus on the first', eventually(pg, lambda: pg.locator('.br-choices').get_attribute('aria-label') == 'Player 1, pick one' and pg.evaluate("document.activeElement?.classList.contains('br-choice')")))
    p1 = score(pg, 'Player 1')
    pg.keyboard.press(str(wrong + 1))
    check('a wrong pick by key costs 5 and is not shown to the others', eventually(pg, lambda: score(pg, 'Player 1') == p1 - 5) and pg.locator('.br-choice[data-state]').count() == 0)
    pg.keyboard.press('l')
    eventually(pg, lambda: pg.locator('.br-choices').get_attribute('aria-label') == 'Player 2, pick one')
    pg.keyboard.press(str(right + 1))
    check(f'"{question}": the test’s answer, {answer}, picked by key, is right', eventually(pg, lambda: 'Player 2: right, +10' in pg.locator('.ice-result').inner_text()))
    check('the right choice is marked, and says so', pg.locator('.br-choice[data-state=right] .visually-hidden').inner_text() == f'{answer}, the right answer' and pg.get_by_role('button', name=f'{answer}, the right answer').count() == 1)
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')

    # ---------- Every kind, and the end of a match ----------
    pg.goto(base + '/play/buzz-rush?mode=device&depth=mid&rounds=10')
    pg.click('button:has-text("Start")')
    seen = set()
    for _ in range(10):
        read_question(pg)
        seen.add(pg.locator('.fl-sky-label').inner_text())
        skip(pg)
    check('a match of all kinds mixes them', len(seen) >= 3)
    check('the match ends after ten questions', eventually(pg, lambda: pg.locator('#results-title').is_visible()))
    check('results name the setup', 'every kind of question, 15 s to buzz' in pg.locator('.results-kicker').inner_text())
    check('results show scores below zero with a minus sign', all('-' not in s for s in pg.locator('.rank-score').all_inner_texts()))

    # ---------- Indonesian ----------
    pg.goto(base + '/play/buzz-rush?mode=device&depth=shallow&kinds=m&rounds=10')
    pg.click('.lang-option[lang=id]')
    pg.wait_for_timeout(200)
    pg.click('button:has-text("Mulai")')
    asking(pg)
    check('the questions speak Indonesian too', pg.locator('.fl-sky-label').inner_text() == 'Hitungan' and sky(pg) != '')

    b.close()

print()
print(f'{sum(r.startswith("PASS") for r in results)}/{len(results)} passed')
if errors:
    print('Console errors:', *errors, sep='\n  ')
sys.exit(0 if all(r.startswith('PASS') for r in results) and not errors else 1)
