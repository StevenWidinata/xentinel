"""Rooms, end to end, with several tabs as separate phones.

Runs against a build with the Supabase keys from .env.local (real Realtime), or one made
with VITE_ROOMS_LOCAL=1, where tabs of one browser talk over BroadcastChannel instead.
The room logic on top is the same code.

    VITE_ROOMS_LOCAL=1 npm run build && npx vite preview --port 4179
    python tests/e2e/flows_rooms.py http://localhost:4179
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []


def check(name, cond):
    results.append(('PASS' if cond else 'FAIL') + '  ' + name)


def phase(pg):
    return pg.locator('[data-room-phase]').get_attribute('data-room-phase')


def wait_phase(pg, value, timeout=8000):
    try:
        pg.wait_for_selector(f'[data-room-phase="{value}"]', timeout=timeout)
        return True
    except Exception:
        return False


def eventually(pg, fn, timeout=5000):
    """Real Realtime takes a few hundred ms; keep looking like a person would, then give up."""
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


def open_page(ctx):
    pg = ctx.new_page()
    pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    pg.on('pageerror', lambda e: errors.append(str(e)))
    return pg


def join(ctx, code, name):
    pg = open_page(ctx)
    pg.goto(f'{base}/rooms?join={code}')
    pg.fill('#join-name', name)
    pg.click('button:has-text("Join room")')
    return pg


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US')
    ctx.add_init_script("if (!localStorage.getItem('xentinel-settings')) localStorage.setItem('xentinel-settings', JSON.stringify({state: {muted: true}, version: 1}))")

    # Opening needs a name
    host = open_page(ctx)
    host.goto(base + '/rooms')
    host.click('button:has-text("Open room")')
    check('opening without a name is refused', host.locator('#create-name-error').count() == 1)
    host.fill('#create-name', 'Ana')
    host.click('button:has-text("Open room")')
    check('host lands in the lobby', wait_phase(host, 'lobby'))
    code = re.search(r'room=([A-Z0-9]{6})', host.url).group(1)
    check('room code is in the address', len(code) == 6)
    check('QR code is drawn', host.locator('.lobby-qr svg[role=img] path').count() == 1)
    check('host sees one player and a disabled start', eventually(host, lambda: host.locator('.seat[data-filled]').count() == 1 and host.locator('button:has-text("Start game")').is_disabled()))

    # A guest joins with the code
    budi = join(ctx, code, 'Budi')
    check('guest lands in the lobby', wait_phase(budi, 'lobby'))
    check('host sees the guest', eventually(host, lambda: host.locator('.seat-name', has_text='Budi').count() == 1))
    check('guest sees the host marked as host', budi.locator('.seat', has_text='Ana').locator('.seat-host').count() == 1)
    # The bubble types its line in; its text content holds the whole line from the start
    check('Pip announces the arrival', eventually(host, lambda: 'Budi just waddled in.' in host.locator('.room-pip .speech-line').text_content()))
    check('arrival is announced to screen readers', eventually(host, lambda: 'Budi' in host.locator('[aria-live=polite]').last.inner_text()))
    check('guest waits for the host', 'Waiting for Ana' in budi.locator('.lobby-wait').inner_text())
    check('guest has no host controls', budi.locator('#lobby-game').count() == 0)

    # The host changes the game; everyone follows
    host.select_option('#lobby-game', 'long-swim')
    budi.wait_for_timeout(400)
    check('game change reaches the guest', 'The Long Swim' in budi.locator('.lobby-game').inner_text())

    # A third player is removed by the host
    cai = join(ctx, code, 'Cai')
    wait_phase(cai, 'lobby')
    host.wait_for_timeout(600)
    host.click('button[aria-label="Remove Cai"]')
    check('removed player is told so', wait_phase(cai, 'exit') and 'removed you' in cai.locator('.room-message p').inner_text())
    host.wait_for_timeout(5000)
    check('removed player leaves the list', host.locator('.seat-name', has_text='Cai').count() == 0)

    # Start: countdown, then the same game on both phones
    host.click('button:has-text("Start game")')
    check('countdown shows', wait_phase(budi, 'countdown', 3000))
    check('play begins', wait_phase(budi, 'playing', 6000) and wait_phase(host, 'playing', 2000))
    check('both phones get the board', eventually(host, lambda: host.locator('.ls-lane').count() == 2 and budi.locator('.ls-lane').count() == 2))
    check('only the host can end it', budi.locator('button:has-text("End game")').count() == 0)

    # The host reloads in the middle: the other phone hands the match back
    host.reload()
    check('a host who reloads is back in the match, still hosting', wait_phase(host, 'playing', 8000) and eventually(host, lambda: host.locator('button:has-text("End game")').count() == 1 and host.locator('.ls-lane').count() == 2))
    # Budi answers the question on the screen right: the number keys pick a choice
    budi.keyboard.press(str(budi.evaluate("""() => {
        const el = document.querySelector('.ls-panel [role=group]')
        let f = el[Object.keys(el).find(k => k.startsWith('__reactFiber'))]
        while (f && !(f.memoizedProps && f.memoizedProps.q && f.memoizedProps.q.form)) f = f.return
        return f.memoizedProps.q.answer + 1
    }""")))
    check('an answer scores on the host phone', eventually(host, lambda: ' right' in host.locator('.room-scores .seat', has_text='Budi').inner_text() and '0 right' not in host.locator('.room-scores .seat', has_text='Budi').inner_text()))

    host.click('button:has-text("End game")')
    check('results on the guest', wait_phase(budi, 'results'))
    check('winner named', 'Budi wins' in budi.locator('#results-title').inner_text())
    host.click('button:has-text("Back to lobby")')
    check('back to the lobby together', wait_phase(budi, 'lobby'))

    # Junk on the channel is ignored
    budi.evaluate(f"""() => {{
        const bc = new BroadcastChannel('xentinel-room-{code}')
        bc.postMessage({{ kind: 'msg', event: 'state', payload: {{ from: 'x', state: {{ rev: 9999, hostId: 'x', phase: 'closed' }} }} }})
        bc.postMessage({{ kind: 'msg', event: 'state', payload: '<img src=x onerror=alert(1)>' }})
        bc.postMessage({{ kind: 'presence', meta: {{ id: 'aaaaaaaaaaaa', name: '<b>x</b>'.repeat(20), scarf: 'red', joinedAt: 1 }} }})
        bc.close()
    }}""")
    host.wait_for_timeout(600)
    check('forged and malformed messages are ignored', phase(host) == 'lobby' and phase(budi) == 'lobby' and host.locator('.seat[data-filled]').count() == 2)

    # Room full: shrink to 2 seats, a third phone is turned away
    host.locator('.lobby-controls fieldset', has_text='Room size').locator('label', has_text=re.compile(r'^2$')).click()
    dewi = join(ctx, code, 'Dewi')
    check('a full room turns the newcomer away', wait_phase(dewi, 'exit', 10000) and 'full' in dewi.locator('.room-message p').inner_text())

    # The host leaves: after the grace period the longest-standing player takes over
    host.close()
    check('a new host takes over', budi.wait_for_selector('button:has-text("Start game")', timeout=25000) is not None)
    check('Pip says who hosts now', 'Budi is hosting now.' in budi.locator('[aria-live=polite]').last.inner_text())

    # The new host closes the room for everyone
    eka = join(ctx, code, 'Eka')
    wait_phase(eka, 'lobby', 10000)
    budi.wait_for_timeout(600)
    budi.click('button:has-text("Close room")')
    budi.click('button:has-text("Close it for everyone")')
    check('closing the room sends everyone out', wait_phase(eka, 'exit') and 'closed this room' in eka.locator('.room-message p').inner_text())

    # A code nobody is using
    lone = join(ctx, 'ZZZZ22', 'Fajar')
    check('an empty room says so', wait_phase(lone, 'exit', 14000) and 'Nobody is in room ZZZZ22' in lone.locator('.room-message p').inner_text())

    # An invite link opened with no saved name asks for one first
    fresh = b.new_context(viewport={'width': 390, 'height': 844}, locale='en-US')
    fp = fresh.new_page()
    fp.on('pageerror', lambda e: errors.append(str(e)))
    fp.goto(f'{base}/rooms?room=ABCDEF')
    try:
        fp.wait_for_selector('#gate-name', timeout=5000)
        gated = True
    except Exception:
        gated = False
    check('invite without a name asks for one', gated)
    ow = fp.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
    check('no horizontal overflow on mobile', ow <= 0)

    b.close()

print('\n'.join(results))
print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
