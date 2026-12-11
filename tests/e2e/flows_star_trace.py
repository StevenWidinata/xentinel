"""Star Trace, played for real: solo, and a room of two phones.

The page notes every light as it comes up (constellation, star, when), so the test knows
each constellation's order, then taps it out, slips on purpose, and lets the clock run out.

The room part needs a build with Supabase keys (or VITE_ROOMS_LOCAL=1).

    VITE_ROOMS_LOCAL=1 npx vite build && npx vite preview --port 4179
    python tests/e2e/flows_star_trace.py http://localhost:4179
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['star-trace']));
window.__lights = [];
setInterval(() => {
  let cur = null;
  document.querySelectorAll('.st-band').forEach((b, c) => b.querySelectorAll('.st-star').forEach((s, i) => {
    if (s.hasAttribute('data-lit')) cur = [c, i, s.getAttribute('data-colour')];
  }));
  // A star never lights twice running, so a light that shows again (after a pause) is the same one
  const prev = window.__lights[window.__lights.length - 1];
  if (cur && (!prev || cur[0] !== prev[0] || cur[1] !== prev[1])) window.__lights.push([...cur, performance.now()]);
}, 20);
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


def watch(pg, timeout=60000):
    """Waits out the sky and returns every light, then each constellation's order of stars"""
    pg.wait_for_selector('.st-board[data-phase=trace]', timeout=timeout)
    lights = pg.evaluate('window.__lights')
    orders = {}
    for c, i, _, _ in lights:
        orders.setdefault(c, []).append(i)
    return lights, orders


def star(pg, c, i):
    return pg.locator('.st-band').nth(c).locator('.st-star').nth(i)


def next_round(pg):
    pg.evaluate('window.__lights = []')
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US')
    ctx.add_init_script(INIT)
    ctx.set_default_timeout(8000)

    # ---------- Setup ----------
    pg = open_page(ctx)
    pg.goto(base + '/play/star-trace?depth=shallow')
    way = pg.get_by_role('group', name='Way to play', exact=True)
    check('only solo and a room are offered', eventually(pg, lambda: way.locator('input[type=radio]').count() == 2))
    clock = pg.get_by_role('group', name='Seconds to pick and tap', exact=True)
    check('setup offers 15, 20 or 30 seconds, 20 by default', clock.locator('input[type=radio]').count() == 3 and clock.locator('input[value="20"]').is_checked())
    check('the setup says depth sets the sky', 'Depth sets how many constellations' in clock.inner_text())
    rounds = pg.get_by_role('group', name='Rounds', exact=True)
    check('3, 5 or 8 rounds, 5 by default', rounds.locator('input[type=radio]').count() == 3 and rounds.locator('input[value="5"]').is_checked())
    clock.locator('label', has_text='15').click()
    rounds.locator('label', has_text='3').click()
    check('the clock goes in the link', eventually(pg, lambda: 'time=15' in pg.url))
    pg.click('button:has-text("Start")')

    # ---------- Round 1: watch, with a pause in it, then a whole constellation ----------
    pg.wait_for_selector('.st-board[data-phase=watch]')
    check('three constellations hang in the sky', pg.locator('.st-band').count() == 3)
    check('Pip says how many to watch', '3 constellations' in pip(pg))
    check('nothing can be tapped or picked while the sky plays', pg.locator('button.st-star').count() == 0 and pg.locator('.st-pick').count() == 0)
    eventually(pg, lambda: len(pg.evaluate('window.__lights')) >= 2, 5000)
    pg.keyboard.press('p')
    check('pausing hides the stars', eventually(pg, lambda: pg.locator('.st-hidden').count() == 1 and pg.locator('.st-star').count() == 0))
    held = len(pg.evaluate('window.__lights'))
    pg.wait_for_timeout(2500)
    pg.click('button:has-text("Resume")')
    pg.wait_for_selector('.st-star')
    check('the sky holds while paused: no light goes by unseen', len(pg.evaluate('window.__lights')) <= held + 1)
    lights, orders = watch(pg)
    check('every constellation lit, 3, 4 and 5 lights', sorted(len(o) for o in orders.values()) == [3, 4, 5])
    check('every star in a shallow constellation lights once', all(len(set(o)) == len(o) for o in orders.values()))
    check('the constellations play one after another', [c for c, *_ in lights] == sorted(c for c, *_ in lights))
    gaps = [(b2[3] - a2[3], a2[0] == b2[0]) for a2, b2 in zip(lights[3:], lights[4:])]
    check('a light every 0.9 s in a constellation, a longer breath between', all((820 <= g <= 1000) if same else (2150 <= g <= 2400) for g, same in gaps))
    check('no colour twice running', all(a2[2] != b2[2] for a2, b2 in zip(lights, lights[1:]) if a2[0] == b2[0]))

    picks = pg.locator('.st-pick')
    check('a pick button under every constellation', picks.count() == 3)
    check('each says its lights and what it is worth', [picks.nth(c).inner_text().replace('\n', ' ') for c in range(3)] == [f'{len(orders[c])} lights up to {len(orders[c]) + 5}' for c in range(3)])
    check('the clock to pick and tap runs', pg.locator('.ice-clock').count() == 1)
    check('Pip says to pick', 'Pick one' in pip(pg))
    big = max(orders, key=lambda c: len(orders[c]))
    small = min(orders, key=lambda c: len(orders[c]))
    picks.nth(small).click()
    check('picking makes that constellation tappable', pg.locator('.st-band').nth(small).locator('button.st-star').count() == len(orders[small]) and pg.locator('button.st-star').count() == len(orders[small]))
    check('the others go quiet', pg.locator('.st-band[data-dim]').count() == 2)
    picks.nth(big).click()
    check('before a tap the pick can change', picks.nth(big).get_attribute('aria-pressed') == 'true' and picks.nth(small).get_attribute('aria-pressed') == 'false')
    seq = orders[big]
    star(pg, big, seq[0]).click()
    check('after the first tap the pick is locked in', picks.nth(small).is_disabled() and picks.nth(big).is_enabled())
    check('the tapped star lights in its colour', star(pg, big, seq[0]).get_attribute('data-colour') == lights[[l[0] for l in lights].index(big)][2])
    check('the panel counts the taps', '1 of 5 so far' in pg.locator('.st-hint').inner_text())
    for i in seq[1:]:
        star(pg, big, i).click()
    check('the whole constellation scores 5 and 5 more', eventually(pg, lambda: 'The whole constellation, +10' in result(pg)) and score(pg) == 10)
    check('the reveal numbers every light, all right', pg.locator('.st-order').count() == 5 and pg.locator('.st-order[data-right]').count() == 5)
    check('Pip cheers', 'Every star, in order.' in pip(pg))
    check('the last tap did not skip the reveal', pg.locator('.ice-reveal').count() == 1)
    next_round(pg)

    # ---------- Round 2: two right, then a slip; the first tap by keyboard ----------
    pg.wait_for_selector('.st-board[data-phase=watch]')
    lights, orders = watch(pg)
    c = next(k for k in orders if len(orders[k]) >= 4)
    seq = orders[c]
    pg.locator('.st-pick').nth(c).click()
    star(pg, c, seq[0]).focus()
    pg.keyboard.press('Enter')
    check('a star takes a tap from the keyboard', '1 of' in pg.locator('.st-hint').inner_text())
    star(pg, c, seq[1]).click()
    wrong = next(i for i in range(len(seq)) if i != seq[2])
    star(pg, c, wrong).click()
    check('a slip ends it, the stars before it count', eventually(pg, lambda: f'2 of {len(seq)} before the slip, +2' in result(pg)) and score(pg) == 12)
    check('the slipped star is marked', pg.locator('.st-band').nth(c).locator('.st-star[data-slip]').count() == 1)
    check('the reveal fills the two right, outlines the rest', pg.locator('.st-order[data-right]').count() == 2 and pg.locator('.st-order').count() == len(seq))
    check('Pip counts them', f'2 of {len(seq)} before the slip.' in pip(pg))
    next_round(pg)

    # ---------- Round 3: the clock runs out before a pick ----------
    pg.wait_for_selector('.st-board[data-phase=watch]')
    watch(pg)
    check('time with no pick scores nothing', eventually(pg, lambda: 'Time ran out before a pick' in result(pg), 17000) and score(pg) == 12)
    check('Pip says time ran out', 'Time ran out' in pip(pg))
    next_round(pg)
    check('results show', eventually(pg, lambda: pg.locator('#results-title').is_visible()))
    check('results name the setup', '15 s to pick and tap' in pg.locator('.results-kicker').inner_text())
    best = pg.evaluate("JSON.parse(localStorage.getItem('xentinel-scores')).state.best")
    check('best is kept per setup', any(k.startswith('star-trace') and '15' in k for k in best))

    # ---------- Time up keeps the stars tapped right ----------
    pg.evaluate('window.__lights = []')
    pg.goto(base + '/play/star-trace?depth=shallow&time=15')
    pg.click('button:has-text("Start")')
    lights, orders = watch(pg)
    big = max(orders, key=lambda c: len(orders[c]))
    pg.locator('.st-pick').nth(big).click()
    for i in orders[big][:2]:
        star(pg, big, i).click()
    check('time up counts the stars tapped right', eventually(pg, lambda: 'Time. 2 of 5 tapped right, +2' in result(pg), 17000) and score(pg) == 2)

    # ---------- Room: two phones ----------
    host = open_page(ctx)
    host.goto(base + '/rooms?game=star-trace')
    host.get_by_role('group', name='Depth', exact=True).locator('label', has_text='Shallow').click()
    host.fill('#create-name', 'Ana')
    host.click('button:has-text("Open room")')
    host.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    code = re.search(r'room=([A-Z0-9]{6})', host.url).group(1)
    host.get_by_role('group', name='Seconds to pick and tap', exact=True).locator('label', has_text='15').click()
    check('lobby shows the setup', eventually(host, lambda: '15 s to pick and tap' in host.locator('.lobby-game').inner_text()))

    guest = open_page(ctx)
    guest.goto(f'{base}/rooms?join={code}')
    guest.fill('#join-name', 'Budi')
    guest.click('button:has-text("Join room")')
    guest.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    check('guest sees the setup', eventually(guest, lambda: '15 s to pick and tap' in guest.locator('.lobby-game').inner_text()))
    check('guest cannot change it', guest.get_by_role('group', name='Seconds to pick and tap', exact=True).count() == 0)
    eventually(host, lambda: host.locator('button:has-text("Start game")').is_enabled())
    for pg2 in (host, guest):
        pg2.evaluate('window.__lights = []')
    host.click('button:has-text("Start game")')

    # Round 1: the guest slips after two, the host traces the whole biggest one
    host.wait_for_selector('.st-board[data-phase=watch]', timeout=20000)
    guest.wait_for_selector('.st-board[data-phase=watch]', timeout=20000)
    check('no buzzer in a room where everyone traces', host.locator('.buzzer').count() == 0 and guest.locator('.buzzer').count() == 0)
    hl, horders = watch(host)
    gl, orders = watch(guest)
    check('every phone plays the same sky in the same order', horders == orders and len(orders) == 3)
    check('every phone lights them at the same time', all(abs((a2[3] - hl[0][3]) - (b2[3] - gl[0][3])) < 300 for a2, b2 in zip(hl, gl)))
    big = max(orders, key=lambda c: len(orders[c]))
    seq = orders[big]
    guest.locator('.st-pick').nth(big).click()
    star(guest, big, seq[0]).click()
    star(guest, big, seq[1]).click()
    star(guest, big, next(i for i in range(len(seq)) if i != seq[2])).click()
    check('a slip sends the trace by itself', eventually(guest, lambda: 'Your trace is in. Waiting for the others' in guest.locator('.ice-status').inner_text()))
    check('the guest sees how many have answered', eventually(guest, lambda: '1 of 2 answered' in guest.locator('.ice-status').inner_text()))
    check('a trace that went in can no longer change', guest.locator('button.st-star').count() == 0 and guest.locator('.st-pick').count() == 0)
    host.locator('.st-pick').nth(big).click()
    for i in seq:
        star(host, big, i).click()
    check('everyone is in, so the traces are revealed', eventually(guest, lambda: guest.locator('.st-rank').count() == 2))
    check('most points first', guest.locator('.st-rank').first.locator('.st-rank-name').inner_text() == 'Ana')
    check('your own row is marked', guest.locator('.st-rank[data-me] .st-rank-name').inner_text() == 'Budi (you)')
    check('each row says how many and how quickly', re.match(r'All 5, \d+\.\d s', guest.locator('.st-rank').first.locator('.st-rank-how').inner_text()) is not None and guest.locator('.st-rank').nth(1).locator('.st-rank-how').inner_text().startswith('2 of 5, '))
    ana = seat(guest, 'Ana')
    check('a quick whole constellation scores 10 and a little more', 11 <= ana <= 13)
    check('the host is told so', f'The whole constellation, +{ana}' in host.locator('.ice-result').inner_text())
    check('a trace with a slip scores its stars, no speed bonus', eventually(guest, lambda: seat(guest, 'Budi') == 2) and '2 of 5 before the slip, +2' in guest.locator('.ice-result').inner_text())
    check('each phone shows its own trace', guest.locator('.st-star[data-slip]').count() == 1 and guest.locator('.st-order[data-right]').count() == 2 and host.locator('.st-order[data-right]').count() == 5)
    check('Pip names who scored the most', eventually(guest, lambda: '1 traced a whole one. Ana scored the most.' in pip(guest)))
    for pg2 in (host, guest):
        pg2.evaluate('window.__lights = []')
    host.click('button:has-text("Next round now")')
    check('next round starts on every phone', eventually(guest, lambda: guest.locator('.st-rank').count() == 0 and '2 of 5' in guest.locator('.match-head').inner_text()))

    # Round 2: the guest stops after one star, the host never picks; the clock sends the host's nothing
    gl, orders = watch(guest)
    c = max(orders, key=lambda k: len(orders[k]))
    guest.locator('.st-pick').nth(c).click()
    check('no Stop here before a star is down', guest.locator('button:has-text("Stop here")').count() == 0)
    star(guest, c, orders[c][0]).click()
    guest.click('button:has-text("Stop here")')
    check('Stop here sends what is tapped', eventually(guest, lambda: 'Your trace is in' in guest.locator('.ice-status').inner_text()))
    check('time up sends the host with no pick', eventually(guest, lambda: guest.locator('.st-rank').count() == 2, 20000))
    first = guest.locator('.st-rank').first
    check('one star ranks above no pick', first.locator('.st-rank-name').inner_text() == 'Budi (you)' and first.locator('.st-rank-how').inner_text().startswith(f'1 of {len(orders[c])}, ') and guest.locator('.st-rank').nth(1).locator('.st-rank-how').inner_text() == 'No pick')
    check('the guest is told they stopped', f'Stopped at 1 of {len(orders[c])}, +1' in guest.locator('.ice-result').inner_text() and eventually(guest, lambda: seat(guest, 'Budi') == 3))
    check('the host is told time ran out before a pick', 'Time ran out before a pick' in host.locator('.ice-result').inner_text())
    check('Pip names the top score', eventually(guest, lambda: 'Budi scored the most, +1.' in pip(guest)))
    host.click('button:has-text("End game")')
    check('ending the game shows results everywhere', eventually(guest, lambda: guest.locator('[data-room-phase="results"]').count() == 1))
    check('the right player wins', 'Ana' in guest.locator('#results-title').inner_text())
    host.close()
    guest.close()

    # ---------- Reduced motion: the lights still come up ----------
    rm = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US', reduced_motion='reduce')
    rm.add_init_script(INIT)
    rp = open_page(rm)
    rp.goto(base + '/play/star-trace?depth=mid')
    rp.click('button:has-text("Start")')
    check('asking for less motion still lights the stars', eventually(rp, lambda: len(rp.evaluate('window.__lights')) >= 3, 6000))
    rm.close()

    # ---------- Phone width, the deepest sky ----------
    m = b.new_context(viewport={'width': 375, 'height': 740}, locale='en-US', is_mobile=True, has_touch=True)
    m.add_init_script(INIT)
    mp = open_page(m)
    mp.goto(base + '/play/star-trace?depth=deep')
    mp.click('button:has-text("Start")')
    mp.wait_for_selector('.st-board[data-phase=watch]')
    check('deep hangs four constellations', mp.locator('.st-band').count() == 4)
    check('the sky fits on a phone', mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    lights, orders = watch(mp)
    check('deep lights 5, 7, 9 and 11', sorted(len(o) for o in orders.values()) == [5, 7, 9, 11])
    check('some deep stars light more than once, never twice running', any(len(set(o)) < len(o) for o in orders.values()) and all(a2 != b2 for o in orders.values() for a2, b2 in zip(o, o[1:])))
    big = max(orders, key=lambda c: len(orders[c]))
    mp.locator('.st-pick').nth(big).tap()
    sizes = mp.locator('button.st-star').evaluate_all('els => els.map(e => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height) })')
    check('stars are big enough to tap on a phone', min(sizes) >= 24)
    for i in orders[big]:
        star(mp, big, i).tap()
    mp.wait_for_selector('.ice-result')
    check('a whole deep constellation scores 16', '+16' in result(mp))
    check('a star that lit twice shows both numbers', mp.locator('.st-orders').evaluate_all('els => els.some(e => e.children.length > 1)'))
    sky_box = mp.locator('.st-sky').bounding_box()
    inside = mp.locator('.st-order').evaluate_all('els => els.map(e => { const r = e.getBoundingClientRect(); return [r.x, r.right, r.bottom] })')
    check('every number stays inside the sky', all(sky_box['x'] - 1 <= x and r <= sky_box['x'] + sky_box['width'] + 1 and bt <= sky_box['y'] + sky_box['height'] + 1 for x, r, bt in inside))
    check('no horizontal overflow at the reveal', mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    if len(sys.argv) > 2:
        mp.screenshot(path=sys.argv[2] + '/star-trace-phone.png', full_page=True)

    b.close()

print()
print(f'{sum(r.startswith("PASS") for r in results)}/{len(results)} passed')
print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
