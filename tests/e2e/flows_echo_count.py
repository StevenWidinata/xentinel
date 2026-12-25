"""Echo Count, played for real, solo.

The browser's speech is replaced by a stand-in that notes every line Pip says, so the test
hears the question the way a player does and works the total out from the words alone. The
parts can run side by side: name one of them last.

    npx vite build && npx vite preview --port 4179
    python tests/e2e/flows_echo_count.py http://localhost:4179 [folder for screenshots] [voice|words|broken|clock|phone|axe]
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
shots = sys.argv[2] if len(sys.argv) > 2 else None
parts = sys.argv[3:] or ['voice', 'words', 'broken', 'clock', 'phone', 'axe']
errors, results = [], []

# A voice that takes 40 ms a letter. __mode: 'ok', 'none' (no voices), 'deaf' (never starts), 'refuse' (errors)
VOICE = """
(() => {
  const said = (window.__said = []); let queue = [], now = null, timer = 0
  const mode = '%s'
  const next = () => {
    if (now || !queue.length) return
    now = queue.shift()
    const u = now
    if (mode === 'deaf') return
    if (mode === 'refuse') { now = null; setTimeout(() => u.onerror?.({ error: 'not-allowed' }), 5); return }
    said.push({ text: u.text, rate: u.rate, volume: u.volume, lang: u.lang, at: performance.now() })
    u.onstart?.({})
    timer = setTimeout(() => { now = null; u.onend?.({}); next() }, (u.text.length * 40) / u.rate)
  }
  const synth = {
    getVoices: () => mode === 'none' ? [] : ['en-US', 'id-ID'].map((lang) => ({ lang, name: lang, localService: true, default: lang === 'en-US' })),
    speak: (u) => { if (!u.text) return; queue.push(u); next() },
    cancel: () => { clearTimeout(timer); queue = []; const u = now; now = null; if (u) { (window.__cut ??= []).push(u.text); u.onerror?.({ error: 'canceled' }) } },
    addEventListener() {}, removeEventListener() {},
  }
  Object.defineProperty(window, 'speechSynthesis', { value: synth })
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; this.rate = 1; this.volume = 1; this.lang = '' } }
})()
"""

EN = {'half': (1, 2), 'one third': (1, 3), 'two thirds': (2, 3), 'one quarter': (1, 4), 'three quarters': (3, 4), 'one fifth': (1, 5), 'two fifths': (2, 5), 'three fifths': (3, 5), 'four fifths': (4, 5)}


def check(name, cond):
    results.append(('PASS' if cond else 'FAIL') + '  ' + name)
    print(results[-1], flush=True)


def work_out(lines):
    x = 0
    for s in lines:
        if s.isdigit():
            x = int(s)
        elif m := re.match(r'(plus|minus|times|divided by) (\d+)$', s):
            n = int(m[2])
            x = {'plus': x + n, 'minus': x - n, 'times': x * n, 'divided by': x / n}[m[1]]
        elif s in ('squared', 'cubed'):
            x **= 2 if s == 'squared' else 3
        elif s == 'take the square root':
            x = round(x ** (1 / 2))
        elif s == 'take the cube root':
            x = round(x ** (1 / 3))
        else:
            n, d = EN[re.match('take (.+) of it$', s)[1]]
            x = x * n / d
    return int(x)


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


def shot(pg, name):
    if shots:
        pg.screenshot(path=f'{shots}/ec-{name}.png', full_page=True)


phase = lambda pg: pg.locator('.ec-board').get_attribute('data-phase')
said = lambda pg: [s['text'] for s in pg.evaluate('window.__said')]
score = lambda pg: int(pg.locator('.score-value').first.inner_text())
result = lambda pg: pg.locator('.ice-result').inner_text()
bubble = lambda pg: pg.locator('.ec-bubble .speech-line').text_content()


def give(pg, n):
    pg.fill('.ice-answer-input', str(n))
    pg.keyboard.press('Enter')


def watch(pg, timeout=25000):
    """Every step that comes up in the bubble, until Pip stops reading"""
    seen, waited = {}, 0
    while phase(pg) == 'read' and waited < timeout:
        now = pg.evaluate("(() => { const r = document.querySelector('.ec-rings'), b = document.querySelector('.ec-bubble-step .speech-line'); return [r.getAttribute('aria-label'), b && b.textContent] })()")
        if now[1]:
            seen[now[0]] = now[1]
        pg.wait_for_timeout(60)
        waited += 60
    return list(seen.values())


with sync_playwright() as p:
    b = p.chromium.launch()

    def play(query, voice='ok', settings='', **kw):
        ctx = b.new_context(**{'viewport': {'width': 1280, 'height': 900}, 'locale': 'en-US', 'bypass_csp': True, **kw})
        ctx.add_init_script("localStorage.setItem('xentinel-settings', JSON.stringify({ state: { countdown: false, %s }, version: 2 })); localStorage.setItem('xentinel-seen-howto', JSON.stringify(['echo-count']));" % settings)
        ctx.add_init_script(VOICE % voice)
        ctx.set_default_timeout(8000)
        pg = ctx.new_page()
        pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto(f'{base}/play/echo-count?{query}')
        return pg

    def start(pg):
        pg.locator('.setup-actions .btn-primary').click()
        pg.wait_for_selector('.ec-board')
        return pg

    if 'voice' in parts:
        pg = play('depth=mid&rounds=5')
        kinds = pg.get_by_role('group', name='Kinds of maths')
        check('setup offers four kinds, all on', eventually(pg, lambda: kinds.locator('input:checked').count() == 4))
        for i in range(3):
            kinds.locator('label').nth(i).click()
        check('the last kind stays on', kinds.locator('input:checked').count() == 1 and kinds.locator('input').nth(3).is_disabled() and 'kinds=r' in pg.url)
        shot(pg, 'setup')
        pg = start(play('depth=mid&rounds=5&speed=fast&time=10'))
        shot_at = eventually(pg, lambda: len(said(pg)) >= 3, 9000)
        check('away from shallow the bubble never shows a word', pg.locator('.ec-bubble-step').count() == 0 and bubble(pg) == 'Listen.')
        shot(pg, 'reading')
        check('answers wait for the end of the reading', eventually(pg, lambda: phase(pg) == 'answer', 16000) and shot_at)
        lines = said(pg)
        info = pg.evaluate('window.__said')[1]
        check(f'mid reads 5 lines {lines}', len(lines) == 5)
        check('at the picked speed, the Settings volume, in English', info['rate'] == 1.25 and abs(info['volume'] - 0.64) < 0.01 and info['lang'] == 'en-US')
        check('the answer field has the focus', pg.evaluate("document.activeElement.className").find('ice-answer-input') >= 0)
        shot(pg, 'answer')
        give(pg, work_out(lines))
        check(f'the total heard is right ({result(pg)})', 'right, +8' in result(pg) and score(pg) == 8)
        rows = pg.locator('.ec-steps li').all_inner_texts()
        check('the reveal lists every line with its total', len(rows) == 5 and all(r.startswith(s) for r, s in zip(rows, lines)) and rows[-1].endswith(f'= {work_out(lines)}'))
        pg.wait_for_timeout(700)
        shot(pg, 'reveal')
        pg.keyboard.press('Enter')

        # A repeat costs a point
        check('Enter goes on', eventually(pg, lambda: phase(pg) == 'read'))
        eventually(pg, lambda: phase(pg) == 'answer', 15000)
        first = said(pg)[5:]
        pg.get_by_role('button', name='Repeat for 1 point off').click()
        check('repeat reads the same question again', eventually(pg, lambda: phase(pg) == 'read') and eventually(pg, lambda: phase(pg) == 'answer', 15000) and said(pg)[10:] == first)
        give(pg, work_out(first))
        check(f'and takes a point off ({result(pg)})', 'right, +7' in result(pg) and score(pg) == 15)
        check('two in a row is a streak', '2 in a row' in result(pg))
        pg.wait_for_timeout(300)
        pg.locator('.ice-reveal button').click()

        # Answering early stops the voice
        eventually(pg, lambda: len(said(pg)) == 17, 9000)
        give(pg, 9999)
        check('an answer may go in while Pip reads', phase(pg) == 'reveal' and 'You said 9999' in result(pg) and score(pg) == 15)
        n = len(said(pg))
        pg.wait_for_timeout(2500)
        check('and that stops him', len(said(pg)) == n)
        pg.locator('.ice-reveal button').click()

        # Pausing
        eventually(pg, lambda: len(said(pg)) == n + 2, 9000)
        cut = said(pg)[n:]
        pg.locator('.hud-btn[aria-label=Pause]').click()
        pg.wait_for_timeout(2500)
        check('pausing stops the voice', len(said(pg)) == n + 2)
        pg.click('button:has-text("Resume")')
        eventually(pg, lambda: phase(pg) == 'answer', 15000)
        after = said(pg)[n + 2:]
        check('and deals another question, so a pause is no free repeat', len(after) == 5 and after[:2] != cut)
        pg.get_by_role('button', name='Repeat for 1 point off').click()
        eventually(pg, lambda: len(said(pg)) == n + 9, 9000)
        pg.locator('.hud-btn[aria-label=Pause]').click()
        pg.wait_for_timeout(300)
        pg.click('button:has-text("Resume")')
        eventually(pg, lambda: phase(pg) == 'answer', 15000)
        check('a repeat cut short by a pause starts over', said(pg)[n + 9:] == after)
        give(pg, work_out(after))
        check('still 1 point for it', 'right, +7' in result(pg))
        pg.wait_for_timeout(300)
        pg.locator('.ice-reveal button').click()
        eventually(pg, lambda: phase(pg) == 'answer', 15000)
        give(pg, 'x')
        check('a wrong kind of answer asks again', pg.locator('.field-error').is_visible() and phase(pg) == 'answer')
        give(pg, 0)
        pg.wait_for_timeout(300)
        pg.locator('.ice-reveal button').click()
        check('results name the setup', eventually(pg, lambda: pg.locator('#results-title').is_visible()) and '×÷ ½ x² √, read fast, 10 s to answer' in pg.locator('.results-kicker').inner_text())
        n = len(said(pg))
        pg.wait_for_timeout(1500)
        check('Pip is quiet at the results', len(said(pg)) == n)

    if 'words' in parts:
        # Shallow: said and shown
        pg = start(play('depth=shallow&speed=fast'))
        eventually(pg, lambda: pg.locator('.ec-bubble-step').count() == 1)
        shot(pg, 'shallow')
        live = pg.locator('.ec-sea [aria-live]').text_content()
        seen = watch(pg)
        check(f'shallow shows what Pip says {seen}', seen == said(pg) and len(seen) == 4)
        check('and does not say it twice to a screen reader', live == '')
        check('the words are gone at the end', bubble(pg) == 'So, what is the total?')
        # Muted: only shown
        pg = start(play('depth=deep&speed=fast', settings='muted: true'))
        check('muted says why words show', 'Sound is off' in pg.locator('.ec-status').inner_text())
        eventually(pg, lambda: pg.locator('.ec-bubble-step').count() == 1)
        check('screen readers get the words', pg.locator('.ec-sea [aria-live]').text_content() == bubble(pg))
        seen = watch(pg)
        check(f'muted shows every step and says none {seen}', len(seen) == 7 and said(pg) == [])
        give(pg, work_out(seen))
        check('the total read is right', 'right, +8' in result(pg))
        pg.wait_for_timeout(800)
        shot(pg, 'deep-reveal')

    if 'broken' in parts:
        for mode in ('none', 'refuse', 'deaf'):
            pg = start(play('depth=mid&speed=slow', voice=mode))
            seen = watch(pg)
            check(f'{mode}: every step shows instead {seen}', len(seen) == 5 and said(pg) == [])
            give(pg, work_out(seen))
            check(f'{mode}: and adds up', 'right, +8' in result(pg))

    if 'clock' in parts:
        pg = start(play('depth=shallow&speed=fast&time=10&rounds=5'))
        eventually(pg, lambda: phase(pg) == 'answer', 16000)
        t0 = pg.evaluate('performance.now()')
        total = work_out(said(pg))
        pg.locator('.hud-btn[aria-label=Pause]').click()
        pg.wait_for_timeout(2000)
        pg.click('button:has-text("Resume")')
        check('time runs out', eventually(pg, lambda: phase(pg) == 'reveal', 14000))
        took = (pg.evaluate('performance.now()') - t0) / 1000
        check(f'after 10 s, a 2 s pause not counted ({took:.1f} s)', 11.5 <= took <= 14)
        check(f'and says the total ({result(pg)})', result(pg) == f'The total was {total}' and score(pg) == 0)

    if 'phone' in parts:
        for w, lang in ((390, 'en-US'), (320, 'id-ID')):
            pg = start(play('depth=deep&speed=fast&kinds=fr', settings='muted: true', viewport={'width': w, 'height': 844}, is_mobile=True, has_touch=True, locale=lang))
            fits = """document.documentElement.scrollWidth <= innerWidth && (() => { const s = document.querySelector('.ec-sea').getBoundingClientRect(); return [...document.querySelectorAll('.ec-bubble, .ec-steps li')].every(e => { const r = e.getBoundingClientRect(); return r.left >= s.left && r.right <= s.right + 1 && r.top >= s.top && r.bottom <= s.bottom }) })()"""
            ok, longest = True, ''
            while phase(pg) == 'read':
                ok = pg.evaluate(fits) and ok
                if len(bubble(pg)) > len(longest):
                    longest = bubble(pg)
                    pg.wait_for_timeout(250)
                    shot(pg, f'phone-{w}-read')
                pg.wait_for_timeout(100)
            check(f'{w} {lang}: every step fits its bubble (longest "{longest}")', ok)
            pg.wait_for_timeout(300)
            shot(pg, f'phone-{w}-answer')
            low = pg.locator('.ec-side').bounding_box()
            check(f'{w} {lang}: the answer panel is in view', low['y'] + low['height'] <= 844 and pg.evaluate(fits))
            give(pg, 1)
            pg.wait_for_timeout(1000)
            check(f'{w} {lang}: the reveal fits', phase(pg) == 'reveal' and pg.evaluate(fits))
            shot(pg, f'phone-{w}-reveal')

    if 'axe' in parts:
        run = "axe.run().then(r => r.violations.map(v => v.id + ': ' + v.nodes[0].target))"
        for theme in ('ice', 'deep'):
            pg = play('depth=shallow&speed=fast', settings=f"theme: '{theme}', motion: 'reduced'")
            pg.add_script_tag(path='node_modules/axe-core/axe.min.js')
            pg.wait_for_timeout(300)
            bad = pg.evaluate(run)
            start(pg)
            eventually(pg, lambda: pg.locator('.ec-bubble-step').count() == 1)
            bad += pg.evaluate(run)
            eventually(pg, lambda: phase(pg) == 'answer', 16000)
            bad += pg.evaluate(run)
            shot(pg, f'answer-{theme}')
            give(pg, 1)
            pg.wait_for_timeout(400)
            bad += pg.evaluate(run)
            check(f'no accessibility violations, {theme} {bad or ""}', not bad and phase(pg) == 'reveal')
            shot(pg, f'reveal-{theme}')
    b.close()

check(f'no console errors {errors[:3] or ""}', not errors)
bad = [r for r in results if r.startswith('FAIL')]
print(f'{len(results) - len(bad)}/{len(results)} passed')
sys.exit(1 if bad else 0)
