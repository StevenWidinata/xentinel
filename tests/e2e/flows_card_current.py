"""Card Current, played for real: solo, and a room of two phones. There is no one-device mode.

The test reads the row while it lies face up, presses Start rebuilding, then rebuilds it from the tray.

The room part needs a build with Supabase keys (or VITE_ROOMS_LOCAL=1).

    npm run build && npx vite preview --port 4179
    python tests/e2e/flows_card_current.py http://localhost:4179
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['card-current']));
"""

SUITS = ['spades', 'hearts', 'diamonds', 'clubs']
RANKS = ['Ace', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Jack', 'Queen', 'King']


def sort_key(name):
    rank, suit = name.split(' of ')
    return SUITS.index(suit) * 13 + RANKS.index(rank)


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
    return int(pg.locator('.score-chip').first.locator('.score-value').inner_text())


def pip(pg):
    return pg.locator('.ice-host .speech-line, .room-pip .speech-line').first.text_content() or ''


def seat(pg, who):
    return int(pg.locator('.room-scores .seat', has_text=who).locator('.seat-score').inner_text().split()[0])


def sky(pg):
    return pg.locator('.cc-count').inner_text()


STUDY = '.cc-slots[data-mode="study"]'
START = 'button:has-text("Start rebuilding")'


def row_of(pg, timeout=20000):
    """Reads the row while it lies face up, left to right"""
    pg.wait_for_selector(STUDY, timeout=timeout)
    labels = pg.locator(STUDY + ' [role=img]').evaluate_all('els => els.map(e => e.getAttribute("aria-label"))')
    return [re.sub(r'^Slot \d+: ', '', l) for l in labels]


def run_of(pg, timeout=20000):
    """Reads the row, then sinks it with Start rebuilding"""
    order = row_of(pg, timeout)
    pg.click(START)
    pg.wait_for_selector('.cc-tray')
    return order


def tap(pg, name):
    pg.click(f'.cc-tray button[aria-label="{name}"], .cc-tray button[aria-label^="{name},"]')


done = '.cc-rebuild-end button'

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US')
    ctx.add_init_script(INIT)
    ctx.set_default_timeout(8000)

    # ---------- Setup ----------
    pg = open_page(ctx)
    pg.goto(base + '/play/card-current?mode=device&depth=shallow')
    way = pg.get_by_role('group', name='Way to play', exact=True)
    check('an old one-device link opens solo', eventually(pg, lambda: way.locator('input[value="solo"]').is_checked()))
    check('only solo and a room are offered', way.locator('input[type=radio]').count() == 2 and way.locator('input[value="room"]').count() == 1)
    clock = pg.get_by_role('group', name='Seconds to rebuild', exact=True)
    check('setup offers 60, 90 or 120 seconds to rebuild, 90 by default', clock.locator('input[type=radio]').count() == 3 and clock.locator('input[value="90"]').is_checked())
    check('the setup says depth sets the deck', 'Depth sets how many cards' in clock.inner_text())
    rounds = pg.get_by_role('group', name='Rounds', exact=True)
    check('3, 5 or 8 rounds, 3 by default', rounds.locator('input[type=radio]').count() == 3 and rounds.locator('input[value="3"]').is_checked())
    clock.locator('label', has_text='60').click()
    check('the clock goes in the link', eventually(pg, lambda: 'time=60' in pg.url))
    pg.click('button:has-text("Start") >> nth=0')

    # ---------- Round 1: the whole row face up, a pause, then a whole run rebuilt ----------
    order = row_of(pg)
    check('the whole row of 6 lies face up at once', len(order) == 6 and len(set(order)) == 6)
    check('the sky counts the cards to remember', sky(pg) == '6' and 'Cards to remember' in pg.locator('.cc-count-label').inner_text())
    check('Pip says to take your time', '6 cards. Study them as long as you like.' in pip(pg))
    check('Start rebuilding takes the focus', eventually(pg, lambda: pg.evaluate("document.activeElement?.textContent") == 'Start rebuilding'))
    check('there is no study clock solo', pg.locator('.ice-clock').count() == 0)
    pg.wait_for_timeout(2500)
    check('the row stays up until you are ready', row_of(pg) == order)
    pg.keyboard.press('p')
    check('pausing hides the row', eventually(pg, lambda: pg.locator(STUDY).count() == 0 and pg.locator('.cc-hidden').count() == 1))
    pg.click('button:has-text("Resume")')
    check('resuming shows the same row', eventually(pg, lambda: row_of(pg) == order))
    pg.click(START)
    pg.wait_for_selector('.cc-tray')

    check('the row sank: 6 empty slots', pg.locator('.cc-slot').count() == 6 and pg.locator('.cc-slot [data-empty]').count() == 6)
    tray = pg.locator('.cc-tray button').evaluate_all('els => els.map(e => e.getAttribute("aria-label"))')
    check('the tray holds the same cards, by suit then rank', tray == sorted(order, key=sort_key))
    check('the first slot is lit for the first card', pg.locator('.cc-slot[data-next] .cc-slot-n').inner_text() == '1')
    check('Pip says to rebuild', 'Rebuild the run' in pip(pg))
    check('Done waits for every slot', pg.locator(done).is_disabled())
    check('the rebuild clock runs', pg.locator('.ice-clock').count() == 1)

    tap(pg, order[1])
    check('a card goes in the first empty slot', pg.locator('.cc-slot').first.locator('button').get_attribute('aria-label') == f'Slot 1: {order[1]}. Lift it back')
    check('its tray card shows it is placed', pg.locator(f'.cc-tray button[aria-label="{order[1]}, in slot 1"]').get_attribute('aria-pressed') == 'true')
    check('the count follows', sky(pg) == '1 of 6')
    pg.locator('.cc-slot').first.locator('button').click()
    check('tapping a slot lifts its card back', pg.locator('.cc-slot').first.locator('[data-empty]').count() == 1 and pg.locator(f'.cc-tray button[aria-label="{order[1]}"]').get_attribute('aria-pressed') == 'false')
    tap(pg, order[0])
    tap(pg, order[0])
    check('tapping a placed tray card lifts it too', pg.locator('.cc-slot [data-empty]').count() == 6)
    for name in order:
        tap(pg, name)
    check('with every slot filled, Done is ready and takes the focus', pg.locator(done).is_enabled() and eventually(pg, lambda: pg.evaluate("document.activeElement?.textContent") == 'Done'))
    check('the hint says to check, then press Done', 'press Done' in pg.locator('.cc-hint').inner_text())
    pg.keyboard.press('Enter')
    check('the whole run in order scores 6 and 5 more', eventually(pg, lambda: 'The whole run in order, +11' in pg.locator('.ice-result').inner_text()) and score(pg) == 11)
    check('every slot is marked right', pg.locator('.cc-slot[data-mark=right]').count() == 6)
    check('the sky counts them in place', sky(pg) == '6 of 6' and 'In place' in pg.locator('.cc-count-label').inner_text())
    check('Pip cheers', 'Every card in place.' in pip(pg))
    check('the Enter that finished did not skip the reveal', pg.locator('.ice-reveal').count() == 1)
    pg.wait_for_timeout(300)
    pg.keyboard.press('Enter')

    # ---------- Round 2: two cards swapped, the rest still count ----------
    order = run_of(pg)
    swapped = [order[1], order[0]] + order[2:]
    for name in swapped:
        tap(pg, name)
    pg.click(done)
    check('cards after a slip still count: 4 of 6', eventually(pg, lambda: '4 of 6 in place, +4' in pg.locator('.ice-result').inner_text()) and score(pg) == 15)
    slots = pg.locator('.cc-slot')
    check('the swapped slots are marked wrong, the rest right', [slots.nth(i).get_attribute('data-mark') for i in range(3)] == ['wrong', 'wrong', 'right'])
    check('a wrong slot names the card that belonged there', slots.first.get_attribute('aria-label') is None and slots.first.locator('[role=img]').get_attribute('aria-label') == f'Slot 1: {order[1]}, should be {order[0]}')
    check('and shows it under the slot', slots.first.locator('.cc-slot-right').count() == 1 and slots.nth(2).locator('.cc-slot-right').count() == 0)
    check('Pip counts them', '4 of 6 in place.' in pip(pg))
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')

    # ---------- Round 3: the clock runs out with nothing placed ----------
    run_of(pg)
    check('time with nothing placed counts nothing', eventually(pg, lambda: 'Time. Nothing placed' in pg.locator('.ice-result').inner_text(), 64000))
    check('the score stays', score(pg) == 15)
    check('every slot shows the card it needed', pg.locator('.cc-slot[data-mark=wrong]').count() == 6 and pg.locator('.cc-slot-right').count() == 6)
    check('Pip says time ran out', 'Time ran out' in pip(pg))
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')
    check('results show', eventually(pg, lambda: pg.locator('#results-title').is_visible()))
    check('results name the setup', '60 s to rebuild' in pg.locator('.results-kicker').inner_text())
    best = pg.evaluate("JSON.parse(localStorage.getItem('xentinel-scores')).state.best")
    check('best is kept per setup', any(k.startswith('card-current') and '60' in k for k in best))

    # ---------- Time up keeps what was placed ----------
    pg.goto(base + '/play/card-current?mode=solo&depth=shallow&time=60')
    pg.click('button:has-text("Start") >> nth=0')
    order = run_of(pg)
    for name in order[:3]:
        tap(pg, name)
    check('time up counts the cards placed in time', eventually(pg, lambda: '3 of 6 in place, +3' in pg.locator('.ice-result').inner_text(), 64000) and score(pg) == 3)

    # ---------- Room: two phones ----------
    host = open_page(ctx)
    host.goto(base + '/rooms?game=card-current')
    host.get_by_role('group', name='Depth', exact=True).locator('label', has_text='Shallow').click()
    host.fill('#create-name', 'Ana')
    host.click('button:has-text("Open room")')
    host.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    code = re.search(r'room=([A-Z0-9]{6})', host.url).group(1)
    host.get_by_role('group', name='Seconds to rebuild', exact=True).locator('label', has_text='60').click()
    check('lobby shows the setup', eventually(host, lambda: '60 s to rebuild' in host.locator('.lobby-game').inner_text()))

    guest = open_page(ctx)
    guest.goto(f'{base}/rooms?join={code}')
    guest.fill('#join-name', 'Budi')
    guest.click('button:has-text("Join room")')
    guest.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    check('guest sees the setup', eventually(guest, lambda: '60 s to rebuild' in guest.locator('.lobby-game').inner_text()))
    check('guest cannot change it', guest.get_by_role('group', name='Seconds to rebuild', exact=True).count() == 0)
    eventually(host, lambda: host.locator('button:has-text("Start game")').is_enabled())
    host.click('button:has-text("Start game")')

    order = row_of(guest)
    hrun = row_of(host)
    check('no buzzer in a room where everyone rebuilds', host.locator('.buzzer').count() == 0)
    check('every phone lays out the same row of 6', order == hrun and len(order) == 6)
    check('a room shows the minute of study', guest.locator('.ice-clock').count() == 1 and 'Up to a minute to study' in guest.locator('.cc-hint').inner_text())
    guest.click(START)
    guest.wait_for_selector('.cc-tray')
    check('one phone starting leaves the other still studying', host.locator(STUDY).count() == 1 and host.locator('.cc-tray').count() == 0)
    host.click(START)
    check('everyone rebuilds on their own clock', eventually(host, lambda: host.locator('.cc-tray').count() == 1))

    for name in [order[1], order[0]] + order[2:]:
        tap(guest, name)
    guest.click(done)
    check('guest waits after Done', eventually(guest, lambda: 'Your run is in. Waiting for the others' in guest.locator('.ice-status').inner_text()))
    check('the guest sees how many have answered', eventually(guest, lambda: '1 of 2 answered' in guest.locator('.ice-status').inner_text()))
    check('a run that went in can no longer change', guest.locator('.cc-tray').count() == 0 and guest.locator('.cc-slot button').count() == 0 and guest.locator('.cc-slot [role=img]').first.get_attribute('aria-label') == f'Slot 1: {order[1]}')
    for name in order:
        tap(host, name)
    host.click(done)
    check('everyone is in, so the runs are revealed', eventually(guest, lambda: guest.locator('.cc-rank').count() == 2))
    check('most in place first', guest.locator('.cc-rank').first.locator('.cc-rank-name').inner_text() == 'Ana')
    check('your own row is marked', guest.locator('.cc-rank[data-me] .cc-rank-name').inner_text() == 'Budi (you)')
    check('each row says how many and how quickly', re.match(r'Whole run, \d+\.\d s', guest.locator('.cc-rank').first.locator('.cc-rank-how').inner_text()) is not None and guest.locator('.cc-rank').nth(1).locator('.cc-rank-how').inner_text().startswith('4 of 6, '))
    ana = seat(guest, 'Ana')
    check('a quick whole run scores 11 and a little more', 12 <= ana <= 14)
    check('the host is told so', f'The whole run in order, +{ana}' in host.locator('.ice-result').inner_text())
    check('a run with a slip scores its cards, no speed bonus', eventually(guest, lambda: seat(guest, 'Budi') == 4) and '4 of 6 in place, +4' in guest.locator('.ice-result').inner_text())
    check('each phone marks its own run', [guest.locator('.cc-slot').nth(i).get_attribute('data-mark') for i in range(3)] == ['wrong', 'wrong', 'right'] and host.locator('.cc-slot[data-mark=right]').count() == 6)
    check('Pip names the quickest whole run', eventually(guest, lambda: '1 got the whole run. Ana was quickest.' in pip(guest)))
    host.click('button:has-text("Next round now")')
    check('next round starts on every phone', eventually(guest, lambda: guest.locator('.cc-rank').count() == 0 and '2 of 3' in guest.locator('.match-head').inner_text()))

    # Round 2: the guest places three and never presses Done, the host places nothing; the clock sends both
    order = run_of(guest)
    run_of(host)
    for name in order[:3]:
        tap(guest, name)
    check('time up sends what each phone has placed', eventually(guest, lambda: guest.locator('.cc-rank').count() == 2, 66000))
    first = guest.locator('.cc-rank').first
    check('three in place ranks first', first.locator('.cc-rank-name').inner_text() == 'Budi (you)' and first.locator('.cc-rank-how').inner_text().startswith('3 of 6, '))
    check('the guest scores them', '3 of 6 in place, +3' in guest.locator('.ice-result').inner_text() and eventually(guest, lambda: seat(guest, 'Budi') == 7))
    check('the host is told nothing was placed', 'Time. Nothing placed' in host.locator('.ice-result').inner_text())
    check('Pip names who placed the most', eventually(guest, lambda: 'Budi placed the most, 3 of 6.' in pip(guest)))
    host.click('button:has-text("End game")')
    check('ending the game shows results everywhere', eventually(guest, lambda: guest.locator('[data-room-phase="results"]').count() == 1))
    check('the right player wins', 'Ana' in guest.locator('#results-title').inner_text())
    host.close()
    guest.close()

    # ---------- Reduced motion: the row still shows, all at once ----------
    rm = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US', reduced_motion='reduce')
    rm.add_init_script(INIT)
    rp = open_page(rm)
    rp.goto(base + '/play/card-current?mode=solo&depth=mid')
    rp.click('button:has-text("Start")')
    check('asking for less motion still lays out the whole mid row of 8', len(row_of(rp)) == 8 and rp.locator('.cc-count').inner_text() == '8')
    rm.close()

    # ---------- Phone width, the deepest deck ----------
    m = b.new_context(viewport={'width': 375, 'height': 740}, locale='en-US', is_mobile=True, has_touch=True)
    m.add_init_script(INIT)
    mp = open_page(m)
    mp.goto(base + '/play/card-current?mode=solo&depth=deep')
    mp.click('button:has-text("Start")')
    order = row_of(mp)
    check('deep lays out 12 cards', len(set(order)) == 12 and mp.locator('.cc-count').inner_text() == '12')
    water = mp.locator('.cc-water').bounding_box()
    inside = lambda sel: all(water['x'] <= x and x + w <= water['x'] + water['width'] for x, w in mp.locator(sel).evaluate_all('els => els.map(e => { const r = e.getBoundingClientRect(); return [r.x, r.width] })'))
    check('the face-up row fits on a phone', inside('.cc-slot') and mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    if len(sys.argv) > 2:
        mp.screenshot(path=sys.argv[2] + '/card-current-study-phone.png', full_page=True)
    mp.click(START)
    mp.wait_for_selector('.cc-tray')
    check('12 slots fit inside the water', inside('.cc-slot'))
    sizes = mp.locator('.cc-tray button').evaluate_all('els => els.map(e => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height) })')
    check('tray cards are big enough to tap', len(sizes) == 12 and min(sizes) >= 44)
    for name in order:
        tap(mp, name)
    mp.click(done)
    mp.wait_for_selector('.ice-result')
    check('a whole deep run scores 17', '+17' in mp.locator('.ice-result').inner_text())
    check('no horizontal overflow at the reveal', inside('.cc-slot') and mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    if len(sys.argv) > 2:
        mp.screenshot(path=sys.argv[2] + '/card-current-phone.png', full_page=True)

    b.close()

print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
