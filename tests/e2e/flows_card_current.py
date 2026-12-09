"""Card Current, played for real: solo, and a room of two phones. There is no one-device mode.

The page notes each card as it turns, so the test knows the run, then rebuilds it from the tray.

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
window.__run = [];
setInterval(() => {
  const c = document.querySelector('.cc-turning .cc-card');
  if (!c) return;
  const name = c.getAttribute('aria-label');
  const run = window.__run;
  if (!run.length || run[run.length - 1][0] !== name) run.push([name, performance.now()]);
}, 25);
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


def run_of(pg, timeout=70000):
    """Waits for the deck to sink, then gives the run as it turned, with when each card came up"""
    pg.wait_for_selector('.cc-tray', timeout=timeout)
    return pg.evaluate('window.__run.splice(0)')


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
    check('a link asking for one device opens solo', eventually(pg, lambda: way.locator('input[value="solo"]').is_checked()))
    check('one device is greyed out', way.locator('input[value="device"]').is_disabled())
    check('and says it is not available here', 'Not available for this game' in way.locator('label', has_text='One device').inner_text())
    clock = pg.get_by_role('group', name='Seconds to rebuild', exact=True)
    check('setup offers 60, 90 or 120 seconds to rebuild, 90 by default', clock.locator('input[type=radio]').count() == 3 and clock.locator('input[value="90"]').is_checked())
    check('the setup says depth sets the deck', 'Depth sets how many cards' in clock.inner_text())
    rounds = pg.get_by_role('group', name='Rounds', exact=True)
    check('3, 5 or 8 rounds, 3 by default', rounds.locator('input[type=radio]').count() == 3 and rounds.locator('input[value="3"]').is_checked())
    clock.locator('label', has_text='60').click()
    check('the clock goes in the link', eventually(pg, lambda: 'time=60' in pg.url))
    pg.click('button:has-text("Start")')

    # ---------- Round 1: the run turns, with a pause in it, then a whole run rebuilt ----------
    pg.wait_for_selector('.cc-turning .cc-card')
    check('the count starts at the first of 8 cards', sky(pg) == '1 of 8')
    check('Pip gives the deck and its pace', '8 cards, 3 seconds each' in pip(pg))
    check('the panel says every card turns', 'Every card turns' in pg.locator('.ice-status').inner_text())
    eventually(pg, lambda: sky(pg) == '2 of 8', 5000)
    before = pg.locator('.cc-turning .cc-card').get_attribute('aria-label')
    pg.keyboard.press('p')
    check('pausing hides the card', eventually(pg, lambda: pg.locator('.cc-turning').count() == 0 and pg.locator('.cc-hidden').count() == 1))
    pg.wait_for_timeout(4000)
    check('the count holds while paused', sky(pg) == '2 of 8')
    pg.click('button:has-text("Resume")')
    check('resuming shows the same card: a pause never costs one', eventually(pg, lambda: pg.locator('.cc-turning .cc-card').get_attribute('aria-label') == before))
    run = run_of(pg)
    order = [n for n, _ in run]
    check('every one of the 8 cards turned, each once', len(order) == 8 and len(set(order)) == 8)
    gaps = [b2 - a2 for (_, a2), (_, b2) in zip(run[2:], run[3:])]
    check('each card shows for about 3 seconds', all(2850 <= g <= 3200 for g in gaps))

    check('the deck sank: 8 empty slots', pg.locator('.cc-slot').count() == 8 and pg.locator('.cc-slot [data-empty]').count() == 8)
    tray = pg.locator('.cc-tray button').evaluate_all('els => els.map(e => e.getAttribute("aria-label"))')
    check('the tray holds the same cards, by suit then rank', tray == sorted(order, key=sort_key))
    check('the first slot is lit for the first card', pg.locator('.cc-slot[data-next] .cc-slot-n').inner_text() == '1')
    check('Pip says to rebuild', 'Rebuild the run' in pip(pg))
    check('Done waits for every slot', pg.locator(done).is_disabled())
    check('the rebuild clock runs', pg.locator('.ice-clock').count() == 1)

    tap(pg, order[1])
    check('a card goes in the first empty slot', pg.locator('.cc-slot').first.locator('button').get_attribute('aria-label') == f'Slot 1: {order[1]}. Lift it back')
    check('its tray card shows it is placed', pg.locator(f'.cc-tray button[aria-label="{order[1]}, in slot 1"]').get_attribute('aria-pressed') == 'true')
    check('the count follows', sky(pg) == '1 of 8')
    pg.locator('.cc-slot').first.locator('button').click()
    check('tapping a slot lifts its card back', pg.locator('.cc-slot').first.locator('[data-empty]').count() == 1 and pg.locator(f'.cc-tray button[aria-label="{order[1]}"]').get_attribute('aria-pressed') == 'false')
    tap(pg, order[0])
    tap(pg, order[0])
    check('tapping a placed tray card lifts it too', pg.locator('.cc-slot [data-empty]').count() == 8)
    for name in order:
        tap(pg, name)
    check('with every slot filled, Done is ready and takes the focus', pg.locator(done).is_enabled() and eventually(pg, lambda: pg.evaluate("document.activeElement?.textContent") == 'Done'))
    check('the hint says to check, then press Done', 'press Done' in pg.locator('.cc-hint').inner_text())
    pg.keyboard.press('Enter')
    check('the whole run in order scores 8 and 5 more', eventually(pg, lambda: 'The whole run in order, +13' in pg.locator('.ice-result').inner_text()) and score(pg) == 13)
    check('every slot is marked right', pg.locator('.cc-slot[data-mark=right]').count() == 8)
    check('the sky counts them in place', sky(pg) == '8 of 8' and 'In place' in pg.locator('.cc-count-label').inner_text())
    check('Pip cheers', 'Every card in place.' in pip(pg))
    check('the Enter that finished did not skip the reveal', pg.locator('.ice-reveal').count() == 1)
    pg.wait_for_timeout(300)
    pg.keyboard.press('Enter')

    # ---------- Round 2: two cards swapped, the rest still count ----------
    pg.wait_for_selector('.cc-turning .cc-card')
    order = [n for n, _ in run_of(pg)]
    swapped = [order[1], order[0]] + order[2:]
    for name in swapped:
        tap(pg, name)
    pg.click(done)
    check('cards after a slip still count: 6 of 8', eventually(pg, lambda: '6 of 8 in place, +6' in pg.locator('.ice-result').inner_text()) and score(pg) == 19)
    slots = pg.locator('.cc-slot')
    check('the swapped slots are marked wrong, the rest right', [slots.nth(i).get_attribute('data-mark') for i in range(3)] == ['wrong', 'wrong', 'right'])
    check('a wrong slot names the card that belonged there', slots.first.get_attribute('aria-label') is None and slots.first.locator('[role=img]').get_attribute('aria-label') == f'Slot 1: {order[1]}, should be {order[0]}')
    check('and shows it under the slot', slots.first.locator('.cc-slot-right').count() == 1 and slots.nth(2).locator('.cc-slot-right').count() == 0)
    check('Pip counts them', '6 of 8 in place.' in pip(pg))
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')

    # ---------- Round 3: the clock runs out with nothing placed ----------
    pg.wait_for_selector('.cc-turning .cc-card')
    run_of(pg)
    check('time with nothing placed counts nothing', eventually(pg, lambda: 'Time. Nothing placed' in pg.locator('.ice-result').inner_text(), 64000))
    check('the score stays', score(pg) == 19)
    check('every slot shows the card it needed', pg.locator('.cc-slot[data-mark=wrong]').count() == 8 and pg.locator('.cc-slot-right').count() == 8)
    check('Pip says time ran out', 'Time ran out' in pip(pg))
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')
    check('results show', eventually(pg, lambda: pg.locator('#results-title').is_visible()))
    check('results name the setup', '60 s to rebuild' in pg.locator('.results-kicker').inner_text())
    best = pg.evaluate("JSON.parse(localStorage.getItem('xentinel-scores')).state.best")
    check('best is kept per setup', any(k.startswith('card-current') and '60' in k for k in best))

    # ---------- Time up keeps what was placed ----------
    pg.goto(base + '/play/card-current?mode=solo&depth=shallow&time=60')
    pg.click('button:has-text("Start")')
    pg.wait_for_selector('.cc-turning .cc-card')
    order = [n for n, _ in run_of(pg)]
    for name in order[:3]:
        tap(pg, name)
    check('time up counts the cards placed in time', eventually(pg, lambda: '3 of 8 in place, +3' in pg.locator('.ice-result').inner_text(), 64000) and score(pg) == 3)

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

    host.wait_for_selector('.cc-turning .cc-card', timeout=20000)
    guest.wait_for_selector('.cc-turning .cc-card', timeout=20000)
    check('no buzzer in a room where everyone rebuilds', host.locator('.buzzer').count() == 0)
    check('every phone turns the same card at the same time', eventually(guest, lambda: host.locator('.cc-turning .cc-card').get_attribute('aria-label') == guest.locator('.cc-turning .cc-card').get_attribute('aria-label')))
    order = [n for n, _ in run_of(guest, 40000)]
    hrun = [n for n, _ in run_of(host, 5000)]
    check('every phone turned the same run of 8', order == hrun and len(order) == 8)
    check('everyone rebuilds at once', host.locator('.cc-tray').count() == 1 and guest.locator('.cc-tray').count() == 1)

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
    check('each row says how many and how quickly', re.match(r'Whole run, \d+\.\d s', guest.locator('.cc-rank').first.locator('.cc-rank-how').inner_text()) is not None and guest.locator('.cc-rank').nth(1).locator('.cc-rank-how').inner_text().startswith('6 of 8, '))
    ana = seat(guest, 'Ana')
    check('a quick whole run scores 13 and a little more', 14 <= ana <= 16)
    check('the host is told so', f'The whole run in order, +{ana}' in host.locator('.ice-result').inner_text())
    check('a run with a slip scores its cards, no speed bonus', eventually(guest, lambda: seat(guest, 'Budi') == 6) and '6 of 8 in place, +6' in guest.locator('.ice-result').inner_text())
    check('each phone marks its own run', [guest.locator('.cc-slot').nth(i).get_attribute('data-mark') for i in range(3)] == ['wrong', 'wrong', 'right'] and host.locator('.cc-slot[data-mark=right]').count() == 8)
    check('Pip names the quickest whole run', eventually(guest, lambda: '1 got the whole run. Ana was quickest.' in pip(guest)))
    host.click('button:has-text("Next round now")')
    check('next round starts on every phone', eventually(guest, lambda: guest.locator('.cc-rank').count() == 0 and '2 of 3' in guest.locator('.match-head').inner_text()))

    # Round 2: the guest places three and never presses Done, the host places nothing; the clock sends both
    guest.wait_for_selector('.cc-turning .cc-card', timeout=20000)
    order = [n for n, _ in run_of(guest, 40000)]
    host.wait_for_selector('.cc-tray')
    for name in order[:3]:
        tap(guest, name)
    check('time up sends what each phone has placed', eventually(guest, lambda: guest.locator('.cc-rank').count() == 2, 66000))
    first = guest.locator('.cc-rank').first
    check('three in place ranks first', first.locator('.cc-rank-name').inner_text() == 'Budi (you)' and first.locator('.cc-rank-how').inner_text().startswith('3 of 8, '))
    check('the guest scores them', '3 of 8 in place, +3' in guest.locator('.ice-result').inner_text() and eventually(guest, lambda: seat(guest, 'Budi') == 9))
    check('the host is told nothing was placed', 'Time. Nothing placed' in host.locator('.ice-result').inner_text())
    check('Pip names who placed the most', eventually(guest, lambda: 'Budi placed the most, 3 of 8.' in pip(guest)))
    host.click('button:has-text("End game")')
    check('ending the game shows results everywhere', eventually(guest, lambda: guest.locator('[data-room-phase="results"]').count() == 1))
    check('the right player wins', 'Ana' in guest.locator('#results-title').inner_text())
    host.close()
    guest.close()

    # ---------- Reduced motion: the cards still turn ----------
    rm = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US', reduced_motion='reduce')
    rm.add_init_script(INIT)
    rp = open_page(rm)
    rp.goto(base + '/play/card-current?mode=solo&depth=mid')
    rp.click('button:has-text("Start")')
    rp.wait_for_selector('.cc-turning .cc-card')
    check('asking for less motion still turns the cards, on the same pace', eventually(rp, lambda: rp.locator('.cc-count').inner_text() == '3 of 13', 6000))
    rm.close()

    # ---------- Phone width, the deepest deck ----------
    m = b.new_context(viewport={'width': 375, 'height': 740}, locale='en-US', is_mobile=True, has_touch=True)
    m.add_init_script(INIT)
    mp = open_page(m)
    mp.goto(base + '/play/card-current?mode=solo&depth=deep')
    mp.click('button:has-text("Start")')
    mp.wait_for_selector('.cc-turning .cc-card')
    check('deep turns 20 cards', mp.locator('.cc-count').inner_text() == '1 of 20' and '1.5 seconds each' in (mp.locator('.ice-host .speech-line').first.text_content() or ''))
    check('the turning card fits on a phone', mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    order = [n for n, _ in run_of(mp, 40000)]
    check('all 20 turned', len(set(order)) == 20)
    water = mp.locator('.cc-water').bounding_box()
    inside = lambda sel: all(water['x'] <= x and x + w <= water['x'] + water['width'] for x, w in mp.locator(sel).evaluate_all('els => els.map(e => { const r = e.getBoundingClientRect(); return [r.x, r.width] })'))
    check('20 slots fit inside the water', inside('.cc-slot'))
    sizes = mp.locator('.cc-tray button').evaluate_all('els => els.map(e => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height) })')
    check('tray cards are big enough to tap', len(sizes) == 20 and min(sizes) >= 44)
    for name in order:
        tap(mp, name)
    mp.click(done)
    mp.wait_for_selector('.ice-result')
    check('a whole deep run scores 25', '+25' in mp.locator('.ice-result').inner_text())
    check('no horizontal overflow at the reveal', inside('.cc-slot') and mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    if len(sys.argv) > 2:
        mp.screenshot(path=sys.argv[2] + '/card-current-phone.png', full_page=True)

    b.close()

print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
