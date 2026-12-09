"""Cipher Sums, played for real: solo, one shared device, and a room of two phones.

The test reads each sum off the board's label, cracks it with a small solver of its
own, and types the digits in like a player would.

    npm run build && npx vite preview --port 4179
    python tests/e2e/flows_cipher_sums.py http://localhost:4179

The room part needs a build with Supabase keys (or VITE_ROOMS_LOCAL=1).
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['cipher-sums']));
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


def read_sum(pg):
    """The sum on the board, as (op, terms, result), from its label like 'Sum: AB + CD = EFG'"""
    label = pg.locator('.cip-sum').get_attribute('aria-label')
    left, result = label.removeprefix('Sum: ').split(' = ')
    op = 'sub' if ' − ' in left else 'add'
    return op, left.split(' − ' if op == 'sub' else ' + '), result


def letters_of(op, terms, result):
    return list(dict.fromkeys(''.join(terms) + result))


def known_letters(pg):
    """Every letter cracked so far, with its digit, from the list above the sum. Letters not in
    this sum still hold their digits, so the list is what a player has to go on, not the tiles"""
    if pg.locator('.cip-known').count() == 0:
        return {}
    pairs = pg.locator('.cip-known-pair').evaluate_all('els => els.map(e => [e.firstChild.textContent, e.querySelector("b").textContent])')
    return {letter: int(digit) for letter, digit in pairs}


def solve(op, terms, result, known):
    """Every way to put digits on the letters that makes the sum true, given the letters known"""
    addends, total = (terms, result) if op == 'add' else ([terms[1], result], terms[0])
    words = terms + [result]
    leading = {w[0] for w in words}
    letters = letters_of(op, terms, result)
    free = [l for l in letters if l not in known]
    found = []

    def value(w, key):
        return int(''.join(str(key[c]) for c in w))

    def go(i, key, used):
        if len(found) > 1:
            return
        if i == len(free):
            if sum(value(w, key) for w in addends) == value(total, key):
                found.append(dict(key))
            return
        for d in range(10):
            if d in used or (d == 0 and free[i] in leading):
                continue
            key[free[i]] = d
            go(i + 1, key, used | {d})
            del key[free[i]]

    go(0, dict(known), set(known.values()))
    return found


def crack(pg):
    """Solves the sum on the board and types its open letters in, in reading order. Returns the key used"""
    op, terms, result = read_sum(pg)
    known = known_letters(pg)
    ways = solve(op, terms, result, known)
    assert len(ways) == 1, f'{ways} for {terms} {result}'
    key = ways[0]
    for letter in letters_of(op, terms, result):
        if letter not in known:
            pg.keyboard.press(str(key[letter]))
    return key, (op, terms, result), known


def score(pg, who=None):
    chip = pg.locator('.score-chip', has_text=who) if who else pg.locator('.score-chip').first
    return int(chip.locator('.score-value').inner_text())


def pip(pg):
    return pg.locator('.ice-host .speech-line, .room-pip .speech-line').first.text_content() or ''


def seat(pg, who):
    return int(pg.locator('.room-scores .seat', has_text=who).locator('.seat-score').inner_text().split()[0])


def step(pg):
    return pg.locator('.cip-step').inner_text()


def wrong_fill(pg):
    """Types a full guess that is wrong: the right digits for every open letter but two swapped"""
    op, terms, result = read_sum(pg)
    known = known_letters(pg)
    key = solve(op, terms, result, known)[0]
    open_letters = [l for l in letters_of(op, terms, result) if l not in known]
    digits = [key[l] for l in open_letters]
    digits[0], digits[1] = digits[1], digits[0]
    for d in digits:
        pg.keyboard.press(str(d))
    return open_letters


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US')
    ctx.add_init_script(INIT)
    ctx.set_default_timeout(8000)

    # ---------- Setup ----------
    pg = open_page(ctx)
    pg.goto(base + '/play/cipher-sums?mode=solo&depth=shallow')
    terms_group = pg.get_by_role('group', name='Numbers in an addition', exact=True)
    check('setup offers 2 or 3 numbers per addition, 2 by default', eventually(pg, lambda: terms_group.locator('input[type=radio]').count() == 2 and terms_group.locator('input[value="2"]').is_checked()))
    sub = pg.get_by_role('switch', name='Subtraction too')
    check('subtraction is off by default', not sub.is_checked())
    check('3 rounds and 120 seconds by default', pg.get_by_role('group', name='Rounds', exact=True).locator('input[value="3"]').is_checked() and pg.get_by_role('group', name='Seconds per round', exact=True).locator('input[value="120"]').is_checked())
    sub.click()
    check('subtraction goes in the link', eventually(pg, lambda: 'sub=1' in pg.url))
    sub.click()
    pg.get_by_role('group', name='Seconds per round', exact=True).locator('label', has_text='60').click()
    check('the clock goes in the link', eventually(pg, lambda: 'time=60' in pg.url))
    pg.click('button:has-text("Start")')

    # ---------- Solo round 1: a wrong check, then the whole chain ----------
    pg.wait_for_selector('.cip-tile')
    op, terms, result = read_sum(pg)
    check('sum 1 of 3, an addition of two 2-digit numbers', step(pg) == 'Sum 1 of 3' and op == 'add' and len(terms) == 2 and all(len(w) == 2 for w in terms))
    check('Check waits for every letter', pg.locator('.cip-check').is_disabled())
    check('the first letter is picked to start', pg.locator('.cip-tile[data-picked]').count() >= 1)
    wrong_fill(pg)
    check('a full guess can be checked', pg.locator('.cip-check').is_enabled())
    pg.keyboard.press('Enter')
    check('a wrong check marks the columns that fail', eventually(pg, lambda: pg.locator('.cip-mark[data-state=off]').count() >= 1))
    check('and says so', 'don’t add up' in pg.locator('.cip-status').inner_text())
    check('Pip points at them', 'add up' in pip(pg))
    check('a wrong check costs nothing solo', score(pg) == 0)
    pg.locator('.cip-tile').first.click()
    pg.keyboard.press('Backspace')
    check('a change clears the marks', pg.locator('.cip-mark').count() == 0)
    pg.click('button:has-text("Start over")')
    check('start over clears every guess', pg.locator('.cip-tile[data-filled]').count() == 0 and pg.locator('.cip-check').is_disabled())

    key, first, _ = crack(pg)
    pg.click('.cip-check')
    check('a right check scores 10', eventually(pg, lambda: score(pg) == 10))
    check('and brings sum 2', eventually(pg, lambda: step(pg) == 'Sum 2 of 3'))
    carried = [l for l in letters_of(*read_sum(pg)) if l in letters_of(*first)]
    check('letters cracked carry over, locked', len(carried) >= 1 and all(pg.locator(f'.cip-tile[data-locked][aria-label^="{l},"]').count() >= 1 for l in carried))
    check('the cracked letters are listed', all(f'{l}{key[l]}' in pg.locator('.cip-known').inner_text().replace('\n', '') for l in letters_of(*first)))
    check('Pip says they carry over', 'carry over. On to sum 2.' in pip(pg))
    check('a cracked letter keeps its digit', pg.evaluate("""() => {
        const t = document.querySelector('.cip-tile[data-locked]'); t.click(); return true }""") and pg.locator('.cip-tile[data-locked][data-picked]').count() == 0)
    crack(pg)
    pg.keyboard.press('Enter')
    check('sum 3 comes up', eventually(pg, lambda: step(pg) == 'Sum 3 of 3' and score(pg) == 20))
    crack(pg)
    pg.keyboard.press('Enter')
    check('the whole chain is cracked', eventually(pg, lambda: 'All three cracked, +30' in pg.locator('.ice-result').inner_text()))
    check('and scores 30', score(pg) == 30)
    chain = pg.locator('.cip-chain li')
    check('the key lists all three sums', chain.count() == 3 and all('Cracked by You' in chain.nth(i).inner_text() for i in range(3)))
    check('each in letters and in digits', all(re.search(r'\d+ [+−] \d+', chain.nth(i).locator('.cip-chain-digits').inner_text()) for i in range(3)))
    check('Pip cheers', 'All three cracked.' in pip(pg))
    pg.wait_for_timeout(300)
    pg.keyboard.press('Enter')

    # ---------- Solo round 2: keys, pause, then the clock runs out part way ----------
    pg.wait_for_selector('.cip-tile')
    open_letters = [l for l in letters_of(*read_sum(pg))]
    picked = lambda: pg.locator('.cip-tile[data-picked]').first.get_attribute('aria-label').split(',')[0]
    pg.keyboard.press('ArrowRight')
    check('the arrows move between letters', picked() == open_letters[1])
    pg.keyboard.press('ArrowLeft')
    pg.keyboard.press('ArrowLeft')
    check('and come round at the ends', picked() == open_letters[-1])
    pg.keyboard.press('p')
    check('pausing hides the sum', eventually(pg, lambda: pg.locator('.cip-tile').count() == 0 and pg.locator('.cip-hidden').count() == 1))
    pg.click('button:has-text("Resume")')
    check('resuming shows it again', eventually(pg, lambda: pg.locator('.cip-tile').count() > 0))
    pg.locator('.cip-tile').first.click()
    crack(pg)
    pg.keyboard.press('Enter')
    eventually(pg, lambda: step(pg) == 'Sum 2 of 3')
    check('time part way counts the sums cracked', eventually(pg, lambda: 'You cracked 1 of 3, +10' in pg.locator('.ice-result').inner_text(), 64000))
    check('and shows the key, the rest not cracked', pg.locator('.cip-chain li', has_text='Not cracked').count() == 2)
    check('the score holds the sum cracked', score(pg) == 40)
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')

    # Round 3: straight through, to reach the results
    for _ in range(3):
        pg.wait_for_selector('.cip-tile')
        eventually(pg, lambda: pg.locator('.cip-check').count() == 1)
        crack(pg)
        pg.keyboard.press('Enter')
        pg.wait_for_timeout(300)
    eventually(pg, lambda: pg.locator('.ice-reveal').count() == 1)
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')
    check('results show', eventually(pg, lambda: pg.locator('#results-title').is_visible()))
    check('results name the setup', '2 numbers per addition, 60 s' in pg.locator('.results-kicker').inner_text())
    best = pg.evaluate("JSON.parse(localStorage.getItem('xentinel-scores')).state.best")
    check('best is kept per setup', 'cipher-sums/3/2-60' in best)

    # ---------- Subtraction and three numbers ----------
    pg.goto(base + '/play/cipher-sums?mode=solo&depth=mid&terms=3&sub=1&rounds=3')
    pg.click('button:has-text("Start")')
    pg.wait_for_selector('.cip-tile')
    ops = []
    for k in range(3):
        op, terms, result = read_sum(pg)
        ops.append(op)
        if op == 'add':
            check(f'sum {k + 1}: three 3-digit numbers added', len(terms) == 3 and all(len(w) == 3 for w in terms))
        else:
            check(f'sum {k + 1}: one 3-digit number from another', len(terms) == 2 and all(len(w) == 3 for w in terms) and pg.locator('.cip-op').inner_text() == '−')
        crack(pg)
        pg.keyboard.press('Enter')
        if k < 2:
            eventually(pg, lambda: step(pg) == f'Sum {k + 2} of 3')
    check('the first sum adds, and at least one after it takes away', ops[0] == 'add' and 'sub' in ops[1:])
    check('a chain with subtraction cracks all the same', eventually(pg, lambda: 'All three cracked' in pg.locator('.ice-result').inner_text()))

    # ---------- One device, two players ----------
    pg.goto(base + '/play/cipher-sums?mode=device&depth=shallow&rounds=3')
    pg.click('button:has-text("Start")')
    pg.wait_for_selector('.cip-tile')
    check('nobody can fill letters in before buzzing', pg.locator('.cip-tile[tabindex="0"]').count() == 0 and pg.locator('.cip-check').count() == 0)
    check('buzzers are open', eventually(pg, lambda: pg.get_by_role('button', name='Buzz for Player 2').count() == 1))
    pg.keyboard.press('l')
    check('a key buzzes', eventually(pg, lambda: pg.locator('.cip-for').inner_text() == 'Player 2, crack it'))
    tried = wrong_fill(pg)
    pg.keyboard.press('Enter')
    check('a wrong check is a miss', eventually(pg, lambda: pg.locator('.score-chip[data-locked]', has_text='Player 2').count() == 1))
    check('the marked try stays up for the others', pg.locator('.cip-mark[data-state=off]').count() >= 1 and pg.locator('.cip-tile[data-filled]').count() >= len(tried))
    check('Pip points at the columns', 'add up' in pip(pg))
    eventually(pg, lambda: pg.get_by_role('button', name='Buzz for Player 1').count() == 1)
    pg.keyboard.press('a')
    # The board resets in the commit after the buzz lands, so wait for all of it together
    check('a new buzz starts from the letters known', eventually(pg, lambda: pg.locator('.cip-for').inner_text() == 'Player 1, crack it' and pg.locator('.cip-tile[data-filled]').count() == 0 and pg.locator('.cip-mark').count() == 0))
    crack(pg)
    pg.keyboard.press('Enter')
    check('a right check scores that player 10', eventually(pg, lambda: score(pg, 'Player 1') == 10) and score(pg, 'Player 2') == 0)
    check('the chain moves on', eventually(pg, lambda: step(pg) == 'Sum 2 of 3'))
    check('everyone can buzz again for the next sum', eventually(pg, lambda: pg.get_by_role('button', name='Buzz for Player 2').count() == 1))
    pg.keyboard.press('l')
    eventually(pg, lambda: pg.locator('.cip-for').count() == 1)
    pg.click('button:has-text("Pass")')
    check('passing is a miss', eventually(pg, lambda: pg.locator('.score-chip[data-locked]', has_text='Player 2').count() == 1))
    eventually(pg, lambda: pg.get_by_role('button', name='Buzz for Player 1').count() == 1)
    pg.keyboard.press('a')
    eventually(pg, lambda: pg.locator('.cip-for').count() == 1)
    pg.click('button:has-text("Pass")')
    check('with everyone out, the round ends', eventually(pg, lambda: 'Nobody cracked sum 2' in pg.locator('.ice-result').inner_text()))
    check('the key says who cracked what', 'Cracked by Player 1' in pg.locator('.cip-chain li').first.inner_text() and pg.locator('.cip-chain li', has_text='Not cracked').count() == 2)
    pg.wait_for_timeout(300)
    eventually(pg, lambda: pg.evaluate("document.activeElement?.closest('.ice-reveal') != null"))
    pg.keyboard.press('Enter')
    check('Enter moves to the next round', eventually(pg, lambda: pg.locator('.ice-reveal').count() == 0 and step(pg) == 'Sum 1 of 3'))

    # ---------- Room: two phones ----------
    host = open_page(ctx)
    host.goto(base + '/rooms?game=cipher-sums')
    host.fill('#create-name', 'Ana')
    host.click('button:has-text("Open room")')
    host.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    code = re.search(r'room=([A-Z0-9]{6})', host.url).group(1)
    check('lobby offers 3 rounds by default', host.get_by_role('group', name='Rounds', exact=True).locator('input[value="3"]').is_checked())
    host.get_by_role('group', name='Seconds per round', exact=True).locator('label', has_text='60').click()
    check('lobby shows the setup', eventually(host, lambda: '2 numbers per addition, 60 s' in host.locator('.lobby-game').inner_text()))

    guest = open_page(ctx)
    guest.goto(f'{base}/rooms?join={code}')
    guest.fill('#join-name', 'Budi')
    guest.click('button:has-text("Join room")')
    guest.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    check('guest sees the setup', eventually(guest, lambda: '2 numbers per addition, 60 s' in guest.locator('.lobby-game').inner_text()))
    check('guest cannot change it', guest.get_by_role('group', name='Seconds per round', exact=True).count() == 0)
    eventually(host, lambda: host.locator('button:has-text("Start game")').is_enabled())
    host.click('button:has-text("Start game")')

    host.wait_for_selector('.cip-tile', timeout=20000)
    guest.wait_for_selector('.cip-tile', timeout=20000)
    check('every phone gets the same sum', read_sum(host) == read_sum(guest))
    check('no buzzer in a room that cracks sums', host.locator('.buzzer').count() == 0)
    check('everyone can crack at once', host.locator('.cip-check').count() == 1 and guest.locator('.cip-check').count() == 1)

    wrong_fill(guest)
    guest.keyboard.press('Enter')
    check('a wrong check marks columns in a room too', eventually(guest, lambda: guest.locator('.cip-mark[data-state=off]').count() >= 1))
    check('and the guest can keep going', guest.locator('.cip-check').count() == 1)
    guest.click('button:has-text("Start over")')
    crack(guest)
    guest.keyboard.press('Enter')
    check('the guest moves on to sum 2 alone', eventually(guest, lambda: step(guest) == 'Sum 2 of 3') and step(host) == 'Sum 1 of 3')
    guest.click('button:has-text("Stop here")')
    check('stopping waits for the others', eventually(guest, lambda: 'You stopped at 1 of 3. Waiting for the others' in guest.locator('.ice-status').inner_text()))
    check('the room sees one finished', eventually(guest, lambda: '1 of 2 finished' in guest.locator('.ice-status').inner_text()))
    for k in range(3):
        crack(host)
        host.keyboard.press('Enter')
        if k < 2:
            eventually(host, lambda: step(host) == f'Sum {k + 2} of 3')
    check('everyone done, so the ranking is revealed', eventually(guest, lambda: guest.locator('.cip-rank').count() == 2))
    check('most cracked first', guest.locator('.cip-rank').first.locator('.cip-rank-name').inner_text() == 'Ana' and '3 of 3' in guest.locator('.cip-rank').first.inner_text())
    check('your own row is marked', guest.locator('.cip-rank[data-me] .cip-rank-name').inner_text() == 'Budi (you)' and '1 of 3' in guest.locator('.cip-rank[data-me]').inner_text())
    ana = seat(guest, 'Ana')
    check('a quick whole chain scores a little over 30', 31 <= ana <= 35)
    check('the host is told so', eventually(host, lambda: 'All three in' in host.locator('.ice-result').inner_text() and f'+{ana}' in host.locator('.ice-result').inner_text()))
    check('one sum cracked scores 10, no speed bonus', eventually(guest, lambda: seat(guest, 'Budi') == 10) and 'You cracked 1 of 3, +10' in guest.locator('.ice-result').inner_text())
    check('Pip names who was quickest', eventually(guest, lambda: '1 cracked all three. Ana was quickest.' in pip(guest)))
    keyrows = guest.locator('.cip-chain li')
    check('the key says how many cracked each sum', '2 cracked it' in keyrows.nth(0).inner_text() and '1 cracked it' in keyrows.nth(1).inner_text() and '1 cracked it' in keyrows.nth(2).inner_text())
    host.click('button:has-text("Next round now")')
    check('next round starts on every phone', eventually(guest, lambda: guest.locator('.cip-rank').count() == 0 and '2 of 3' in guest.locator('.match-head').inner_text()))

    # Round 2: the host cracks one sum, the guest does nothing; the clock reveals it anyway
    host.wait_for_selector('.cip-check', timeout=20000)
    crack(host)
    host.keyboard.press('Enter')
    eventually(host, lambda: step(host) == 'Sum 2 of 3')
    check('the clock reveals with what came in', eventually(guest, lambda: guest.locator('.cip-rank').count() == 2, 70000))
    check('the host keeps the sum cracked', 'You cracked 1 of 3, +10' in host.locator('.ice-result').inner_text())
    check('a silent player cracked none', 'No sums cracked' in guest.locator('.ice-result').inner_text() and 'None cracked' in guest.locator('.cip-rank[data-me]').inner_text())
    host.click('button:has-text("End game")')
    check('ending the game shows results everywhere', eventually(guest, lambda: guest.locator('[data-room-phase="results"]').count() == 1))
    check('the right player wins', 'Ana wins' in guest.locator('#results-title').inner_text())

    # ---------- Phone width ----------
    m = b.new_context(viewport={'width': 375, 'height': 740}, locale='en-US', is_mobile=True, has_touch=True)
    m.add_init_script(INIT)
    mp = open_page(m)
    mp.goto(base + '/play/cipher-sums?mode=solo&depth=deep&terms=3')
    mp.click('button:has-text("Start")')
    mp.wait_for_selector('.cip-tile')
    check('no horizontal overflow on a phone', mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    water = mp.locator('.cip-water').bounding_box()
    tiles = mp.locator('.cip-tile').evaluate_all('els => els.map(e => { const r = e.getBoundingClientRect(); return [r.x, r.width, r.height] })')
    check('the widest sum fits inside the water', all(water['x'] <= x and x + w <= water['x'] + water['width'] for x, w, _ in tiles))
    keys = mp.locator('.cip-digit').evaluate_all('els => els.map(e => { const r = e.getBoundingClientRect(); return [r.width, r.height] })')
    check('digit keys are big enough to tap', all(w >= 44 and h >= 44 for w, h in keys))
    mp.locator('.cip-tile').first.tap()
    mp.locator('.cip-digit').first.tap()
    check('tapping a digit puts it on the letter', mp.locator('.cip-tile[data-filled]').count() >= 1)
    if len(sys.argv) > 2:
        mp.screenshot(path=sys.argv[2] + '/cipher-phone.png', full_page=True)

    b.close()

print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
