"""What keeps a match going when things go wrong: a host lost in the countdown, a room that
switches to a smaller game, a hidden tab, files that no longer exist, unreadable settings,
and that opening one game downloads only that game. Needs a build with VITE_ROOMS_LOCAL=1
and no Supabase keys, like the other room tests:

    python tests/e2e/flows_reliability.py http://localhost:4179

Name sections after the address to run only those, such as `leaver resend`.
"""

import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
wanted = sys.argv[2:]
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

    def leaver():
        # The only player still to answer leaves: a 60 second clock must not run out on the rest
        ctx = context()
        host, ana, budi = open_room(ctx, 'flicker-field', 2)
        host.get_by_role('button', name='Start').click()
        for pg in (host, ana, budi):
            wait_phase(pg, 'playing', 15000)
        for pg in (host, ana):
            pg.fill('.ice-answer-input', '1')
            pg.press('.ice-answer-input', 'Enter')
        host.wait_for_timeout(4000)
        check('a room waits for someone still playing', host.locator('.ice-board[data-phase=reveal]').count() == 0)
        budi.close()
        try:
            host.locator('.ice-board[data-phase=reveal]').wait_for(timeout=10000)
            ana.locator('.ice-board[data-phase=reveal]').wait_for(timeout=3000)
            done = True
        except Exception:
            done = False
        check('and moves on once they have left', done)
        ctx.close()

    def slow_reload():
        # A host reloads in the middle, and the match takes 2.5 s to be handed back
        slow = """const post = BroadcastChannel.prototype.postMessage; BroadcastChannel.prototype.postMessage = function (m) {
          if (window.__slow && m.event === 'state') { const late = structuredClone(m); setTimeout(() => post.call(this, late), 2500) } else post.call(this, m) }"""
        ctx = context(SEED + ';' + slow)
        host, guest = open_room(ctx, 'flicker-field', 1)
        host.get_by_role('button', name='Start').click()
        wait_phase(guest, 'playing', 15000)
        guest.evaluate('window.__slow = true')
        host.reload()
        check('a host who reloads on a slow line gets the match back', wait_phase(host, 'playing', 9000) and wait_phase(guest, 'playing', 1000))
        ctx.close()

    def timeouts():
        # One round right and four that run out, on a clock run fast: one in five is 20%
        watch = """window.__nums = []; new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes)
          if (n.nodeType === 1 && n.classList.contains('berg-floe') && !n.classList.contains('berg-floe-rest')) window.__nums.push(n.textContent) }).observe(document, { subtree: true, childList: true });"""
        for game in ('iceberg-sum', 'spin-floe'):
            ctx = context(SEED + ';' + watch)
            pg = ctx.new_page()
            pg.clock.install()
            pg.goto(f'{base}/play/{game}?rounds=5&depth=shallow')
            pg.get_by_role('button', name='Start').click()
            pg.locator('.ice-board').wait_for()
            for r in range(5):
                if r == 0 and game == 'iceberg-sum':
                    for _ in range(100):
                        pg.clock.run_for(250)
                        if pg.locator('.ice-answer-input').count():
                            break
                    first, *rest = pg.evaluate('window.__nums')
                    total = int(first)
                    for step in rest:
                        n = int(step[1:])
                        total = {'+': total + n, '\u2212': total - n, '\u00d7': total * n, '\u00f7': total // n}[step[0]]
                    pg.fill('.ice-answer-input', str(total))
                    pg.press('.ice-answer-input', 'Enter')
                elif r == 0:
                    faces = pg.evaluate("[...document.querySelectorAll('.cube-face')].map(f => [f.dataset.face, [...f.querySelectorAll('li')].reduce((n, li) => n + Number(li.textContent), 0)])")
                    pg.locator(f'.cube-pick[data-face="{max(faces, key=lambda f: f[1])[0]}"]').click()
                else:
                    for _ in range(100):
                        pg.clock.run_for(1000)
                        if pg.locator('.ice-reveal button').count():
                            break
                pg.clock.run_for(500)
                pg.locator('.ice-reveal button').click()
                pg.clock.run_for(100)
            pg.clock.run_for(1000)
            stat = pg.locator('.results-stats div', has_text='Accuracy').locator('dd').inner_text()
            check(f'{game}: rounds that run out count against the accuracy', stat == '20%', stat)
            ctx.close()

    def start(*pages):
        pages[0].get_by_role('button', name='Start').click()
        for pg in pages:
            assert wait_phase(pg, 'playing', 15000), 'the match never started'

    def shows(pg, selector, ms):
        try:
            pg.locator(selector).first.wait_for(timeout=ms)
            return True
        except Exception:
            return False

    def resend():
        # A host who reloads has forgotten every answer, their own too: the phones send them again
        ctx = context()
        host, ana, budi = open_room(ctx, 'flicker-field', 2)
        start(host, ana, budi)
        for pg in (host, ana):
            pg.fill('.ice-answer-input', '777')
            pg.press('.ice-answer-input', 'Enter')
        host.wait_for_timeout(500)
        host.reload()
        wait_phase(host, 'playing', 9000)
        host.wait_for_timeout(5000)
        budi.fill('.ice-answer-input', '1')
        budi.press('.ice-answer-input', 'Enter')
        for who, pg in (('a player', ana), ('the host', host)):
            shows(pg, '.ice-board[data-phase=reveal]', 8000)
            said = pg.locator('.ice-result').inner_text()
            check(f'{who} keeps their answer when the host reloads', '777' in said, said)
        ctx.close()

    def lost_pick():
        # Star Siege: a pick sent while nobody hosts counts once someone takes over
        ctx = context()
        host, ana, budi = open_room(ctx, 'star-siege', 2)
        start(host, ana, budi)
        host.close()
        budi.wait_for_timeout(500)
        budi.locator('.ss-answer button').first.click()
        counted = False
        for _ in range(44):
            ana.wait_for_timeout(500)
            if ana.locator('.ss-board[data-phase=reveal]').count() or ana.locator('.ss-status span').count():
                counted = True
                break
        check('a pick made while the host is gone reaches the next host', counted)
        ctx.close()

    def buzzed_and_left():
        # Whoever buzzed leaves: the race opens again without waiting for their clock
        ctx = context()
        for game, button in (('buzz-rush', '.buzzer'), ('echo-count', '.buzzer')):
            host, ana, budi = open_room(ctx, game, 2)
            start(host, ana, budi)
            budi.locator(f'{button}:not([disabled])').click()
            check(f'{game}: a buzz shuts the others out', eventually(ana, lambda: ana.locator(button).count() == 0))
            budi.close()
            check(f'{game}: and they are back in soon after the buzzer leaves', shows(ana, button, 6500))
            for pg in (host, ana):
                pg.close()
        ctx.close()

    def eventually(pg, fn, ms=4000):
        for _ in range(ms // 100):
            if fn():
                return True
            pg.wait_for_timeout(100)
        return False

    def dropped():
        # Snapshot: a phone that reloads is not out of the scene
        ctx = context()
        host, ana, budi = open_room(ctx, 'snapshot', 2)
        start(host, ana, budi)
        host.locator('.snap-card').first.wait_for(timeout=60000)
        ana.reload()
        wait_phase(ana, 'playing', 9000)
        host.wait_for_timeout(3500)
        out = host.locator('.snap-seat[data-out]').count()
        check('snapshot: a player who reloads is still in', out == 0, out)
        ctx.close()

    for section in (countdown, seats, tab, deploy, settings, leaver, slow_reload, timeouts, resend, lost_pick, buzzed_and_left, dropped):
        if wanted and section.__name__ not in wanted:
            continue
        try:
            section()
        except Exception as e:
            check(section.__name__, False, str(e).splitlines()[0])
    b.close()

print(f'{sum(results)}/{len(results)} passed')
sys.exit(0 if all(results) else 1)
