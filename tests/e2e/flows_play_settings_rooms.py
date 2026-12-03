import sys, json
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

def check(name, cond):
    results.append(('PASS' if cond else 'FAIL') + '  ' + name)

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

    # Buzzer key capture: duplicate rejected, new key accepted
    pg.locator('.key-btn').nth(1).click()
    pg.keyboard.press('a'); pg.wait_for_timeout(100)
    check('duplicate key rejected', 'already' in (pg.locator('.key-error').inner_text() if pg.locator('.key-error').count() else ''))
    pg.keyboard.press('k'); pg.wait_for_timeout(100)
    check('new key saved', store(pg)['localPlayers'][1]['key'] == 'K')

    pg.click('text=Add player'); pg.wait_for_timeout(100)
    check('player added', len(store(pg)['localPlayers']) == 3)
    pg.locator('.device-player').nth(2).locator('.icon-btn').click()
    check('player removed', len(store(pg)['localPlayers']) == 2)
    check('cannot go below 2 players', pg.locator('.device-player .icon-btn').first.is_disabled())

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
    pg.goto(base + '/play/echo-count?mode=solo&depth=shallow'); pg.wait_for_timeout(600)
    pg.click('.setup-actions >> text=Start'); pg.wait_for_timeout(300)
    check('first play shows how to play', pg.locator('dialog[open] .howto').count() == 1)
    for _ in range(3):
        pg.click('dialog[open] .dialog-actions .btn-primary'); pg.wait_for_timeout(120)
    pg.wait_for_timeout(300)
    check('how to play leads into the game', pg.locator('.hud').count() == 1)
    t0 = int(pg.locator('.hud-timer span').inner_text()); pg.wait_for_timeout(2200)
    t1 = int(pg.locator('.hud-timer span').inner_text())
    check('timer counts down', t1 < t0)
    pg.keyboard.press('p'); pg.wait_for_timeout(300)
    check('P pauses', pg.locator('dialog[open] >> text=Paused').count() == 1)
    a = pg.locator('.hud-timer span').inner_text(); pg.wait_for_timeout(1500)
    check('timer stops while paused', pg.locator('.hud-timer span').inner_text() == a)
    pg.click('text=Resume'); pg.wait_for_timeout(200)
    pg.click('.preview-buttons button >> nth=0'); pg.click('.preview-buttons button >> nth=0'); pg.wait_for_timeout(100)
    check('points add up', pg.locator('.score-value').inner_text() == '200')
    pg.click('text=Next round'); pg.wait_for_timeout(100)
    check('round advances', 'Round 2 of 5' in pg.locator('.hud-round').inner_text())
    pg.click('text=End game'); pg.wait_for_timeout(400)
    check('results show score', 'You scored 200' in pg.locator('h1').inner_text())
    check('new best recorded', 'New best' in pg.locator('.results-best').inner_text())
    check('Play again focused', pg.evaluate('document.activeElement.textContent').strip() == 'Play again')
    pg.click('text=Play again'); pg.wait_for_timeout(400)
    check('second play skips how-to', pg.locator('dialog[open]').count() == 0 and pg.locator('.hud').count() == 1)
    pg.click('text=End game'); pg.wait_for_timeout(300)
    check('lower score keeps best', 'Your best is 200' in pg.locator('.results-best').inner_text())

    # Quit with confirmation
    pg.click('text=Play again'); pg.wait_for_timeout(300)
    pg.click('.hud-btn[aria-label=Pause]'); pg.wait_for_timeout(200)
    pg.click('text=Quit game'); pg.wait_for_timeout(200)
    check('quit asks to confirm', pg.locator('dialog[open] >> text=Quit this game?').count() == 1)
    pg.get_by_role('button', name='Quit', exact=True).click(); pg.wait_for_timeout(300)
    check('quit returns to setup', pg.locator('.setup-card').count() == 1)

    # ---------- Play: one device buzzers ----------
    pg.goto(base + '/play/echo-count?mode=device'); pg.wait_for_timeout(500)
    pg.evaluate("localStorage.setItem('xentinel-seen-howto', JSON.stringify(['echo-count']))")
    pg.click('.setup-actions >> text=Start'); pg.wait_for_timeout(400)
    pg.keyboard.press('l'); pg.wait_for_timeout(100)
    check('buzzer key highlights player 2', pg.locator('.score-chip').nth(1).get_attribute('data-buzzed') is not None)
    pg.keyboard.press('a'); pg.wait_for_timeout(100)
    check('second buzz ignored while one is live', pg.locator('.score-chip').nth(0).get_attribute('data-buzzed') is None)
    pg.click('.preview-buttons >> text=Wrong answer'); pg.wait_for_timeout(100)
    check('wrong answer locks that player out', pg.locator('.score-chip').nth(1).get_attribute('data-locked') is not None)
    pg.keyboard.press('l'); pg.wait_for_timeout(100)
    check('locked player cannot buzz', pg.locator('.score-chip').nth(1).get_attribute('data-buzzed') is None)

    pg.goto(base + '/settings#s-data'); pg.wait_for_timeout(600)
    check('settings counts saved bests', '1 best scores saved' in pg.locator('#s-data').inner_text())
    pg.locator('#s-data .btn-danger').nth(0).click(); pg.click('dialog[open] >> text=Clear scores'); pg.wait_for_timeout(300)
    check('clear scores works', '0 best scores saved' in pg.locator('#s-data').inner_text())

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
    check('one-device disabled where unsupported', pg.locator('input[type=radio][value=device]').is_disabled())

    m = b.new_context(viewport={'width': 390, 'height': 844}).new_page()
    m.on('pageerror', lambda e: errors.append(str(e)))
    for path in ['/settings', '/play/target-tide?mode=device', '/rooms', '/rooms?room=BRR4K7']:
        m.goto(base + path); m.wait_for_timeout(600)
        ow = m.evaluate('document.documentElement.scrollWidth > document.documentElement.clientWidth')
        check(f'no horizontal overflow on mobile {path}', not ow)
    b.close()

print('\n'.join(results))
print('console errors:', errors or 'none')
