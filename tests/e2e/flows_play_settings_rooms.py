import sys, json
from playwright.sync_api import sync_playwright

base = sys.argv[1]
ANSWER = """() => {
  const el = document.querySelector('.ls-panel [role=group]')
  let f = el[Object.keys(el).find(k => k.startsWith('__reactFiber'))]
  while (f && !(f.memoizedProps && f.memoizedProps.q && f.memoizedProps.q.form)) f = f.return
  return f.memoizedProps.q.answer
}"""
errors, results = [], []

def check(name, cond):
    results.append(('PASS' if cond else 'FAIL') + '  ' + name)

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


def store(pg):
    return json.loads(pg.evaluate("localStorage.getItem('xentinel-settings')") or '{}').get('state', {})

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}, locale='en-US')
    pg = ctx.new_page()
    pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    pg.on('pageerror', lambda e: errors.append(str(e)))

    # ---------- Settings ----------
    pg.goto(base + '/settings'); pg.wait_for_timeout(700)
    pg.get_by_role('switch', name='Mute everything').click()
    check('mute switch toggles', pg.get_by_role('switch', name='Mute everything').get_attribute('aria-checked') == 'true')
    pg.reload(); pg.wait_for_timeout(500)
    check('mute persists after reload', store(pg).get('muted') is True)

    slider = pg.get_by_role('slider', name='Effects', exact=True)
    check('sliders disabled while muted', slider.is_disabled())
    pg.get_by_role('switch', name='Mute everything').click()
    slider.focus(); pg.keyboard.press('ArrowRight'); pg.keyboard.press('ArrowRight')
    check('slider moves with keyboard', store(pg).get('effectsVolume') == 80)

    pg.locator('input[type=radio][value=ice]').check(); pg.wait_for_timeout(200)
    check('theme Ice applies', pg.evaluate('document.documentElement.dataset.theme') == 'ice')
    pg.locator('input[type=radio][value=lg]').check(); pg.wait_for_timeout(100)
    check('text size applies', pg.evaluate('document.documentElement.dataset.text') == 'lg')
    pg.locator('input[type=radio][value=reduced]').check(); pg.wait_for_timeout(100)
    check('motion reduced applies', pg.evaluate('document.documentElement.dataset.motion') == 'reduced')

    pg.fill('#player-name', 'Rina<b>')
    check('name strips angle brackets', store(pg).get('playerName') == 'Rinab')

    check('settings no longer list players for a shared device', pg.locator('.device-player, .key-btn').count() == 0 and pg.get_by_text('Players on this device').count() == 0)
    # Settings saved before one-device mode went still carry the old player list: it is dropped on the next save
    pg.evaluate("localStorage.setItem('xentinel-settings', JSON.stringify({state: {...JSON.parse(localStorage.getItem('xentinel-settings')).state, localPlayers: [{id: 'p1', name: 'Old', scarf: '#d42b34', key: 'A'}]}, version: 1}))")
    pg.reload(); pg.wait_for_timeout(500)
    pg.get_by_role('switch', name='Mute everything').click(); pg.get_by_role('switch', name='Mute everything').click(); pg.wait_for_timeout(100)
    check('old saved players are dropped from settings', 'localPlayers' not in store(pg) and store(pg).get('playerName') == 'Rinab')

    pg.locator('#s-data .btn-danger').nth(1).click(); pg.wait_for_timeout(300)
    check('reset asks first', pg.locator('dialog[open]').count() == 1)
    check('reset dialog focuses Cancel', pg.evaluate('document.activeElement.textContent') == 'Cancel')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    check('Escape cancels reset', pg.locator('dialog[open]').count() == 0 and store(pg).get('textSize') == 'lg')
    pg.locator('#s-data .btn-danger').nth(1).click(); pg.wait_for_timeout(200)
    pg.click('dialog[open] >> text=Reset settings'); pg.wait_for_timeout(300)
    check('reset restores defaults', store(pg).get('textSize') == 'md' and store(pg).get('theme') == 'deep')

    # ---------- Play: solo, full loop ----------
    pg.evaluate("localStorage.setItem('xentinel-settings', JSON.stringify({state: {muted: true, countdown: false}, version: 1}))")
    pg.goto(base + '/play/long-swim?mode=solo&depth=shallow'); pg.wait_for_timeout(600)
    pg.click('.setup-actions >> text=Start'); pg.wait_for_timeout(300)
    check('first play shows how to play', pg.locator('dialog[open] .howto').count() == 1)
    for _ in range(3):
        pg.click('dialog[open] .dialog-actions .btn-primary'); pg.wait_for_timeout(120)
    pg.wait_for_timeout(300)
    check('how to play leads into the game', pg.locator('.hud').count() == 1)
    clock = lambda: sum(int(n) * k for n, k in zip(pg.locator('.ls-clock').inner_text().split(':'), (60, 1)))
    t0 = clock(); pg.wait_for_timeout(2200)
    t1 = clock()
    check('timer counts down', t1 < t0)
    pg.keyboard.press('p'); pg.wait_for_timeout(300)
    check('P pauses', pg.locator('dialog[open] >> text=Paused').count() == 1)
    a = clock(); pg.wait_for_timeout(1500)
    check('timer stops while paused', clock() == a)
    pg.click('text=Resume'); pg.wait_for_timeout(200)
    def swim(right):
        # The right choice, read from the page's own state
        for _ in range(right):
            pg.wait_for_timeout(350)
            pg.keyboard.press(str(pg.evaluate(ANSWER) + 1))
        pg.wait_for_timeout(150)
    def stop():
        pg.click('text=Stop here'); pg.click('text=Stop and keep my score'); pg.click('text=See results'); pg.wait_for_timeout(400)
    swim(2)
    check('points add up', pg.locator('.score-value').inner_text() == '2')
    check('the next question comes up', 'Question 3' in pg.locator('.ls-meta').inner_text())
    stop()
    check('results show score', 'You scored 2' in pg.locator('h1').inner_text())
    check('new best recorded', 'New best' in pg.locator('.results-best').inner_text())
    check('Play again focused', pg.evaluate('document.activeElement.textContent').strip() == 'Play again')
    pg.click('text=Play again'); pg.wait_for_timeout(400)
    check('second play skips how-to', pg.locator('dialog[open]').count() == 0 and pg.locator('.hud').count() == 1)
    stop()
    check('lower score keeps best', 'Your best is 2' in pg.locator('.results-best').inner_text())

    # Quit with confirmation
    pg.click('text=Play again'); pg.wait_for_timeout(300)
    pg.click('.hud-btn[aria-label=Pause]'); pg.wait_for_timeout(200)
    pg.click('text=Quit game'); pg.wait_for_timeout(200)
    check('quit asks to confirm', pg.locator('dialog[open] >> text=Quit this game?').count() == 1)
    pg.get_by_role('button', name='Quit', exact=True).click(); pg.wait_for_timeout(300)
    check('quit returns to setup', pg.locator('.setup-card').count() == 1)

    # ---------- Rooms ----------
    pg.goto(base + '/rooms?game=star-siege'); pg.wait_for_timeout(500)
    check('room game preselected', pg.locator('#room-game').input_value() == 'star-siege')
    pg.fill('#join-code', 'ab-c'); pg.click('text=Join room'); pg.wait_for_timeout(200)
    check('code input cleans and uppercases', pg.locator('#join-code').input_value() == 'ABC')
    check('short code shows error', pg.locator('#join-code-error').count() == 1)
    pg.fill('#join-code', 'brr4k7'); pg.fill('#join-name', ''); pg.click('text=Join room'); pg.wait_for_timeout(200)
    check('a valid code still needs a name', pg.locator('#join-name-error').count() == 1)
    pg.fill('#create-name', 'Ana')
    pg.click('button.room-submit >> nth=0')
    pg.wait_for_selector('[data-room-phase=lobby]', timeout=5000)
    check('opening a room shows lobby with code', pg.locator('.code-display span').count() == 6 and 'room=' in pg.url)
    check('start disabled until players join', pg.locator('.lobby-actions .btn-primary').is_disabled())
    pg.click('text=Close room'); pg.click('text=Close it for everyone'); pg.wait_for_timeout(600)
    check('close room returns to forms', pg.locator('.rooms-grid').count() == 1)

    pg.goto(base + '/play/long-swim'); pg.wait_for_timeout(500)
    check('setup offers two ways to play: solo and a room', pg.locator('input[type=radio][name]').evaluate_all("els => [...new Set(els.filter(e => ['solo','room','device'].includes(e.value)).map(e => e.value))]") == ['solo', 'room'])
    pg.goto(base + '/play/buzz-rush'); pg.wait_for_timeout(500)
    check('a rooms-only game greys solo out and picks the room', pg.locator('input[type=radio][value=solo]').is_disabled() and pg.locator('input[type=radio][value=room]').is_checked())
    pg.click('.setup-actions .btn-primary')
    check('and Start opens a room for it', eventually(pg, lambda: '/rooms' in pg.url and 'game=buzz-rush' in pg.url))

    m = b.new_context(viewport={'width': 390, 'height': 844}).new_page()
    m.on('pageerror', lambda e: errors.append(str(e)))
    for path in ['/settings', '/play/target-tide?mode=solo', '/rooms', '/rooms?room=BRR4K7']:
        m.goto(base + path); m.wait_for_timeout(600)
        ow = m.evaluate('document.documentElement.scrollWidth > document.documentElement.clientWidth')
        check(f'no horizontal overflow on mobile {path}', not ow)
    b.close()

print('\n'.join(results))
print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
