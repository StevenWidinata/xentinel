"""Flicker Field, played for real: solo, and a room of two phones. There is no one-device mode.

The test reads every number off the grid (a blinking number's digits stay in the page
while it is blinked out), watches the blinking ones come and go, and types totals in.

The room part needs a build with Supabase keys (or VITE_ROOMS_LOCAL=1).

    npm run build && npx vite preview --port 4179
    python tests/e2e/flows_flicker_field.py http://localhost:4179
"""
import math
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['flicker-field']));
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


def numbers(pg):
    return [int(x) for x in pg.locator('.ff-num').all_text_contents()]


def score(pg):
    return int(pg.locator('.score-chip').first.locator('.score-value').inner_text())


def pip(pg):
    return pg.locator('.ice-host .speech-line, .room-pip .speech-line').first.text_content() or ''


def seat(pg, who):
    return int(pg.locator('.room-scores .seat', has_text=who).locator('.seat-score').inner_text().split()[0])


def opacities(pg, selector, ms=3000, step=100):
    """The opacity of a number's digits, sampled over a few seconds"""
    seen = set()
    for _ in range(ms // step):
        seen.add(round(float(pg.locator(selector).first.evaluate('e => getComputedStyle(e).opacity')), 1))
        pg.wait_for_timeout(step)
    return seen


def answer(pg, value):
    pg.fill('.ice-answer-input', str(value))
    pg.keyboard.press('Enter')


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US')
    ctx.add_init_script(INIT)
    ctx.set_default_timeout(8000)

    # ---------- Setup ----------
    pg = open_page(ctx)
    pg.goto(base + '/play/flicker-field?mode=device&depth=mid')
    way = pg.get_by_role('group', name='Way to play', exact=True)
    check('a link asking for one device opens solo', eventually(pg, lambda: way.locator('input[value="solo"]').is_checked()))
    check('one device is greyed out', way.locator('input[value="device"]').is_disabled())
    check('and says it is not available here', 'Not available for this game' in way.locator('label', has_text='One device').inner_text())
    grid = pg.get_by_role('group', name='Grid', exact=True)
    blink = pg.get_by_role('group', name='How much blinks', exact=True)
    check('setup offers 3 × 3, 4 × 4 or 5 × 5, 4 × 4 by default', grid.locator('input[type=radio]').count() == 3 and grid.locator('input[value="4"]').is_checked())
    check('a quarter, half or all blinking, half by default', blink.locator('input[type=radio]').count() == 3 and blink.locator('input[value="half"]').is_checked())
    check('the setup says the numbers blink, and how gently', 'under the safe limit' in blink.inner_text() and 'reduce motion' in blink.inner_text())
    check('60 seconds and 5 rounds by default', pg.get_by_role('group', name='Seconds per round', exact=True).locator('input[value="60"]').is_checked() and pg.get_by_role('group', name='Rounds', exact=True).locator('input[value="5"]').is_checked())
    grid.locator('label', has_text='3 × 3').click()
    check('the grid size goes in the link', eventually(pg, lambda: 'size=3' in pg.url))
    pg.get_by_role('group', name='Seconds per round', exact=True).locator('label', has_text='30').click()
    pg.get_by_role('group', name='Rounds', exact=True).locator('label', has_text='3').click()
    eventually(pg, lambda: 'time=30' in pg.url and 'rounds=3' in pg.url)
    pg.click('button:has-text("Start")')

    # ---------- Round 1: the blinking, then an exact total ----------
    pg.wait_for_selector('.ff-cell')
    nums = numbers(pg)
    check('a 3 × 3 grid of numbers from 10 to 99', len(nums) == 9 and all(10 <= n <= 99 for n in nums))
    check('half of it blinks, rounded up', pg.locator('.ff-cell[data-blink]').count() == 5)
    check('the total waits as a question', pg.locator('.ff-total').inner_text() == '?')
    check('a blinking number comes and goes', opacities(pg, '.ff-cell[data-blink] .ff-num') == {0.0, 1.0})
    check('a steady number stays up', opacities(pg, '.ff-cell:not([data-blink]) .ff-num', 1500) == {1.0})
    check('the answer field has the focus', eventually(pg, lambda: pg.evaluate("document.activeElement?.classList.contains('ice-answer-input')")))
    total = sum(nums)
    answer(pg, total)
    check('an exact total is right', eventually(pg, lambda: f'Spot on: {total}, +10' in pg.locator('.ice-result').inner_text()))
    check('and scores 10', score(pg) == 10)
    check('the total lands in the sky', pg.locator('.ff-total').inner_text() == str(total))
    sums = [int(x) for x in pg.locator('.ff-row-sum > span[aria-hidden]').all_inner_texts()]
    check('each row shows its sum, and they add up to the total', len(sums) == 3 and sum(sums) == total and sums[0] == sum(nums[:3]))
    check('everything holds still at the reveal', pg.locator('.ff-cell[data-blink] .ff-num').first.evaluate('e => getComputedStyle(e).animationName') == 'none' and opacities(pg, '.ff-cell[data-blink] .ff-num', 1200) == {1.0})
    check('the numbers that blinked stay marked', pg.locator('.ff-cell[data-blink]').count() == 5)
    check('Pip cheers', f'Spot on. {total}.' in pip(pg))
    pg.wait_for_timeout(300)
    pg.keyboard.press('Enter')

    # ---------- Round 2: a wrong entry, pause, then a near total ----------
    pg.wait_for_selector('.ff-cell')
    eventually(pg, lambda: pg.locator('.ice-answer-input').count() == 1)
    answer(pg, 'lots')
    check('a total that is not a number is turned back', eventually(pg, lambda: 'Type a whole number' in pg.locator('.field-error').inner_text()) and pg.locator('.ice-result').count() == 0)
    pg.locator('.ice-answer-input').fill('')
    pg.locator('body').click(position={'x': 5, 'y': 5})
    pg.keyboard.press('p')
    check('pausing hides the grid', eventually(pg, lambda: pg.locator('.ff-cell').count() == 0 and pg.locator('.ff-hidden').count() == 1))
    pg.click('button:has-text("Resume")')
    check('resuming shows it again, still blinking', eventually(pg, lambda: pg.locator('.ff-cell').count() == 9) and opacities(pg, '.ff-cell[data-blink] .ff-num', 3000) == {0.0, 1.0})
    nums = numbers(pg)
    total = sum(nums)
    near = max(1, math.floor(total * 0.02))
    answer(pg, total + near)
    check('within 2% scores 7', eventually(pg, lambda: f'{total + near} is {near} off the total of {total}, +7' in pg.locator('.ice-result').inner_text()))
    check('the score adds it', score(pg) == 17)
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')

    # ---------- Round 3: the clock runs out ----------
    pg.wait_for_selector('.ff-cell')
    nums = numbers(pg)
    check('time with no total counts nothing', eventually(pg, lambda: f'Time. The total was {sum(nums)}' in pg.locator('.ice-result').inner_text(), 34000))
    check('and scores nothing', score(pg) == 17)
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')
    check('results show', eventually(pg, lambda: pg.locator('#results-title').is_visible()))
    check('results name the setup', '3 × 3, half blinking, 30 s' in pg.locator('.results-kicker').inner_text())
    best = pg.evaluate("JSON.parse(localStorage.getItem('xentinel-scores')).state.best")
    check('best is kept per setup', 'flicker-field/3/3-half-30' in best)

    # ---------- A far total, and everything blinking ----------
    pg.goto(base + '/play/flicker-field?mode=solo&depth=shallow&size=4&flicker=all')
    pg.click('button:has-text("Start")')
    pg.wait_for_selector('.ff-cell')
    nums = numbers(pg)
    check('shallow deals 10 to 49', all(10 <= n <= 49 for n in nums))
    check('"all" makes every number blink', pg.locator('.ff-cell[data-blink]').count() == 16)
    total = sum(nums)
    far = max(1, math.floor(total * 0.05))
    answer(pg, total - far - 1)
    check('past 5% scores nothing', eventually(pg, lambda: f'is {far + 1} off the total of {total}. No points' in pg.locator('.ice-result').inner_text()) and score(pg) == 0)

    # ---------- Reduced motion: a fade, on the same beats ----------
    rm = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US', reduced_motion='reduce')
    rm.add_init_script(INIT)
    rp = open_page(rm)
    rp.goto(base + '/play/flicker-field?mode=solo&depth=deep')
    rp.click('button:has-text("Start")')
    rp.wait_for_selector('.ff-cell')
    style = rp.locator('.ff-cell[data-blink] .ff-num').first.evaluate('e => { const s = getComputedStyle(e); return [s.animationName, s.animationTimingFunction] }')
    check('asking for less motion fades the numbers instead of snapping', style == ['ff-fade-deep', 'ease-in-out'])
    seen = opacities(rp, '.ff-cell[data-blink] .ff-num', 3000, 50)
    check('and they still come and go', min(seen) < 0.2 and max(seen) > 0.9)
    rm.close()

    # ---------- Room: two phones ----------
    host = open_page(ctx)
    host.goto(base + '/rooms?game=flicker-field')
    host.fill('#create-name', 'Ana')
    host.click('button:has-text("Open room")')
    host.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    code = re.search(r'room=([A-Z0-9]{6})', host.url).group(1)
    host.get_by_role('group', name='Grid', exact=True).locator('label', has_text='3 × 3').click()
    host.get_by_role('group', name='Seconds per round', exact=True).locator('label', has_text='30').click()
    check('lobby shows the setup', eventually(host, lambda: '3 × 3, half blinking, 30 s' in host.locator('.lobby-game').inner_text()))

    guest = open_page(ctx)
    guest.goto(f'{base}/rooms?join={code}')
    guest.fill('#join-name', 'Budi')
    guest.click('button:has-text("Join room")')
    guest.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    check('guest sees the setup', eventually(guest, lambda: '3 × 3, half blinking, 30 s' in guest.locator('.lobby-game').inner_text()))
    check('guest cannot change it', guest.get_by_role('group', name='Grid', exact=True).count() == 0)
    eventually(host, lambda: host.locator('button:has-text("Start game")').is_enabled())
    host.click('button:has-text("Start game")')

    host.wait_for_selector('.ff-cell', timeout=20000)
    guest.wait_for_selector('.ff-cell', timeout=20000)
    nums = numbers(host)
    check('every phone gets the same grid', numbers(guest) == nums and len(nums) == 9)
    check('the same numbers blink on every phone', host.locator('.ff-cell[data-blink]').evaluate_all('els => els.map(e => [...e.parentNode.children].indexOf(e))') == guest.locator('.ff-cell[data-blink]').evaluate_all('els => els.map(e => [...e.parentNode.children].indexOf(e))'))
    check('the guest sees it blink too', opacities(guest, '.ff-cell[data-blink] .ff-num') == {0.0, 1.0})
    check('no buzzer in a room where everyone adds', host.locator('.buzzer').count() == 0)
    check('everyone can answer at once', host.locator('.ice-answer-input').count() == 1 and guest.locator('.ice-answer-input').count() == 1)
    total = sum(nums)
    near = max(1, math.floor(total * 0.02))
    answer(guest, total + near)
    check('guest waits after answering', eventually(guest, lambda: f'You said {total + near}. Waiting for the others' in guest.locator('.ice-status').inner_text()))
    check('the total stays hidden until everyone is in', guest.locator('.ff-total').inner_text() == '?')
    check('the guest sees how many have answered', eventually(guest, lambda: '1 of 2 answered' in guest.locator('.ice-status').inner_text()))
    answer(host, total)
    check('everyone answered, so the totals are revealed', eventually(guest, lambda: guest.locator('.ff-rank').count() == 2))
    check('the total lands on every phone', guest.locator('.ff-total').inner_text() == str(total) and host.locator('.ff-total').inner_text() == str(total))
    check('closest first', guest.locator('.ff-rank').first.locator('.ff-rank-name').inner_text() == 'Ana')
    check('your own row is marked', guest.locator('.ff-rank[data-me] .ff-rank-name').inner_text() == 'Budi (you)')
    check('each row says how far off it was', f'{total}, spot on' in guest.locator('.ff-rank').first.inner_text() and f'{total + near}, {near} off' in guest.locator('.ff-rank').nth(1).inner_text())
    ana = seat(guest, 'Ana')
    check('a quick exact total scores a little over 10', 11 <= ana <= 13)
    check('the host is told so', f'Spot on: {total}, +{ana}' in host.locator('.ice-result').inner_text())
    check('a near total scores 7, no speed bonus', eventually(guest, lambda: seat(guest, 'Budi') == 7) and f'+7' in guest.locator('.ice-result').inner_text())
    check('Pip names who got there first', eventually(guest, lambda: '1 spot on. Ana got there first.' in pip(guest)))
    check('the grid holds still and shows the row sums', guest.locator('.ff-row-sum').count() == 3 and guest.locator('.ff-cell[data-blink] .ff-num').first.evaluate('e => getComputedStyle(e).animationName') == 'none')
    host.click('button:has-text("Next round now")')
    check('next round starts on every phone', eventually(guest, lambda: guest.locator('.ff-rank').count() == 0 and '2 of 5' in guest.locator('.match-head').inner_text()))

    # Round 2: nobody answers, and the clock ends it
    guest.wait_for_selector('.ice-answer-input', timeout=20000)
    nums = numbers(guest)
    check('a new grid is dealt', len(nums) == 9)
    check('time up reveals with no totals', eventually(guest, lambda: guest.locator('.ff-rank').count() == 2, 40000))
    check('a player with no total shows so', guest.locator('.ff-rank', has_text='No total').count() == 2)
    check('the host is told the total', f'Time. The total was {sum(nums)}' in host.locator('.ice-result').inner_text())
    check('Pip gives the total', eventually(guest, lambda: f'It was {sum(nums)}.' in pip(guest)))
    check('scores stay put', seat(guest, 'Ana') == ana and seat(guest, 'Budi') == 7)
    host.click('button:has-text("End game")')
    check('ending the game shows results everywhere', eventually(guest, lambda: guest.locator('[data-room-phase="results"]').count() == 1))
    check('the right player wins', 'Ana' in guest.locator('#results-title').inner_text())
    host.close()
    guest.close()

    # ---------- Phone width ----------
    m = b.new_context(viewport={'width': 375, 'height': 740}, locale='en-US', is_mobile=True, has_touch=True)
    m.add_init_script(INIT)
    mp = open_page(m)
    mp.goto(base + '/play/flicker-field?mode=solo&depth=deep&size=5')
    mp.click('button:has-text("Start")')
    mp.wait_for_selector('.ff-cell')
    check('no horizontal overflow on a phone', mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    water = mp.locator('.ff-water').bounding_box()
    inside = lambda sel: all(water['x'] <= x and x + w <= water['x'] + water['width'] for x, w in mp.locator(sel).evaluate_all('els => els.map(e => { const r = e.getBoundingClientRect(); return [r.x, r.width] })'))
    check('a 5 × 5 grid fits inside the water', inside('.ff-cell'))
    check('its numbers are big enough to read', mp.locator('.ff-cell').first.bounding_box()['width'] >= 44)
    answer(mp, sum(numbers(mp)))
    mp.wait_for_selector('.ff-row-sum')
    check('the row sums fit beside it at the reveal', inside('.ff-cell') and inside('.ff-row-sum') and mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    if len(sys.argv) > 2:
        mp.screenshot(path=sys.argv[2] + '/flicker-phone.png', full_page=True)

    b.close()

print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
