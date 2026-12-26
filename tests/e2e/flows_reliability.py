"""What keeps a match going when things go wrong: a host lost in the countdown, a room that
switches to a smaller game, a hidden tab, files that no longer exist, unreadable settings,
and that opening one game downloads only that game. Needs a build with VITE_ROOMS_LOCAL=1
and no Supabase keys, like the other room tests:

    python tests/e2e/flows_reliability.py http://localhost:4179
"""

import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
results = []


def check(name, ok, note=''):
    results.append(ok)
    print('ok   ' if ok else 'FAIL ', name, '' if ok else note, flush=True)


SEED = """if (!localStorage.getItem('xentinel-settings')) localStorage.setItem('xentinel-settings',
JSON.stringify({state: {language: 'en', hints: false, countdown: false, muted: true, motion: 'reduced', playerName: 'P'}, version: 2}))"""

with sync_playwright() as p:
    b = p.chromium.launch()

    def context(seed=SEED):
        ctx = b.new_context(viewport={'width': 1200, 'height': 850})
        ctx.set_default_timeout(8000)
        ctx.add_init_script(seed)
        return ctx

    def wait_phase(pg, phase, ms=12000):
        try:
            pg.wait_for_selector(f'[data-room-phase="{phase}"]', timeout=ms)
            return True
        except Exception:
            return False

    def open_room(ctx, game, guests):
        host = ctx.new_page()
        host.goto(f'{base}/rooms?game={game}')
        host.get_by_role('button', name='Open room').click()
        assert wait_phase(host, 'lobby'), 'the lobby never opened'
        code = re.search(r'room=(\w{6})', host.url).group(1)
        pages = [host]
        for _ in range(guests):
            g = ctx.new_page()
            g.goto(f'{base}/rooms?room={code}')
            assert wait_phase(g, 'lobby'), 'a guest never reached the lobby'
            pages.append(g)
        host.locator('.seat[data-filled]').nth(guests).wait_for()
        return pages

    def countdown():
        # A host who reloads during 3, 2, 1
        ctx = context()
        host, guest = open_room(ctx, 'iceberg-sum', 1)
        host.get_by_role('button', name='Start').click()
        wait_phase(guest, 'countdown')
        host.reload()
        check('the match still starts when the host reloads in the countdown', wait_phase(guest, 'playing', 15000) and wait_phase(host, 'playing', 5000))
        ctx.close()

    def seats():
        # Switching to a game with fewer seats
        ctx = context()
        host, guest = open_room(ctx, 'iceberg-sum', 1)
        host.select_option('#lobby-game', 'floe-gambit')
        host.wait_for_timeout(300)
        count = host.locator('.lobby-players-head span').inner_text()
        check('a room that switches to a two-player game has two seats', re.findall(r'\d+', count) == ['2', '2'], count)
        host.select_option('#lobby-game', 'iceberg-sum')
        host.locator('.choice', has_text='Room size').locator('label', has_text=re.compile('^4$')).click()
        third = ctx.new_page()
        third.goto(host.url)
        host.locator('.seat[data-filled]').nth(2).wait_for()
        check('a game that cannot seat everyone here cannot be picked', host.locator('#lobby-game option[value="floe-gambit"]').is_disabled())
        ctx.close()

    def tab():
        # Leaving the tab
        ctx = context()
        pg = ctx.new_page()
        files = []
        pg.on('request', lambda r: files.append(r.url.split('/')[-1]))
        pg.goto(f'{base}/play/iceberg-sum')
        pg.wait_for_timeout(1500)
        boards = [f for f in files if re.match(r'(LocalRound|RoomRound|Board|hooks|build|solve|Pictures)-.*\.js', f)]
        check('opening one game downloads only its own board', 1 <= len(boards) <= 2, boards)
        pg.get_by_role('button', name='Start').click()
        pg.locator('.ice-board').wait_for()
        pg.evaluate("Object.defineProperty(document, 'hidden', {get: () => true, configurable: true}); document.dispatchEvent(new Event('visibilitychange'))")
        pg.wait_for_timeout(300)
        check('leaving the tab pauses a game', pg.locator('dialog[open]').count() == 1)
        ctx.close()

    def deploy():
        # A tab left open across a deploy: the file is gone, before and after the reload
        ctx = context()
        pg = ctx.new_page()
        pg.goto(base)
        loads = []
        pg.on('load', lambda: loads.append(1))
        pg.route(re.compile(r'/assets/Settings-.*\.js'), lambda r: r.fulfill(status=404, body=''))
        pg.get_by_role('link', name='Settings').first.click()
        pg.wait_for_timeout(2500)
        check('a missing file reloads the page once, onto the new version', len(loads) == 1 and pg.locator('h1').count() == 1 and pg.locator('#crash-title').count() == 0, len(loads))
        pg.get_by_role('link', name='Settings').first.click()
        try:
            pg.locator('#crash-title').wait_for()
        except Exception:
            pass
        check('and says so if it is still missing, without reloading for ever', len(loads) == 1 and pg.locator('#crash-title').count() == 1, len(loads))
        check('the top bar outlives a broken page', pg.locator('.topbar').count() == 1)
        pg.unroute(re.compile(r'/assets/Settings-.*\.js'))
        if pg.locator('#crash-title').count():
            pg.get_by_role('button', name='Reload').click()
            pg.locator('h1').first.wait_for()
            check('and reloading brings the page back', pg.locator('#crash-title').count() == 0)
        ctx.close()

    def settings():
        # Settings saved by something else
        ctx = context("localStorage.setItem('xentinel-settings', JSON.stringify({state: {language: 'xx', theme: 'neon', defaultDepth: 'abyss', masterVolume: 9999, playerScarf: 'red'}, version: 2}))")
        pg = ctx.new_page()
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto(f'{base}/play/iceberg-sum')
        pg.wait_for_timeout(1200)
        check('unreadable settings fall back to the defaults', pg.locator('#setup-title').count() == 1 and not errors, errors[:1])
        ctx.close()

    for section in (countdown, seats, tab, deploy, settings):
        try:
            section()
        except Exception as e:
            check(section.__name__, False, str(e).splitlines()[0])
    b.close()

print(f'{sum(results)}/{len(results)} passed')
sys.exit(0 if all(results) else 1)
