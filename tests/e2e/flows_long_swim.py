"""The Long Swim alone: answering, the wait after a miss, checkpoints, winning, going out, stopping, setup and phones."""
import json, os, sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
shots = sys.argv[2] if len(sys.argv) > 2 else None
part = sys.argv[3] if len(sys.argv) > 3 else 'all'
results, errors = [], []

# The question on screen, from the page's own state: which choice is right, and its kind
READ = """() => {
  const el = document.querySelector('.ls-panel [role=group]'); if (!el) return null
  let f = el[Object.keys(el).find(k => k.startsWith('__reactFiber'))]
  while (f && !(f.memoizedProps && f.memoizedProps.q && f.memoizedProps.q.form)) f = f.return
  const q = f.memoizedProps.q
  return { answer: q.answer, form: q.form, kind: q.kind, maker: q.maker, n: q.form === 'tokens' ? q.choices.length : q.picture.choices.length }
}"""


def check(name, ok):
    results.append(('PASS ' if ok else 'FAIL ') + name)


def shot(pg, name, full=True):
    if shots:
        pg.screenshot(path=os.path.join(shots, f'ls-{name}.png'), full_page=full)


with sync_playwright() as p:
    b = p.chromium.launch()

    def play(query='', lang='en', theme='deep', **ctx):
        ctx.setdefault('viewport', {'width': 1280, 'height': 900})
        c = b.new_context(locale='en-US', **ctx)
        st = json.dumps({'state': {'muted': True, 'countdown': False, 'language': lang, 'theme': theme}, 'version': 2})
        c.add_init_script(f"if (!localStorage.getItem('xentinel-settings')) localStorage.setItem('xentinel-settings', {json.dumps(st)}); localStorage.setItem('xentinel-seen-howto', '[\"long-swim\"]')")
        pg = c.new_page()
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        pg.clock.install()
        pg.goto(f'{base}/play/long-swim?mode=solo&depth=shallow&leg=1{query}')
        pg.wait_for_selector('.setup-actions .btn-primary')
        return pg

    def start(pg):
        pg.click('.setup-actions .btn-primary')
        pg.wait_for_selector('.ls-panel [role=group]')
        pg.clock.run_for(400)

    def press(pg, right=True):
        q = pg.evaluate(READ)
        pg.keyboard.press(str((q['answer'] if right else (q['answer'] + 1) % q['n']) + 1))
        return q

    count = lambda pg: int(pg.locator('.ls-lane[data-me] .ls-count').evaluate('e => e.firstChild.textContent'))

    if part in ('all', 'play'):
        pg = play()
        check('setup asks for kinds and minutes, and no rounds', 'Minutes between checkpoints' in pg.locator('.setup-card').inner_text() and 'Rounds' not in pg.locator('.setup-card').inner_text())
        pg.locator('.setup-card label', has_text='15').click()
        pg.wait_for_function("document.querySelector('.setup-card input[value=\"15\"]')?.checked")
        check('the hint gives the longest match', 'up to 90 minutes' in pg.locator('.setup-card').inner_text())
        pg.locator('.setup-card fieldset', has_text='Minutes between').locator('label').first.click()
        shot(pg, 'setup')
        start(pg)
        check('no round counter for a single swim', pg.locator('.hud-round').count() == 0)
        check('seven lanes', pg.locator('.ls-lane').count() == 7)
        press(pg)
        pg.clock.run_for(400)
        check('a right answer counts at once and brings the next question', count(pg) == 1 and pg.locator('.score-value').inner_text() == '1' and 'Question 2' in pg.locator('.ls-meta').inner_text())
        q = press(pg, right=False)
        pg.clock.run_for(100)
        check('a miss shows the wait and the right answer', 'Next question in 3' in pg.locator('.ls-foot').inner_text() and pg.locator('.ls-panel [data-state=right]').count() == 1 and pg.locator('.ls-panel [data-state=wrong]').count() == 1)
        shot(pg, 'wait')
        press(pg)
        check('no answer is taken while waiting', count(pg) == 1)
        pg.clock.run_for(3000)
        check('then the next one opens', 'Question 3' in pg.locator('.ls-meta').inner_text() and pg.locator('.ls-foot .ls-note').inner_text() == '')
        # Pausing stops the clock and hides the question
        pg.keyboard.press('p'); pg.wait_for_selector('dialog[open]')
        before = pg.locator('.ls-clock').inner_text(); pg.clock.run_for(5000)
        check('pausing stops the clock and hides the question', pg.locator('.ls-clock').inner_text() == before and pg.locator('.ls-panel [role=group]').count() == 0)
        pg.click('button:has-text("Resume")'); pg.clock.run_for(200)
        # Every kind and form of question on the way to the end
        kinds, forms, pic = set(), set(), {}
        for _ in range(400):
            if pg.locator('.ls-end').count(): break
            q = press(pg); kinds.add(q['kind']); forms.add(q['form'])
            if q['maker'] not in pic:
                pic[q['maker']] = 1
                if q['form'] == 'picture' or q['kind'] == 'logic': shot(pg, 'q-' + q['maker'].replace('.', '-'), False)
            pg.clock.run_for(2500)
            left = pg.locator('.ls-lane[data-out]').count()
            if left == 2 and 'mid' not in pic:
                pic['mid'] = 1; shot(pg, 'mid')
        check('all four kinds came up, words and pictures', len(kinds) == 4 and len(forms) == 2)
        check('outlasting everyone wins', pg.locator('.ls-end .ls-title').inner_text() == 'Last one in the water. You won')
        check('all six are marked as gone', pg.locator('.ls-lane[data-out]').count() == 6)
        pg.clock.run_for(200)
        check('focus goes to See results', 'results' in pg.evaluate('document.activeElement.textContent').lower())
        n = count(pg); shot(pg, 'won')
        pg.click('.ls-end .btn-primary'); pg.wait_for_selector('#results-title'); pg.clock.run_for(300)
        check('the score is the count', f'You scored {n}' == pg.locator('#results-title').inner_text())
        check('results give accuracy and the best run, not rounds', all(w in pg.locator('.results-stats').inner_text() for w in ('Accuracy', 'Best run')) and 'Rounds' not in pg.locator('.results-stats').inner_text())
        shot(pg, 'results')

    if part in ('all', 'out'):
        pg = play(theme='ice')
        start(pg)
        check('last place is named', 'Last. Pass ' in pg.locator('.ls-place').inner_text() or 'Place 1 of 7' in pg.locator('.ls-place').inner_text())
        pg.clock.run_for(40000); check('doing nothing leaves you last', pg.locator('.ls-place').inner_text().startswith('Last. Pass'))
        shot(pg, 'last')
        pg.clock.run_for(21000)
        check('and out at the first checkpoint', pg.locator('.ls-end .ls-title').inner_text() == 'You left at checkpoint 1 of 6' and '7 of 7' in pg.locator('.ls-stats').inner_text())
        shot(pg, 'out')

        pg = play('&kinds=l')
        start(pg)
        for _ in range(5):
            press(pg); pg.clock.run_for(1000)
        pg.click('button:has-text("Stop here")')
        check('stopping asks first, with the safe choice in focus', pg.evaluate('document.activeElement.textContent') == 'Keep swimming')
        shot(pg, 'stop')
        pg.click('button:has-text("Keep swimming")')
        pg.click('button:has-text("Stop here")'); pg.click('button:has-text("Stop and keep my score")'); pg.wait_for_selector('.ls-end')
        check('stopping keeps the count', 'You stopped' in pg.locator('.ls-end').inner_text() and 'Right answers: 5' in pg.locator('.ls-end').inner_text())

        # A real tap, and focus that survives going from words to pictures
        pg = play()
        start(pg); lost = 0
        for _ in range(16):
            q = pg.evaluate(READ)
            pg.locator('.ls-panel [role=group] button').nth(q['answer']).click(); pg.clock.run_for(500)
            lost += pg.evaluate('document.activeElement === document.body')
        check('taps count and focus is never lost', count(pg) == 16 and lost == 0)

    if part in ('all', 'phone'):
        for lang in ('en', 'id'):
            pg = play(lang=lang, viewport={'width': 360, 'height': 740}, has_touch=True, is_mobile=True, reduced_motion='reduce')
            if lang == 'id': shot(pg, 'phone-setup')
            start(pg)
            wide, low, seen = 0, [], set()
            for k in range(24):
                q = pg.evaluate(READ)
                wide = max(wide, pg.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth'))
                bottom = pg.evaluate("Math.max(...[...document.querySelectorAll('.ls-panel [role=group] button')].map(b => b.getBoundingClientRect().bottom + scrollY))")
                if bottom > 740: low.append((q['maker'], round(bottom)))
                if q['maker'] not in seen:
                    seen.add(q['maker'])
                    if k < 9: shot(pg, f'phone-{lang}-{k}', False)
                press(pg); pg.clock.run_for(400)
            check(f'{lang}: nothing wider than the phone', wide <= 0)
            check(f'{lang}: every answer on the first screen {low}', not low)
            small = pg.evaluate("Math.min(...[...document.querySelectorAll('.ls-panel button')].map(b => b.getBoundingClientRect().height))")
            check(f'{lang}: buttons are easy to tap ({small})', small >= 44)
        # Every net, whose picture is the tallest thing on the ice
        pg = play('&kinds=v', viewport={'width': 360, 'height': 740}, has_touch=True, is_mobile=True)
        start(pg); low, nets = [], 0
        for _ in range(60):
            nets += pg.locator('.ls-sheet .fl-net').count()
            bottom = pg.evaluate("Math.max(...[...document.querySelectorAll('.ls-panel [role=group] button')].map(b => b.getBoundingClientRect().bottom + scrollY))")
            if bottom > 740: low.append((pg.evaluate(READ)['maker'], round(bottom)))
            press(pg); pg.clock.run_for(300)
        check(f'spatial questions fit a phone too, {nets} nets among them {low}', nets > 0 and not low)
    b.close()

print('\n'.join(results)); print('console errors:', errors or 'none')
sys.exit(1 if any(r.startswith('FAIL') for r in results) or errors else 0)
