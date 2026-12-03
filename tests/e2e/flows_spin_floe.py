"""Spin Floe, played for real: solo in both answer modes, one shared device, and a room of two phones.

The test reads every face's numbers off the cube, adds them up like a player would,
and picks the heaviest.
The room part needs a build with Supabase keys (or VITE_ROOMS_LOCAL=1).

    npm run build && npx vite preview --port 4179
    python tests/e2e/flows_spin_floe.py http://localhost:4179
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['spin-floe']));
"""
NAMES = {'circle': 'Circle', 'triangle': 'Triangle', 'square': 'Square', 'diamond': 'Diamond', 'star': 'Star', 'cross': 'Cross'}


def check(name, cond):
    results.append(('PASS' if cond else 'FAIL') + '  ' + name)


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


def faces(pg):
    """Every face's numbers, read off the cube"""
    return pg.evaluate("""Object.fromEntries([...document.querySelectorAll('.cube-face')].map(f =>
        [f.dataset.face, [...f.querySelectorAll('li')].map(li => Number(li.textContent))]))""")


def heaviest(fs):
    return max(fs, key=lambda k: sum(fs[k]))


def pip(pg):
    return pg.locator('.ice-host .speech-line, .room-pip .speech-line').first.text_content() or ''


def pick(pg, face):
    pg.locator(f'.cube-pick[data-face="{face}"]').click()


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US')
    ctx.add_init_script(INIT)

    # ---------- Solo, pick the face ----------
    pg = open_page(ctx)
    pg.goto(base + '/play/spin-floe?mode=solo&depth=shallow&rounds=5')
    per = pg.get_by_role('group', name='Numbers per face')
    check('setup offers 3, 4, 6 or 9 numbers per face', eventually(pg, lambda: per.locator('input[type=radio]').count() == 4))
    check('4 per face by default', per.locator('input[value="4"]').is_checked())
    mode = pg.get_by_role('group', name='Answer with')
    check('the face alone is the default answer', mode.get_by_role('radio', name='The face').is_checked())
    per.locator('label', has_text='6').click()
    check('picked count goes in the link', eventually(pg, lambda: 'per=6' in pg.url))
    pg.click('button:has-text("Start")')
    pg.wait_for_selector('.cube-face')
    fs = faces(pg)
    check('six faces, each with 6 numbers', len(fs) == 6 and all(len(v) == 6 for v in fs.values()))
    check('shallow numbers are single digits', all(1 <= n <= 9 for v in fs.values() for n in v))
    sums = sorted((sum(v) for v in fs.values()), reverse=True)
    check('exactly one face is heaviest', sums[0] > sums[1])
    said = pg.locator('.cube-scene [aria-live]').inner_text()
    check('the face in front is read out', any(said.startswith(n + ':') for n in NAMES.values()))
    check('the cube turns to another face', eventually(pg, lambda: pg.locator('.cube-scene [aria-live]').inner_text() != said, 8000))
    spot = pg.locator('.cube-scene').bounding_box()
    pg.wait_for_timeout(600)
    moved = pg.locator('.cube-scene').bounding_box()
    check('the cube drifts round the sea', abs(spot['x'] - moved['x']) + abs(spot['y'] - moved['y']) > 5)
    sea = pg.locator('.spin-sea').bounding_box()
    check('and stays inside it', sea['x'] <= moved['x'] and moved['x'] + moved['width'] <= sea['x'] + sea['width'] and sea['y'] <= moved['y'] and moved['y'] + moved['height'] <= sea['y'] + sea['height'])
    check('six face keys to answer with', pg.locator('.cube-pick').count() == 6)
    win = heaviest(fs)
    pick(pg, win)
    check('the heaviest face is right', eventually(pg, lambda: pg.locator('.ice-result[data-kind=right]').count() == 1))
    check('the cube unfolds into a net', pg.locator('.net-face').count() == 6)
    check('the net marks the heaviest face', pg.locator(f'.net-face[data-face="{win}"][data-win]').count() == 1)
    check('the net shows every total', sorted(int(x) for x in pg.locator('.net-sum').all_inner_texts()) == sorted(sum(v) for v in fs.values()))
    score = int(pg.locator('.score-value').first.inner_text())
    check('an answer in the first lap scores the full 150', score == 150)
    check('Pip names the face', f'The {win}, {sum(fs[win])}.' in pip(pg))
    pg.wait_for_timeout(300)
    pg.keyboard.press('Enter')

    # Round 2: a wrong face, and a pause on the way
    pg.wait_for_selector('.cube-face')
    pg.keyboard.press('p')
    check('pausing hides the cube', eventually(pg, lambda: pg.locator('.cube-scene[data-hidden]').count() == 1))
    pg.click('button:has-text("Resume")')
    check('resuming shows it again', eventually(pg, lambda: pg.locator('.cube-scene[data-hidden]').count() == 0))
    fs = faces(pg)
    win = heaviest(fs)
    wrong = next(k for k in fs if k != win)
    pick(pg, wrong)
    check('a wrong face says which was heaviest', eventually(pg, lambda: f'You picked the {wrong}. The {win} was heaviest, at {sum(fs[win])}' in pg.locator('.ice-result').inner_text()))
    check('the net marks your pick', pg.locator(f'.net-face[data-face="{wrong}"][data-pick]').count() == 1)
    check('a wrong face scores nothing', int(pg.locator('.score-value').first.inner_text()) == score)
    pg.wait_for_timeout(300)
    pg.click('button:has-text("Next round")')

    for r in (3, 4, 5):
        pg.wait_for_selector('.cube-face')
        pick(pg, heaviest(faces(pg)))
        eventually(pg, lambda: pg.locator('.ice-reveal').count() == 1)
        if r == 4:
            check('two right in a row is a run', pg.locator('.ice-streak').inner_text() == '2 in a row')
        pg.wait_for_timeout(300)
        pg.click('.ice-reveal button')
    check('results show', eventually(pg, lambda: pg.locator('#results-title').is_visible()))
    check('results name the setup', '6 per face, pick the face' in pg.locator('.results-kicker').inner_text())
    best = pg.evaluate("JSON.parse(localStorage.getItem('xentinel-scores')).state.best")
    check('best is kept per count and answer mode', 'spin-floe/5/6f' in best)

    # ---------- Solo, face and total ----------
    pg.goto(base + '/play/spin-floe?mode=solo&depth=deep&rounds=5&per=9&answer=total')
    pg.click('button:has-text("Start")')
    pg.wait_for_selector('.cube-face')
    fs = faces(pg)
    check('deep numbers go up to 50', all(1 <= n <= 50 for v in fs.values() for n in v) and len(fs['circle']) == 9)
    win = heaviest(fs)
    pg.click('button:has-text("Lock in")')
    check('locking in without a face asks for one', pg.locator('.cube-picks .field-error').inner_text() == 'Pick a face first')
    pick(pg, win)
    check('picking a face moves on to its total', eventually(pg, lambda: pg.evaluate("document.activeElement?.classList.contains('ice-answer-input')")))
    pg.keyboard.type(str(sum(fs[win]) + 1))
    pg.keyboard.press('Enter')
    check('the right face with the wrong total misses', eventually(pg, lambda: f'Right face, but its total is {sum(fs[win])}, not {sum(fs[win]) + 1}' in pg.locator('.ice-result').inner_text()))
    pg.wait_for_timeout(300)
    pg.keyboard.press('Enter')
    pg.wait_for_selector('.cube-face')
    fs = faces(pg)
    win = heaviest(fs)
    pick(pg, win)
    pg.keyboard.type(str(sum(fs[win])))
    pg.keyboard.press('Enter')
    check('face and total both right scores', eventually(pg, lambda: pg.locator('.ice-result[data-kind=right]').count() == 1))

    # ---------- One device, two players ----------
    pg.goto(base + '/play/spin-floe?mode=device&depth=mid&rounds=5')
    pg.click('button:has-text("Start")')
    pg.wait_for_selector('.cube-face')
    fs = faces(pg)
    win = heaviest(fs)
    wrong = next(k for k in fs if k != win)
    check('buzzers are open while the cube turns', eventually(pg, lambda: pg.locator('.ice-keys').count() == 1))
    pg.keyboard.press('l')
    check('a key buzzes', eventually(pg, lambda: pg.locator('.score-chip[data-buzzed]', has_text='Player 2').count() == 1))
    check('the buzzer gets the face keys', eventually(pg, lambda: pg.locator('.cube-picks legend').inner_text() == 'Player 2, which face?'))
    check('the first face key has focus', pg.evaluate("document.activeElement?.classList.contains('cube-pick')"))
    pick(pg, wrong)
    check('a wrong face locks that player out', eventually(pg, lambda: pg.locator('.score-chip[data-locked]', has_text='Player 2').count() == 1))
    check('Pip asks the others', eventually(pg, lambda: f'Not the {wrong}. Anyone else?' in pip(pg)))
    pg.get_by_role('button', name='Buzz for Player 1').click()
    check('tapping a name buzzes too', eventually(pg, lambda: pg.locator('.cube-picks legend').inner_text() == 'Player 1, which face?'))
    pick(pg, win)
    check('the right buzz scores', eventually(pg, lambda: 'Player 1: right' in pg.locator('.ice-result').inner_text()))
    check('only the right player scores', int(pg.locator('.score-chip', has_text='Player 2').locator('.score-value').inner_text()) == 0)

    # ---------- Room: two phones ----------
    host = open_page(ctx)
    host.goto(base + '/rooms?game=spin-floe')
    host.fill('#create-name', 'Ana')
    host.click('button:has-text("Open room")')
    host.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    code = re.search(r'room=([A-Z0-9]{6})', host.url).group(1)
    check('lobby offers match lengths', host.get_by_role('group', name='Rounds', exact=True).locator('input[value="5"]').is_checked())
    host.get_by_role('group', name='Numbers per face').locator('label', has_text='3').click()
    check('lobby shows the setup', eventually(host, lambda: '3 per face, pick the face' in host.locator('.lobby-game').inner_text()))

    guest = open_page(ctx)
    guest.goto(f'{base}/rooms?join={code}')
    guest.fill('#join-name', 'Budi')
    guest.click('button:has-text("Join room")')
    guest.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
    check('guest sees the setup', eventually(guest, lambda: '3 per face, pick the face' in guest.locator('.lobby-game').inner_text()))
    check('guest cannot change it', guest.get_by_role('group', name='Numbers per face').count() == 0)
    eventually(host, lambda: host.locator('button:has-text("Start game")').is_enabled())
    host.click('button:has-text("Start game")')

    host.wait_for_selector('.cube-face', timeout=20000)
    guest.wait_for_selector('.cube-face', timeout=20000)
    hf, gf = faces(host), faces(guest)
    check('every phone gets the same cube', hf == gf and all(len(v) == 3 for v in hf.values()))
    check('no buzzer in a room that plays the cube', host.locator('.buzzer').count() == 0)
    win = heaviest(gf)
    wrong = next(k for k in gf if k != win)
    pick(guest, wrong)
    check('guest waits after picking', eventually(guest, lambda: f'You picked the {wrong}. Waiting for the others' in guest.locator('.ice-status').inner_text()))
    check('the guest sees how many have answered', eventually(guest, lambda: '1 of 2 answered' in guest.locator('.ice-status').inner_text()))
    check('the host can still pick', host.locator('.cube-pick').count() == 6)
    pick(host, win)
    check('everyone answered, so the cube unfolds', eventually(host, lambda: host.locator('.net-face').count() == 6))
    check('host is told they were right', eventually(host, lambda: host.locator('.ice-result[data-kind=right]').count() == 1))
    check('guest is told what they picked', eventually(guest, lambda: f'You picked the {wrong}. The {win} was heaviest, at {sum(gf[win])}' in guest.locator('.ice-result').inner_text()))
    check('the guest net marks their pick', guest.locator(f'.net-face[data-face="{wrong}"][data-pick]').count() == 1)
    check('Pip tells the room how many got it', eventually(guest, lambda: f'1 of 2 got it. The {win}, at {sum(gf[win])}.' in pip(guest)))
    check('a pick in the first lap scores the full 150', eventually(guest, lambda: guest.locator('.room-scores .seat', has_text='Ana').locator('.seat-score').inner_text().split()[0] == '150'))
    check('guest score stays at zero', guest.locator('.room-scores .seat', has_text='Budi').locator('.seat-score').inner_text().startswith('0'))
    host.click('button:has-text("Next round now")')
    check('next round starts on every phone', eventually(guest, lambda: guest.locator('.net-face').count() == 0 and '2 of 5' in guest.locator('.match-head').inner_text()))

    # Round 2: the guest stays silent; the clock reveals it anyway
    host.wait_for_selector('.cube-face', timeout=20000)
    hf = faces(host)
    pick(host, heaviest(hf))
    check('the clock reveals when someone never answers', eventually(guest, lambda: guest.locator('.ice-reveal').count() == 1, 40000))
    win = heaviest(hf)
    check('a silent player is shown the heaviest face', f'The {win} was heaviest, at {sum(hf[win])}' in guest.locator('.ice-result').inner_text())
    host.click('button:has-text("End game")')
    check('ending the game shows results everywhere', eventually(guest, lambda: guest.locator('[data-room-phase="results"]').count() == 1))
    check('the right player wins', 'Ana wins' in guest.locator('#results-title').inner_text())

    # ---------- Phone width ----------
    m = b.new_context(viewport={'width': 375, 'height': 740}, locale='en-US', is_mobile=True, has_touch=True)
    m.add_init_script(INIT)
    mp = open_page(m)
    mp.goto(base + '/play/spin-floe?mode=solo&depth=mid&per=9')
    mp.click('button:has-text("Start")')
    mp.wait_for_selector('.cube-face')
    check('no horizontal overflow on a phone', mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    mp.locator('.cube-pick').first.click()
    mp.wait_for_selector('.net-face')
    mp.wait_for_timeout(700)
    box = mp.locator('.spin-sea').bounding_box()
    inside = all(box['x'] <= f['x'] and f['x'] + f['width'] <= box['x'] + box['width'] for f in (mp.locator('.net-face').nth(i).bounding_box() for i in range(6)))
    check('the unfolded net fits on a phone', inside)

    # ---------- Reduced motion ----------
    r = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US', reduced_motion='reduce')
    r.add_init_script(INIT)
    rp = open_page(r)
    rp.goto(base + '/play/spin-floe?mode=solo&depth=mid')
    rp.click('button:has-text("Start")')
    rp.wait_for_selector('.cube-face')
    spot = rp.locator('.cube-scene').bounding_box()
    rp.wait_for_timeout(800)
    check('with reduced motion the cube stays put', rp.locator('.cube-scene').bounding_box() == spot)

    b.close()

print('\n'.join(results))
print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
