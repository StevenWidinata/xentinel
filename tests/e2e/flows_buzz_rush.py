"""Buzz Rush, played for real on one shared device.

Questions are dealt at random, so the test answers the way a player would: it reads the
question and what is on the ice off the page, as a screen reader would, and works out
the answer itself for the sorts it knows (written sums, digits that flashed, days of the
week). Questions it cannot solve are skipped by both players answering wrong.

The room part needs a build with Supabase keys (or VITE_ROOMS_LOCAL=1).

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


def pip_room(pg):
    return pg.locator('.room-pip .speech-line').first.text_content() or ''


def sky(pg):
    return pg.locator('.fl-sky-text').inner_text().replace('\n', ' ')


def lines(pg):
    return pg.locator('.br-line').evaluate_all('els => els.map(e => e.getAttribute("aria-label") || "")')


def phase(pg):
    return pg.locator('.br-board').get_attribute('data-phase')


def asking(pg):
    pg.wait_for_selector('.br-board[data-phase=ask]', timeout=20000)
    # The buzzer keys count once the board opens them, which the tap targets on the score chips show
    pg.wait_for_selector('.score-press', timeout=5000)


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
        eventually(pg, lambda: pg.locator('.score-press').count() > 0 or pg.locator('.br-board[data-phase=reveal]').count() > 0, 3000)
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



def seat(pg, who):
    raw = pg.locator('.room-scores .seat', has_text=who).locator('.seat-score').inner_text().split()[0]
    return int(raw.replace('−', '-'))


def room_ask(*pages):
    for pg in pages:
        pg.wait_for_selector('.br-board[data-phase=ask]', timeout=20000)


def room_wrong(pg):
    """The phone holding the buzzer answers wrong (a picked choice may happen to be right)"""
    pg.wait_for_selector('.ice-answer-input, .br-choice:not([aria-disabled])', timeout=5000)
    wrong_answer(pg)


def room_skip(host, guest):
    """Both phones buzz in turn and answer wrong, then the host moves on"""
    for pg in (guest, host):
        if host.locator('.br-board[data-phase=reveal]').count():
            break
        pg.locator('.buzzer').click()
        room_wrong(pg)
        eventually(pg, lambda: pg.locator('.buzzer').count() == 0 and pg.locator('.ice-answer-input').count() == 0)
    host.wait_for_selector('.br-board[data-phase=reveal]', timeout=8000)
    host.click('button:has-text("Next round now")')
    eventually(guest, lambda: guest.locator('.br-board[data-phase=reveal]').count() == 0)


def room_solvable(host, guest, limit=30):
    for _ in range(limit):
        room_ask(host, guest)
        answer = solve(sky(guest), lines(guest), [])
        if answer is not None and guest.locator('.br-choice').count() == 0:
            return answer
        room_skip(host, guest)
    raise AssertionError('no solvable question came up in the room')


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
    eventually(pg, lambda: pg.locator('.score-press').count() == 1)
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
    eventually(pg, lambda: pg.locator('.score-press').count() == 1)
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
    pg.click('.lang-option[lang=en]')
    pg.wait_for_timeout(200)

    # ---------- Room: a buzzer race on two phones ----------
    host = open_page(ctx)
    host.goto(base + '/rooms?game=buzz-rush')
    host.get_by_role('group', name='Depth', exact=True).locator('label', has_text='Shallow').click()
    host.fill('#create-name', 'Ana')
    host.click('button:has-text("Open room")')
    host.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    code = re.search(r'room=([A-Z0-9]{6})', host.url).group(1)
    hk = host.get_by_role('group', name='Questions', exact=True)
    for name in ['Memory', 'Logic', 'Spatial']:
        hk.locator('label', has_text=name).click()
        host.wait_for_timeout(200)
    host.get_by_role('group', name='Seconds to buzz', exact=True).locator('label', has_text='10').click()
    check('the lobby shows the setup', eventually(host, lambda: 'maths, 10 s to buzz' in host.locator('.lobby-game').inner_text()))

    guest = open_page(ctx)
    guest.goto(f'{base}/rooms?join={code}')
    guest.fill('#join-name', 'Budi')
    guest.click('button:has-text("Join room")')
    guest.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    check('the guest sees the setup', eventually(guest, lambda: 'maths, 10 s to buzz' in guest.locator('.lobby-game').inner_text()))
    eventually(host, lambda: host.locator('button:has-text("Start game")').is_enabled())
    host.click('button:has-text("Start game")')

    room_ask(host, guest)
    check('every phone deals the same question', sky(host) == sky(guest) and lines(host) == lines(guest))
    check('every player gets a buzzer', host.locator('.buzzer:not([disabled])').count() == 1 and guest.locator('.buzzer:not([disabled])').count() == 1)
    answer = room_solvable(host, guest)
    guest.locator('.buzzer').click()
    check('the first buzz gets the answer field, on that phone only', eventually(guest, lambda: guest.locator('.ice-answer-input').count() == 1) and host.locator('.ice-answer-input').count() == 0)
    check('the other phone is told who is answering, its buzzer gone', eventually(host, lambda: 'Budi is answering' in host.locator('.br-panel .ice-status').inner_text()) and host.locator('.buzzer').count() == 0)
    budi = seat(host, 'Budi')
    guest.fill('.ice-answer-input', str(answer + 1))
    guest.keyboard.press('Enter')
    check('a wrong answer in a room costs 5 on every phone', eventually(host, lambda: seat(host, 'Budi') == budi - 5) and eventually(guest, lambda: seat(guest, 'Budi') == budi - 5))
    check('a score below zero shows a real minus sign', budi - 5 >= 0 or '−' in host.locator('.room-scores .seat', has_text='Budi').locator('.seat-score').inner_text())
    check('the wrong player is out of this question', eventually(guest, lambda: 'Locked out until the next question' in guest.locator('.br-panel .ice-status').inner_text()) and guest.locator('.buzzer').count() == 0)
    check('the race opens again for the others', eventually(host, lambda: host.locator('.buzzer:not([disabled])').count() == 1))
    check('Pip asks the others', eventually(host, lambda: 'Not Budi. Minus 5. Anyone else?' in pip_room(host)))
    ana = seat(host, 'Ana')
    host.locator('body').press('Space')
    check('Space buzzes', eventually(host, lambda: host.locator('.ice-answer-input').count() == 1))
    host.fill('.ice-answer-input', str(answer))
    host.keyboard.press('Enter')
    check(f'the answer the test worked out ({answer}) wins the question', eventually(guest, lambda: 'Ana: right, +10' in guest.locator('.ice-result').inner_text()) and seat(guest, 'Ana') == ana + 10)
    check('the host is told it was them', 'You: right, +10' in host.locator('.ice-result').inner_text())
    rows = guest.locator('.br-try').all_inner_texts()
    check('every phone lists who answered, in order', len(rows) == 2 and 'Budi (you)' in rows[0] and 'not right' in rows[0] and '−5' in rows[0] and 'Ana' in rows[1] and '+10' in rows[1])
    check('the answer lands on the ice everywhere', guest.locator('.br-filled').inner_text() == str(answer) and host.locator('.br-filled').inner_text() == str(answer))
    host.click('button:has-text("Next round now")')
    check('the next question starts on every phone, nobody out', eventually(guest, lambda: guest.locator('.buzzer:not([disabled])').count() == 1 and guest.locator('.br-board[data-phase=ask]').count() == 1))

    # Buzzing and saying nothing, then nobody buzzing
    room_ask(host, guest)
    budi = seat(host, 'Budi')
    guest.locator('.buzzer').click()
    check('a buzzer who never answers loses 5, marked late', eventually(host, lambda: seat(host, 'Budi') == budi - 5, 14000))
    check('time up with no one else buzzing gives the answer', eventually(guest, lambda: 'Time. It was' in guest.locator('.ice-result').inner_text(), 16000))
    check('the late buzz shows as such', 'no answer in time' in guest.locator('.br-try').first.inner_text())
    host.click('button:has-text("Next round now")')

    # Two buzzes at once: only one holds the buzzer
    room_ask(host, guest)
    guest.locator('.buzzer').click()
    host.locator('body').press('Space')
    host.wait_for_timeout(800)
    holders = host.locator('.ice-answer-input, .br-choice:not([aria-disabled])').count() + guest.locator('.ice-answer-input, .br-choice:not([aria-disabled])').count()
    check('two buzzes at once: exactly one phone answers', holders in (1, 4) and (host.locator('.br-panel .ice-status', has_text='is answering').count() + guest.locator('.br-panel .ice-status', has_text='is answering').count()) == 1)
    host.click('button:has-text("End game")')
    check('ending the game shows results everywhere', eventually(guest, lambda: guest.locator('[data-room-phase="results"]').count() == 1))
    check('Ana wins', 'Ana' in guest.locator('#results-title').inner_text())
    host.close()
    guest.close()

    b.close()

print()
print(f'{sum(r.startswith("PASS") for r in results)}/{len(results)} passed')
if errors:
    print('Console errors:', *errors, sep='\n  ')
sys.exit(0 if all(r.startswith('PASS') for r in results) and not errors else 1)
