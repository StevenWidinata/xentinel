"""Buzz Rush, played for real in a room of two phones: it is a rooms-only game.

Questions are dealt at random, so the test answers the way a player would: it reads the
question and what is on the ice off the page, as a screen reader would, and works out
the answer itself for the sorts it knows (written sums, digits that flashed). Questions
it cannot solve are skipped by both phones answering wrong.

Needs a build with Supabase keys (or VITE_ROOMS_LOCAL=1).

    VITE_ROOMS_LOCAL=1 npm run build && npx vite preview --port 4179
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


def pip_room(pg):
    return pg.locator('.room-pip .speech-line').first.text_content() or ''


def sky(pg):
    return pg.locator('.fl-sky-text').inner_text().replace('\n', ' ')


def lines(pg):
    return pg.locator('.br-line').evaluate_all('els => els.map(e => e.getAttribute("aria-label") || "")')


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


# ---------- Playing ----------


def wrong_answer(pg):
    if pg.locator('.ice-answer-input').count():
        pg.fill('.ice-answer-input', '99999')
        pg.keyboard.press('Enter')
    else:
        pg.keyboard.press('1')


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

    # ---------- Setup: rooms only ----------
    pg = open_page(ctx)
    pg.goto(base + '/play/buzz-rush?mode=device')
    way = pg.get_by_role('group', name='Way to play', exact=True)
    way.wait_for()
    check('two ways to play, solo greyed out, the room picked', way.locator('input[type=radio]').count() == 2 and way.locator('input[value="solo"]').is_disabled() and way.locator('input[value="room"]').is_checked())
    check('the game’s own choices wait for the room lobby', pg.get_by_role('group', name='Questions', exact=True).count() == 0)
    pg.click('.setup-actions .btn-primary')
    check('Start opens a room for Buzz Rush', eventually(pg, lambda: '/rooms' in pg.url and 'game=buzz-rush' in pg.url))
    pg.close()

    # ---------- Room: a buzzer race on two phones ----------
    host = open_page(ctx)
    host.goto(base + '/rooms?game=buzz-rush')
    host.get_by_role('group', name='Depth', exact=True).locator('label', has_text='Shallow').click()
    host.fill('#create-name', 'Ana')
    host.click('button:has-text("Open room")')
    host.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    code = re.search(r'room=([A-Z0-9]{6})', host.url).group(1)
    hk = host.get_by_role('group', name='Questions', exact=True)
    check('the lobby offers all four kinds of question, all on', hk.locator('input[type=checkbox]').count() == 4 and hk.locator('input:checked').count() == 4)
    hclock = host.get_by_role('group', name='Seconds to buzz', exact=True)
    check('10, 15 or 20 seconds to buzz, 15 by default', hclock.locator('input[type=radio]').count() == 3 and hclock.locator('input[value="15"]').is_checked())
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

    # A memory match: nobody can buzz while the items are up
    host.click('button:has-text("Back to lobby")')
    host.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    hk = host.get_by_role('group', name='Questions', exact=True)
    hk.locator('label', has_text='Memory').click()
    host.wait_for_timeout(200)
    hk.locator('label', has_text='Maths').click()
    check('the lobby takes the new kinds', eventually(guest, lambda: 'memory, 10 s to buzz' in guest.locator('.lobby-game').inner_text()))
    eventually(host, lambda: host.locator('button:has-text("Start game")').is_enabled())
    host.click('button:has-text("Start game")')
    solved = None
    for _ in range(25):
        guest.wait_for_selector('.br-sheet[data-flash]', timeout=20000)
        flashed = lines(guest)
        if solved is None:
            check('the items flash on every phone with no buzzer', sky(guest) == 'Remember what you see' and guest.locator('.buzzer').count() == 0 and host.locator('.buzzer').count() == 0)
            solved = False
        room_ask(host, guest)
        answer = solve(sky(guest), lines(guest), flashed)
        if answer is not None and guest.locator('.br-choice').count() == 0:
            guest.locator('.buzzer').click()
            guest.wait_for_selector('.ice-answer-input')
            guest.fill('.ice-answer-input', str(answer))
            guest.keyboard.press('Enter')
            check(f'"{sky(guest)}" from {flashed[0]}: the test’s answer {answer} is right in a room', eventually(host, lambda: 'Budi: right, +10' in host.locator('.ice-result').inner_text()))
            check('the reveal brings the items back with the answer', eventually(guest, lambda: flashed[0] in lines(guest) and guest.locator('.br-filled').count() == 1))
            solved = True
            break
        room_skip(host, guest)
    check('a memory question the test could work out came up', solved is True)
    host.close()
    guest.close()

    b.close()

print()
print(f'{sum(r.startswith("PASS") for r in results)}/{len(results)} passed')
if errors:
    print('Console errors:', *errors, sep='\n  ')
sys.exit(0 if all(r.startswith('PASS') for r in results) and not errors else 1)
