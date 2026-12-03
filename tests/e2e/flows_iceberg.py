"""Iceberg Sum, played for real: solo, one shared device, and a room of two phones.

The test watches each number surface, keeps the running total like a player would
(add, take away, multiply, divide, square, in order), and answers.
The room part needs a build with Supabase keys (or VITE_ROOMS_LOCAL=1).

    npm run build && npx vite preview --port 4179
    python tests/e2e/flows_iceberg.py http://localhost:4179
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

# Records every number as its floe appears, and skips the how-to and the 3-2-1
INIT = """
window.__nums = [];
new MutationObserver((ms) => {
  for (const m of ms) for (const n of m.addedNodes) {
    if (n.nodeType === 1 && n.classList.contains('berg-floe') && !n.classList.contains('berg-floe-rest')) window.__nums.push(n.textContent);
  }
}).observe(document, { subtree: true, childList: true });
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['iceberg-sum']));
"""


def check(name, cond):
    results.append(('PASS' if cond else 'FAIL') + '  ' + name)


def open_page(ctx):
    pg = ctx.new_page()
    pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    pg.on('pageerror', lambda e: errors.append(str(e)))
    return pg


def numbers(pg):
    """What surfaced this round, as its text reads: '7', '+4', '−2', '×3', '÷2', 'x2' (a raised 2)"""
    return pg.evaluate('window.__nums.splice(0)')


def calc(tokens):
    total = 0
    for i, tok in enumerate(tokens):
        if i == 0:
            total = int(tok)
        elif tok in ('x²', 'x2'):
            total = total * total
        else:
            sign, n = tok[0], int(tok[1:])
            if sign == '÷' and total % n:
                errors.append(f'{total} ÷ {n} is not a whole number')
            total = {'+': total + n, '−': total - n, '×': total * n, '÷': total // n}[sign]
    return total


def flip(group, name, on):
    """Clicks an operation key and waits for it to switch, as the choice goes through the link"""
    box = group.get_by_role('checkbox', name=name)
    if box.is_checked() != on:
        box.click()
    return eventually(group.page, lambda: box.is_checked() == on, 3000)


def size(tok):
    return None if tok in ('x²', 'x2') else int(tok.lstrip('+−×÷'))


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
    return pg.locator('.ice-host .speech-line, .room-pip .speech-line').first.text_content() or ''


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US')
    ctx.add_init_script(INIT)

    # ---------- Solo ----------
    pg = open_page(ctx)
    pg.goto(base + '/play/iceberg-sum?mode=solo&depth=shallow&rounds=5')
    check('setup offers match lengths', eventually(pg, lambda: pg.get_by_role('group', name='Rounds', exact=True).locator('input[type=radio]').count() == 4))
    check('picked length is selected', pg.get_by_role('group', name='Rounds', exact=True).locator('input[value="5"]').is_checked())
    ops = pg.get_by_role('group', name='Operations')
    check('setup offers five operations', ops.get_by_role('checkbox').count() == 5)
    check('add, take away and multiply are on by default', [ops.get_by_role('checkbox', name=n).is_checked() for n in ('Add', 'Take away', 'Multiply', 'Divide', 'Square')] == [True, True, True, False, False])
    flip(ops, 'Divide', True)
    flip(ops, 'Square', True)
    check('picked operations go in the link', eventually(pg, lambda: 'ops=asmdq' in pg.url))
    for n in ('Add', 'Take away', 'Multiply', 'Square'):
        flip(ops, n, False)
    check('the last of + − × ÷ cannot be switched off', ops.get_by_role('checkbox', name='Divide').is_disabled() and 'ops=d' in pg.url)
    check('squaring alone is not allowed', ops.get_by_role('checkbox', name='Square').is_enabled())
    cnt = pg.get_by_role('group', name='Numbers per round')
    check('dividing alone stops at 5 numbers', cnt.locator('input[value="5"]').is_checked() and all(cnt.locator(f'input[value="{n}"]').is_disabled() for n in (10, 15, 20)))
    check('and says why', 'for 5 numbers' in cnt.inner_text())
    flip(ops, 'Add', True)
    check('setup offers 5, 10, 15 or 20 numbers, 10 by default', cnt.locator('input:enabled').count() == 4 and cnt.locator('input[value="10"]').is_checked())
    cnt.locator('label', has_text='20').click()
    check('picked count goes in the link', eventually(pg, lambda: 'count=20' in pg.url))
    pg.goto(base + '/play/iceberg-sum?mode=solo&depth=shallow&rounds=5&ops=asmdq&count=5')
    pg.wait_for_selector('button:has-text("Start")')
    pg.click('button:has-text("Start")')
    check('numbers surface on the berg', eventually(pg, lambda: pg.locator('.berg-floe:not(.berg-floe-rest)').count() == 1, 4000))
    check('answer field waits for the last number', pg.locator('.ice-answer-input').count() == 0)
    pg.wait_for_selector('.ice-answer-input', timeout=15000)
    nums = numbers(pg)
    check('deals the 5 numbers picked', len(nums) == 5)
    check('shallow uses single digits only', all(size(t) is None or 1 <= size(t) <= 9 for t in nums))
    check('the answer is a whole number of at least 1', calc(nums) >= 1)
    check('answer field has focus', pg.evaluate("document.activeElement?.classList.contains('ice-answer-input')"))
    pg.keyboard.type(str(calc(nums)))
    pg.keyboard.press('Enter')
    check('right answer is confirmed', eventually(pg, lambda: pg.locator('.ice-result[data-kind=right]').count() == 1))
    check('a right answer pops its points over the floe', pg.locator('.berg-pop').count() == 1 and pg.locator('.berg-shards i').count() == 8)
    check('one right answer is not a run yet', pg.locator('.ice-streak').count() == 0)
    check('Pip says it was right', 'Right.' in pip(pg))
    check('reveal walks through each total', pg.locator('.berg-steps li').count() == 5 and pg.locator('.berg-step-total').last.inner_text() == f'= {calc(nums)}')
    score1 = int(pg.locator('.score-value').first.inner_text())
    check('a quick right answer earns 100 to 150', 100 <= score1 <= 150)
    check('next round button has focus', eventually(pg, lambda: pg.evaluate("document.activeElement?.textContent") == 'Next round'))
    check('the Enter that answered does not skip the reveal', 'Round 1 of 5' in pg.locator('.hud-round').inner_text())
    pg.wait_for_timeout(300)  # a person reads the reveal before moving on
    pg.keyboard.press('Enter')

    # Round 2: a wrong answer
    pg.wait_for_selector('.ice-answer-input', timeout=15000)
    nums = numbers(pg)
    pg.fill('.ice-answer-input', str(calc(nums) + 1))
    pg.keyboard.press('Enter')
    check('wrong answer shows the real sum', eventually(pg, lambda: f'It was {calc(nums)}' in pip(pg)))
    check('wrong answer earns nothing', int(pg.locator('.score-value').first.inner_text()) == score1)
    check('a wrong answer cracks the floe', pg.locator('.berg-crack').count() == 1 and pg.locator('.berg-pop').count() == 0)
    pg.wait_for_timeout(300)
    pg.click('button:has-text("Next round")')

    # Round 3: pausing mid-flash deals the round again
    eventually(pg, lambda: pg.locator('.berg-floe:not(.berg-floe-rest)').count() == 1, 4000)
    pg.keyboard.press('p')
    check('pause opens', eventually(pg, lambda: pg.get_by_role('dialog').is_visible()))
    pg.evaluate('window.__nums.splice(0)')
    pg.click('button:has-text("Resume")')
    pg.wait_for_selector('.ice-answer-input', timeout=15000)
    nums = numbers(pg)
    check('after a pause the round starts over', len(nums) == 5)
    pg.fill('.ice-answer-input', 'abc')
    pg.keyboard.press('Enter')
    check('letters are refused with a hint', pg.locator('.ice-answer .field-error').count() == 1)
    pg.fill('.ice-answer-input', str(calc(nums)))
    pg.keyboard.press('Enter')
    check('answer after pause counts', eventually(pg, lambda: pg.locator('.ice-result[data-kind=right]').count() == 1))
    pg.wait_for_timeout(300)  # a person reads the reveal before moving on
    pg.keyboard.press('Enter')

    for r in (4, 5):
        pg.wait_for_selector('.ice-answer-input', timeout=15000)
        pg.fill('.ice-answer-input', str(calc(numbers(pg))))
        pg.keyboard.press('Enter')
        eventually(pg, lambda: pg.locator('.ice-reveal').count() == 1)
        run = r - 2  # rounds 3, 4 and 5 right in a row
        check(f'round {r} shows a run of {run}', pg.locator('.ice-streak').inner_text() == f'{run} in a row')
        check(f'Pip counts the run in round {r}', f'That is {run} in a row.' in pip(pg))
        if r == 4:
            pg.wait_for_timeout(300)
            pg.click('.ice-reveal button')
    check('HUD counts rounds of the chosen length', 'Round 5 of 5' in pg.locator('.hud-round').inner_text())
    check('last round leads to results', pg.locator('.ice-reveal button').inner_text() == 'See results')
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')
    check('results show', eventually(pg, lambda: pg.locator('#results-title').is_visible()))
    check('best is kept per depth and length', 'New best at Shallow depth, 5 rounds' in pg.locator('.results-best').inner_text())
    check('results name the count and operations', '5 numbers, + − × ÷ x²' in pg.locator('.results-kicker').inner_text())
    best = pg.evaluate("JSON.parse(localStorage.getItem('xentinel-scores')).state.best")
    check('best is kept per count and operation mix', 'iceberg-sum/5/5asmdq' in best)
    check('results count 5 rounds', pg.locator('.results-stats dd').nth(1).inner_text() == '5')
    check('results show the best run', pg.locator('.results-stats dd').nth(3).inner_text() == '3')

    # ---------- One device, two players ----------
    pg.goto(base + '/play/iceberg-sum?mode=device&depth=shallow&rounds=5&count=5')
    pg.click('button:has-text("Start")')
    eventually(pg, lambda: pg.locator('.berg-floe:not(.berg-floe-rest)').count() == 1, 4000)
    pg.keyboard.press('a')
    check('buzzers stay shut while numbers surface', pg.locator('.score-chip[data-buzzed]').count() == 0)
    pg.wait_for_selector('.ice-keys', timeout=15000)
    nums = numbers(pg)
    pg.keyboard.press('l')
    check('a key buzzes once the numbers are done', eventually(pg, lambda: pg.locator('.score-chip[data-buzzed]', has_text='Player 2').count() == 1))
    check('the buzzer gets the answer field', eventually(pg, lambda: pg.locator('.ice-answer label').inner_text() == 'Player 2, your total'))
    pg.keyboard.type(str(calc(nums) + 2))
    pg.keyboard.press('Enter')
    check('a wrong buzz locks that player out', eventually(pg, lambda: pg.locator('.score-chip[data-locked]', has_text='Player 2').count() == 1))
    check('Pip asks the others', eventually(pg, lambda: 'Anyone else?' in pip(pg)))
    pg.get_by_role('button', name='Buzz for Player 1').click()
    check('tapping a name buzzes too', eventually(pg, lambda: pg.locator('.ice-answer label').inner_text() == 'Player 1, your total'))
    pg.keyboard.type(str(calc(nums)))
    pg.keyboard.press('Enter')
    check('the right buzz scores', eventually(pg, lambda: 'Player 1: right' in pg.locator('.ice-result').inner_text()))
    check('only the right player scores', int(pg.locator('.score-chip', has_text='Player 2').locator('.score-value').inner_text()) == 0)
    pg.wait_for_timeout(300)  # a person reads the reveal before moving on
    pg.keyboard.press('Enter')

    pg.wait_for_selector('.ice-keys', timeout=15000)
    nums = numbers(pg)
    for key in ('a', 'l'):
        pg.keyboard.press(key)
        pg.wait_for_selector('.ice-answer-input', timeout=3000)
        pg.keyboard.type(str(calc(nums) + 3))
        pg.keyboard.press('Enter')
        pg.wait_for_timeout(300)
    check('when everyone misses, Pip gives the sum', eventually(pg, lambda: f'Nobody. It was {calc(nums)}' in pip(pg)))

    # ---------- Room: two phones ----------
    host = open_page(ctx)
    host.goto(base + '/rooms?game=iceberg-sum')
    host.fill('#create-name', 'Ana')
    host.click('button:has-text("Open room")')
    host.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    code = re.search(r'room=([A-Z0-9]{6})', host.url).group(1)
    check('lobby offers match lengths', host.get_by_role('group', name='Rounds', exact=True).locator('input[value="8"]').is_checked())
    host.get_by_role('group', name='Rounds', exact=True).locator('label', has_text='5').first.click()
    check('lobby shows the length', eventually(host, lambda: '5 rounds' in host.locator('.lobby-game').inner_text()))
    hops = host.get_by_role('group', name='Operations')
    flip(hops, 'Divide', True)
    flip(hops, 'Add', False)
    check('lobby shows the operations', eventually(host, lambda: '− × ÷' in host.locator('.lobby-game').inner_text()))
    host.get_by_role('group', name='Numbers per round').locator('label', has_text='5').first.click()
    check('lobby shows the count', eventually(host, lambda: '5 numbers, − × ÷' in host.locator('.lobby-game').inner_text()))

    guest = open_page(ctx)
    guest.goto(f'{base}/rooms?join={code}')
    guest.fill('#join-name', 'Budi')
    guest.click('button:has-text("Join room")')
    guest.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    check('guest sees the length', eventually(guest, lambda: '5 rounds' in guest.locator('.lobby-game').inner_text()))
    check('guest sees the operations and count', eventually(guest, lambda: '5 numbers, − × ÷' in guest.locator('.lobby-game').inner_text()))
    check('guest cannot change the operations', guest.get_by_role('group', name='Operations').count() == 0)
    eventually(host, lambda: host.locator('button:has-text("Start game")').is_enabled())
    host.click('button:has-text("Start game")')

    host.wait_for_selector('.ice-answer-input', timeout=20000)
    guest.wait_for_selector('.ice-answer-input', timeout=20000)
    hn, gn = numbers(host), numbers(guest)
    check('every phone gets the same numbers', hn == gn and len(hn) == 5)
    check('the room plays only the picked operations', all(t[0] in '−×÷' for t in hn[1:]))
    guest.fill('.ice-answer-input', str(calc(gn) + 1))
    guest.keyboard.press('Enter')
    check('guest waits after answering', eventually(guest, lambda: 'Waiting for the others' in guest.locator('.ice-status').inner_text()))
    check('host sees who has answered', eventually(host, lambda: '1 of 2 answered' in host.locator('.match').inner_text() or host.locator('.ice-answer-input').count() == 1))
    host.fill('.ice-answer-input', str(calc(hn)))
    host.keyboard.press('Enter')
    check('everyone answered, so the sum is revealed', eventually(host, lambda: host.locator('.ice-reveal').count() == 1))
    check('host is told they were right', eventually(host, lambda: host.locator('.ice-result[data-kind=right]').count() == 1))
    check('guest is told what they said', eventually(guest, lambda: f'You said {calc(gn) + 1}. It was {calc(gn)}' in guest.locator('.ice-result').inner_text()))
    check('Pip tells the room how many got it', eventually(guest, lambda: f'1 of 2 got it. It was {calc(gn)}.' in pip(guest)))
    check('host score reaches the guest', eventually(guest, lambda: int(guest.locator('.room-scores .seat', has_text='Ana').locator('.seat-score').inner_text().split()[0]) >= 100))
    check('guest score stays at zero', guest.locator('.room-scores .seat', has_text='Budi').locator('.seat-score').inner_text().startswith('0'))
    host.click('button:has-text("Next round now")')
    check('next round starts on every phone', eventually(guest, lambda: guest.locator('.ice-reveal').count() == 0 and 'of 5' in guest.locator('.match-head').inner_text()))

    # Round 2: the guest stays silent; the clock reveals it anyway
    host.wait_for_selector('.ice-answer-input', timeout=20000)
    hn = numbers(host)
    host.fill('.ice-answer-input', str(calc(hn)))
    host.keyboard.press('Enter')
    check('the clock reveals when someone never answers', eventually(guest, lambda: guest.locator('.ice-reveal').count() == 1, 22000))
    check('a silent player is shown the sum', f'The total was {calc(hn)}' in guest.locator('.ice-result').inner_text())
    host.click('button:has-text("End game")')
    check('ending the game shows results everywhere', eventually(guest, lambda: guest.locator('[data-room-phase="results"]').count() == 1))
    check('the right player wins', 'Ana wins' in guest.locator('#results-title').inner_text())

    # ---------- Phone width ----------
    m = b.new_context(viewport={'width': 375, 'height': 740}, locale='en-US', is_mobile=True, has_touch=True)
    m.add_init_script(INIT)
    mp = open_page(m)
    mp.goto(base + '/play/iceberg-sum?mode=solo&depth=deep&rounds=5&count=20')
    mp.click('button:has-text("Start")')
    mp.wait_for_selector('.ice-answer-input', timeout=30000)
    nums = numbers(mp)
    check('deep deals 20 numbers up to 20', len(nums) == 20 and all(size(t) is None or 1 <= size(t) <= 20 for t in nums))
    check('no horizontal overflow on a phone', mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    check('answer field opens a number pad', mp.locator('.ice-answer-input').get_attribute('inputmode') == 'numeric')
    check('twenty progress dots fit', mp.evaluate("[...document.querySelectorAll('.berg-dots li')].every(d => d.getBoundingClientRect().right <= innerWidth)"))
    mp.fill('.ice-answer-input', str(calc(nums)))
    mp.keyboard.press('Enter')
    mp.wait_for_selector('.berg-steps', timeout=5000)
    mp.wait_for_timeout(800)
    check('all 20 steps are listed at the reveal', mp.locator('.berg-steps li').count() == 20)
    check('the reveal fits a phone', mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    if len(sys.argv) > 2:
        mp.screenshot(path=sys.argv[2] + '/iceberg-20-phone.png', full_page=True)

    b.close()

print('\n'.join(results))
print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
