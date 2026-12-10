"""Runs axe-core (WCAG 2.2 A/AA rules) on every page and the main states, in both themes."""
import sys, json
from playwright.sync_api import sync_playwright

base, axe = sys.argv[1], sys.argv[2]

PAGES = [
    ('home', '/', None),
    ('home-below', '/', 'window.scrollTo(0, 900)'),
    ('library', '/games', None),
    ('library-list', '/games?view=list', None),
    ('library-empty', '/games?q=zzzz', None),
    ('detail', '/games/spin-floe', None),
    ('setup', '/play/echo-count?mode=device', None),
    ('arena', '/play/echo-count?mode=device', 'ARENA'),
    ('paused', '/play/echo-count?mode=device', 'PAUSED'),
    ('results', '/play/echo-count?mode=solo', 'RESULTS'),
    ('howto', '/play/echo-count?mode=solo', 'HOWTO'),
    ('iceberg-setup', '/play/iceberg-sum?mode=solo&ops=sd', None),
    ('spin-setup', '/play/spin-floe?mode=solo&per=9&answer=total', None),
    ('spin-play', '/play/spin-floe?mode=solo&per=9&answer=total', 'SPIN_PLAY'),
    ('spin-reveal', '/play/spin-floe?mode=device', 'SPIN_REVEAL'),
    ('iceberg-answer', '/play/iceberg-sum?mode=solo&depth=shallow', 'ICE_ANSWER'),
    ('iceberg-reveal', '/play/iceberg-sum?mode=solo&depth=shallow', 'ICE_REVEAL'),
    ('iceberg-buzz', '/play/iceberg-sum?mode=device&depth=shallow', 'ICE_BUZZ'),
    ('buzz-setup', '/play/buzz-rush', None),
    ('buzz-flash', '/play/buzz-rush?mode=device&kinds=f', 'BUZZ_FLASH'),
    ('buzz-pick', '/play/buzz-rush?mode=device&kinds=s', 'BUZZ_PICK'),
    ('buzz-reveal', '/play/buzz-rush?mode=device&kinds=l', 'BUZZ_REVEAL'),
    ('rooms', '/rooms', None),
    ('rooms-error', '/rooms', 'JOINERR'),
    ('lobby', '/rooms?room=BRR4K7&game=buzz-rush&size=8&depth=mid', None),
    ('settings', '/settings', None),
    ('settings-dialog', '/settings', 'RESET'),
    ('404', '/nope', None),
]

report = {}
with sync_playwright() as p:
    b = p.chromium.launch()
    for theme in ['deep', 'ice']:
        for name, path, action in PAGES:
            ctx = b.new_context(viewport={'width': 1280, 'height': 800}, locale='en-US', reduced_motion='reduce', bypass_csp=True)
            seen = ['spin-floe', 'echo-count'] if action != 'HOWTO' else []
            ctx.add_init_script(f"localStorage.setItem('xentinel-settings', JSON.stringify({{state: {{theme: '{theme}', muted: true, countdown: false}}, version: 1}})); localStorage.setItem('xentinel-seen-howto', JSON.stringify({json.dumps(seen + ['echo-count', 'iceberg-sum', 'buzz-rush'] if action != 'HOWTO' else [])}))")
            pg = ctx.new_page()
            pg.goto(base + path); pg.wait_for_timeout(700)
            if action and action.startswith('window'):
                pg.evaluate(action); pg.wait_for_timeout(300)
            elif action in ('ICE_ANSWER', 'ICE_REVEAL', 'ICE_BUZZ'):
                pg.click('.setup-actions .btn-primary')
                pg.wait_for_selector('.ice-keys' if action == 'ICE_BUZZ' else '.ice-answer-input', timeout=15000)
                if action == 'ICE_REVEAL':
                    pg.fill('.ice-answer-input', '0'); pg.keyboard.press('Enter'); pg.wait_for_timeout(400)
            elif action in ('SPIN_PLAY', 'SPIN_REVEAL'):
                pg.click('.setup-actions .btn-primary')
                pg.wait_for_selector('.cube-face', timeout=15000)
                if action == 'SPIN_REVEAL':
                    pg.keyboard.press('a'); pg.wait_for_selector('.cube-pick')
                    pg.locator('.cube-pick').first.click(); pg.wait_for_timeout(300)
                    if pg.locator('.net-face').count() == 0:  # the first pick was wrong: the other player tries
                        pg.get_by_role('button', name='Buzz for Player 2').click(); pg.wait_for_selector('.cube-pick')
                        pg.locator('.cube-pick').nth(1).click()
                    pg.wait_for_selector('.net-face', timeout=5000); pg.wait_for_timeout(600)
            elif action in ('BUZZ_FLASH', 'BUZZ_PICK', 'BUZZ_REVEAL'):
                pg.click('.setup-actions .btn-primary')
                if action == 'BUZZ_FLASH':
                    pg.wait_for_selector('.br-sheet[data-flash]', timeout=15000)
                else:
                    pg.wait_for_selector('.br-board[data-phase=ask]', timeout=15000)
                    for key in (['a'] if action == 'BUZZ_PICK' else ['a', 'l']):
                        pg.keyboard.press(key); pg.wait_for_timeout(200)
                        if action == 'BUZZ_REVEAL' and not pg.locator('.ice-reveal').count():
                            if pg.locator('.ice-answer-input').count():
                                pg.fill('.ice-answer-input', '99999'); pg.keyboard.press('Enter')
                            else:
                                pg.keyboard.press('1')
                            pg.wait_for_timeout(300)
                    if action == 'BUZZ_REVEAL':
                        pg.wait_for_selector('.ice-reveal', timeout=5000)
                    pg.wait_for_timeout(400)
            elif action in ('ARENA', 'PAUSED', 'RESULTS', 'HOWTO'):
                pg.click('.setup-actions .btn-primary'); pg.wait_for_timeout(400)
                if action == 'PAUSED':
                    pg.keyboard.press('p'); pg.wait_for_timeout(300)
                if action == 'RESULTS':
                    pg.click('text=End game'); pg.wait_for_timeout(400)
            elif action == 'JOINERR':
                pg.fill('#join-code', 'ab'); pg.click('text=Join room'); pg.wait_for_timeout(200)
            elif action == 'RESET':
                pg.locator('#s-data .btn-danger').nth(1).click(); pg.wait_for_timeout(300)
            pg.add_script_tag(path=axe)
            res = pg.evaluate("""async () => {
                const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
                return r.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 4).map(n => n.target.join(' ') + ' :: ' + (n.failureSummary || '').split('\\n').slice(1, 2).join('')) }));
            }""")
            for v in res:
                key = f"{v['id']} ({v['impact']}): {v['help']}"
                report.setdefault(key, []).append({'where': f'{theme}/{name}', 'nodes': v['nodes']})
            ctx.close()
    b.close()

if not report:
    print('No axe violations')
for k, hits in report.items():
    print('\n##', k)
    for h in hits[:6]:
        print('  -', h['where'])
        for n in h['nodes'][:3]:
            print('      ', n[:220])
    if len(hits) > 6:
        print(f'  ... and {len(hits) - 6} more places')
