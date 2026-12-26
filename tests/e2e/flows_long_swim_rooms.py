"""The Long Swim in a room: batches, checkpoints, going out, watching, reloads and dropping out.

Needs a build with VITE_ROOMS_LOCAL=1 and no Supabase keys. Every page's clock runs five
times fast, so a one-minute checkpoint comes round in twelve seconds.

    python tests/e2e/flows_long_swim_rooms.py http://localhost:4179 [shots] [match|reload|away|phone ...]
"""
import os, re, sys, time
from playwright.sync_api import sync_playwright

base = sys.argv[1]
shots = sys.argv[2] if len(sys.argv) > 2 else None
parts = sys.argv[3:] or ['match', 'reload', 'away', 'phone']
results, errors = [], []
SPEED = 5
FAST = f"""(() => {{
  const real = Date.now.bind(Date), base = {int(time.time() * 1000)}, k = {SPEED}
  Date.now = () => Math.round(base + (real() - base) * k)
  const st = window.setTimeout.bind(window), si = window.setInterval.bind(window)
  window.setTimeout = (f, ms = 0, ...a) => st(f, ms / k, ...a)
  window.setInterval = (f, ms = 0, ...a) => si(f, ms / k, ...a)
}})()"""
ANSWER = """() => {
  const el = document.querySelector('.ls-panel [role=group]'); if (!el) return null
  let f = el[Object.keys(el).find(k => k.startsWith('__reactFiber'))]
  while (f && !(f.memoizedProps && f.memoizedProps.q && f.memoizedProps.q.form)) f = f.return
  const q = f.memoizedProps.q
  return { answer: q.answer, n: q.form === 'tokens' ? q.choices.length : q.picture.choices.length }
}"""


def check(name, ok):
    results.append(('PASS ' if ok else 'FAIL ') + name)


def soon(fn, most=8.0):
    end = time.monotonic() + most
    while time.monotonic() < end:
        try:
            if fn():
                return True
        except Exception:
            pass
        time.sleep(0.05)
        pages[0].wait_for_timeout(50)
    return False


def shot(pg, name):
    if shots:
        pg.screenshot(path=os.path.join(shots, f'lr-{name}.png'), full_page=True)


pages = []
with sync_playwright() as p:
    b = p.chromium.launch()

    def new_page(ctx, phone=True):
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        pg.set_viewport_size({'width': 390, 'height': 844} if phone else {'width': 1280, 'height': 900})
        pages.append(pg)
        return pg

    def open_room(names, theme='deep', lang='en'):
        pages.clear()
        ctx = b.new_context(locale='en-US', bypass_csp=True)
        ctx.set_default_timeout(10000)
        ctx.add_init_script(FAST)
        ctx.add_init_script("if (!localStorage.getItem('xentinel-settings')) localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, motion: 'reduced', theme: '%s', language: '%s' }, version: 2 }))" % (theme, lang))
        host = new_page(ctx, phone=False)
        host.goto(f'{base}/rooms?game=long-swim')
        host.locator('input[value=shallow]').first.check(force=True)
        host.fill('#create-name', names[0])
        host.click('button.room-submit >> nth=0')
        host.wait_for_selector('[data-room-phase=lobby]')
        code = re.search(r'room=(\w{6})', host.url).group(1)
        host.locator('.lobby-controls input[value="1"]').check(force=True)
        guests = [join(ctx, code, n) for n in names[1:]]
        return ctx, code, host, guests

    def join(ctx, code, name):
        pg = new_page(ctx)
        pg.goto(f'{base}/rooms?join={code}')
        pg.fill('#join-name', name)
        pg.click('button.room-submit >> nth=1')
        pg.wait_for_selector('[data-room-phase]')
        return pg

    def begin(host, everyone):
        soon(lambda: host.locator('.lobby-actions .btn-primary').is_enabled())
        host.locator('.lobby-actions .btn-primary').click()
        for pg in everyone:
            pg.wait_for_selector('.ls-panel [role=group]')

    def answer(pg, n=1, right=True):
        for _ in range(n):
            q = pg.evaluate(ANSWER)
            if not q:
                return
            pg.keyboard.press(str((q['answer'] if right else (q['answer'] + 1) % q['n']) + 1))
            pg.wait_for_timeout(90)

    lane = lambda pg, name: int(pg.locator('.ls-lane', has=pg.locator('.ls-name', has_text=re.compile(f'^{name}$'))).locator('.ls-count').evaluate('e => e.firstChild.textContent'))
    title = lambda pg: pg.locator('.ls-panel .ls-title').inner_text()

    if 'match' in parts:
        ctx, code, host, (budi, cai) = open_room(['Ana', 'Budi', 'Cai'])
        lobby = host.locator('.lobby').inner_text()
        check('the lobby has minutes to pick, and no rounds', 'Minutes between checkpoints' in lobby and 'Rounds' not in lobby and '1 round' not in lobby)
        begin(host, [host, budi, cai])
        shot(host, 'start')
        check('no round counter in the match', 'Round' not in host.locator('.match-head').inner_text())
        check('everyone swims the same first question', len({pg.locator('.ls-title').inner_text() for pg in (host, budi, cai)}) == 1)
        answer(host, 3); answer(budi, 5); answer(cai, 1)
        check('your own count moves at once', lane(budi, 'You') == 5)
        check('and reaches everyone else', soon(lambda: lane(host, 'Budi') == 5 and lane(cai, 'Budi') == 5 and lane(budi, 'Ana') == 3 and lane(budi, 'Cai') == 1))
        check('the scoreboard counts right answers', soon(lambda: '5 right' in host.locator('.room-scores').inner_text()))
        answer(cai, 1, right=False)
        check('a miss waits', 'Next question in' in cai.locator('.ls-foot').inner_text())
        check('last place is told who to pass', 'Last. Pass Ana' in cai.locator('.ls-place').inner_text())
        dewi = join(ctx, code, 'Dewi')
        check('someone who joins late watches', soon(lambda: 'started without you' in title(dewi)) and dewi.locator('.ls-panel [role=group]').count() == 0)
        shot(cai, 'last')
        # The answers given just before the checkpoint count, though they are sent after it
        check('the clock runs down together', soon(lambda: re.match(r'0:0[1-4]', budi.locator('.ls-clock').inner_text()), 20))
        answer(host, 1)
        check('last place leaves at the checkpoint', soon(lambda: 'You left at checkpoint 1 of 2' in title(cai), 6))
        check('with answers from the last moment counted', lane(cai, 'Ana') == 4)
        check('everyone hears who left', soon(lambda: 'Left the water: Cai' in host.locator('.ls-board').inner_text()))
        check('the others swim on', budi.locator('.ls-panel [role=group]').count() == 1 and 'Checkpoint 2 of 2' in budi.locator('.ls-check').inner_text())
        shot(cai, 'out'); shot(host, 'mid')
        answer(host, 4)
        check('the last one in the water wins', soon(lambda: 'You won' in title(host), 25))
        check('and is named on the other phones', soon(lambda: 'Ana is the last one' in title(budi)))
        shot(host, 'won')
        check('results follow', soon(lambda: host.locator('#results-title').count() == 1 and budi.locator('#results-title').count() == 1))
        check('in the order they lasted', 'Ana wins' in host.locator('#results-title').inner_text() and [x.split('\n')[0] for x in host.locator('.room-scores .seat').all_inner_texts()] == ['Ana', 'Budi', 'Cai'])
        shot(host, 'results')
        host.click('button:has-text("Back to lobby")')
        begin(host, [host, budi, cai, dewi])
        check('the next swim starts fresh, latecomer included', dewi.locator('.ls-lane').count() == 4 and lane(host, 'You') == 0)
        ctx.close()

    if 'reload' in parts:
        ctx, code, host, (budi, cai) = open_room(['Ana', 'Budi', 'Cai'])
        begin(host, [host, budi, cai])
        answer(budi, 4); answer(host, 2)
        soon(lambda: lane(host, 'Budi') == 4)
        answer(budi, 3)
        budi.reload(); budi.wait_for_selector('.ls-panel [role=group]')
        check('a reload keeps your place and your count, answers not yet sent included', lane(budi, 'You') == 7 and 'Question 8' in budi.locator('.ls-meta').inner_text())
        host.reload()
        check('the host reloads into the same swim', soon(lambda: lane(host, 'Budi') >= 4 and lane(host, 'You') == 2))
        answer(budi, 2)
        check('and goes on counting', soon(lambda: lane(host, 'Budi') == 9 and lane(cai, 'Budi') == 9))
        check('checkpoints too', soon(lambda: 'You left' in title(cai), 25))
        ctx.close()

    if 'away' in parts:
        ctx, code, host, (budi, cai) = open_room(['Ana', 'Budi', 'Cai'])
        begin(host, [host, budi, cai])
        answer(host, 6); answer(budi, 2); answer(cai, 1)
        soon(lambda: lane(budi, 'Ana') == 6)
        host.close(); pages.remove(host)
        answer(cai, 2)
        check('a new host takes over and counts what was sent meanwhile', soon(lambda: lane(budi, 'Cai') == 3))
        check('whoever is gone at the checkpoint leaves first, though they led', soon(lambda: 'Left the water: Ana' in budi.locator('.ls-board').inner_text(), 25) and budi.locator('.ls-panel [role=group]').count() == 1)
        check('and the most answers of the rest wins', soon(lambda: 'You won' in title(cai), 25))
        check('results name them, not the one who left', soon(lambda: cai.locator('#results-title').count() == 1) and 'Cai wins' in cai.locator('#results-title').inner_text())
        ctx.close()

    if 'phone' in parts:
        for lang, theme in (('id', 'ice'), ('en', 'deep')):
            ctx, code, host, (budi,) = open_room(['Ana', 'Budi'], theme, lang)
            begin(host, [host, budi])
            budi.set_viewport_size({'width': 360, 'height': 740})
            low = []
            for _ in range(14):
                budi.wait_for_timeout(60)
                r = budi.evaluate("[document.documentElement.scrollWidth - innerWidth, Math.max(...[...document.querySelectorAll('.ls-panel [role=group] button')].map(b => b.getBoundingClientRect().bottom)) - innerHeight]")
                if max(r) > 0: low.append(r)
                answer(budi)
            check(f'{lang}: questions and answers fit a phone in a room {low}', not low)
            shot(budi, f'phone-{lang}'); shot(host, f'desk-{lang}')
            budi.add_script_tag(path='node_modules/axe-core/axe.min.js')
            bad = budi.evaluate("axe.run().then(r => r.violations.map(v => v.id + ': ' + v.nodes[0].target))")
            check(f'{lang}: no accessibility violations {bad}', not bad)
            ctx.close()
    b.close()

print('\n'.join(results)); print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
