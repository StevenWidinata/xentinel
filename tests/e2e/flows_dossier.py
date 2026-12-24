"""Dossier, played for real: solo, and a room of two phones.

The test reads the file off the page while it is open, then answers every question from
what it read: all right, all wrong, by keys, or not in time. The parts can run side by
side: name one of them last. The room parts need a build with VITE_ROOMS_LOCAL=1 and no
Supabase keys, or with the keys and Supabase up.

    npx vite build && npx vite preview --port 4179
    python tests/e2e/flows_dossier.py http://localhost:4179 [folder for screenshots] [play|clock|phone|axe|room|roomclock]
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
shots = sys.argv[2] if len(sys.argv) > 2 else None
parts = sys.argv[3:] or ['play', 'clock', 'phone', 'axe', 'room', 'roomclock']
errors, results = [], []

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['dossier']));
"""


def check(name, cond):
    results.append(('PASS' if cond else 'FAIL') + '  ' + name)
    print(results[-1], flush=True)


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


def shot(pg, name):
    if shots:
        pg.screenshot(path=f'{shots}/ds-{name}.png', full_page=True)


def start(ctx, depth, extra=''):
    pg = open_page(ctx)
    pg.goto(f'{base}/play/dossier?depth={depth}{extra}')
    pg.locator('.btn-primary').first.click()
    pg.wait_for_selector('.ds-board[data-phase=study] .ds-table')
    return pg


def phase(pg):
    return pg.locator('.ds-board').get_attribute('data-phase')


def score(pg):
    return int(pg.locator('.score-value').first.inner_text())


def result(pg):
    return pg.locator('.ice-result').inner_text() if pg.locator('.ice-result').count() else ''


def read(pg):
    """The file: its kind, and one {column: value} per entry"""
    heads = pg.locator('.ds-table thead th').all_inner_texts()
    rows = pg.locator('.ds-table tbody tr').evaluate_all('rs => rs.map(r => [...r.children].map(c => c.innerText.trim()))')
    return [dict(zip(heads, r)) for r in rows]


# What a question names, and the column it asks for
WHICH = [
    (r'^Which ship arrived at (.+)\?$', 'Arrived', 'Ship'),
    (r'^Which ship was at berth (.+)\?$', 'Berth', 'Ship'),
    (r'^Which ship came from (.+)\?$', 'From', 'Ship'),
    (r'^Whose number is (.+)\?$', 'Phone', 'Name'),
    (r'^Who is the (.+)\?$', 'Job', 'Name'),
    (r'^Who lives in hut (.+)\?$', 'Hut', 'Name'),
    (r'^Which cargo fills (.+) crates\?$', 'Crates', 'Cargo'),
    (r'^Which cargo is in hold (.+)\?$', 'Hold', 'Cargo'),
    (r'^Which cargo is bound for (.+)\?$', 'Bound for', 'Cargo'),
]
WHAT = [
    (r'^When did (.+) arrive\?$', 'Arrived'),
    (r'^At which berth was (.+)\?$', 'Berth'),
    (r'^Where did (.+) come from\?$', 'From'),
    (r'^What is the phone number of (.+)\?$', 'Phone'),
    (r'^What job does (.+) do\?$', 'Job'),
    (r'^In which hut does (.+) live\?$', 'Hut'),
    (r'^How many crates hold (.+)\?$', 'Crates'),
    (r'^Which hold carries (.+)\?$', 'Hold'),
    (r'^Which port gets (.+)\?$', 'Bound for'),
]
ONE = [
    (r'^the ship that came in at (.+)$', 'Arrived'),
    (r'^the ship at berth (.+)$', 'Berth'),
    (r'^the ship from (.+)$', 'From'),
    (r'^the person on (.+)$', 'Phone'),
    (r'^the person in hut (.+)$', 'Hut'),
    (r'^the cargo in (.+) crates$', 'Crates'),
    (r'^the cargo in hold (.+)$', 'Hold'),
    (r'^the cargo for (.+)$', 'Bound for'),
]


def truth(rows, q):
    edges = {'Which ship arrived first?': ('Arrived', 'Ship', 0), 'Which ship arrived last?': ('Arrived', 'Ship', -1), 'Which cargo has the fewest crates?': ('Crates', 'Cargo', 0), 'Which cargo has the most crates?': ('Crates', 'Cargo', -1)}
    if q in edges:
        by, want, end = edges[q]
        return sorted(rows, key=lambda r: int(r[by].replace(':', '')))[end][want]
    for pattern, by, want in WHICH:
        if m := re.match(pattern, q):
            return next(r[want] for r in rows if r[by].lower() == m[1].lower())
    for pattern, want in WHAT:
        if m := re.match(pattern, q):
            who = m[1]
            for p2, by in ONE:
                if m2 := re.match(p2, who):
                    return next(r[want] for r in rows if r[by].lower() == m2[1].lower())
            who = re.sub('^the ', '', who).lower()
            by = 'Job' if 'Name' in rows[0] and not any(r['Name'].lower() == who for r in rows) else next(iter(rows[0]))
            return next(r[want] for r in rows if r[by].lower() == who)
    raise AssertionError('unknown question: ' + q)


def answer(pg, rows, k, right=True, keys=False):
    assert eventually(pg, lambda: f'Question {k + 1} of 6' == pg.locator('.ds-slip-n').inner_text(), 3000)
    pg.wait_for_timeout(280)
    want = truth(rows, pg.locator('.ds-q').inner_text())
    choices = pg.locator('.ds-choice-text').all_inner_texts()
    assert len(set(choices)) == 4 and want in choices, (want, choices)
    i = choices.index(want) if right else (choices.index(want) + 1) % 4
    if keys:
        pg.keyboard.press(str(i + 1))
    else:
        pg.locator('.ds-choice').nth(i).click()


def shut(pg):
    pg.get_by_role('button', name='Close the file').click()


with sync_playwright() as p:
    b = p.chromium.launch()

    def context(**kw):
        ctx = b.new_context(**{'viewport': {'width': 1280, 'height': 900}, 'locale': 'en-US', **kw})
        ctx.add_init_script(INIT)
        ctx.set_default_timeout(8000)
        return ctx

    if 'play' in parts:
        pg = open_page(context())
        pg.goto(base + '/play/dossier?depth=shallow')
        clock = pg.get_by_role('group', name='Seconds to study', exact=True)
        check('setup offers 30, 45 or 60 seconds, 45 by default', eventually(pg, lambda: clock.locator('input[type=radio]').count() == 3 and clock.locator('input[value="45"]').is_checked()))
        files = pg.get_by_role('group', name='Rounds', exact=True)
        check('1, 2 or 3 files, 2 by default', files.locator('input[type=radio]').count() == 3 and files.locator('input[value="2"]').is_checked())
        shot(pg, 'setup')
        pg.goto(base + '/play/dossier?depth=shallow&rounds=3')
        pg.locator('.btn-primary').first.click()
        pg.wait_for_selector('.ds-table')
        kinds = []
        rows = read(pg)
        check('shallow has 4 entries of a name and 2 facts', len(rows) == 4 and all(len(r) == 3 for r in rows))
        check('no questions while the file is open', pg.locator('.ds-choice').count() == 0)
        kinds.append(pg.locator('.ds-tab').inner_text())
        shot(pg, 'study')
        shut(pg)
        check('closing the file early takes it away and asks', eventually(pg, lambda: phase(pg) == 'ask') and pg.locator('.ds-table').count() == 0)
        check('the question has the focus, ready to be read out', pg.evaluate("document.activeElement.className") == 'ds-q')
        shot(pg, 'ask')
        pg.wait_for_timeout(300)
        pg.locator('.ds-choice').first.dblclick()
        pg.wait_for_timeout(200)
        check('a double tap answers one question, not two', pg.locator('.ds-slip-n').inner_text() == 'Question 2 of 6')
        for k in range(1, 6):
            answer(pg, rows, k)
        check('the file comes back after the last question', eventually(pg, lambda: phase(pg) == 'reveal') and read(pg)[0].keys() == rows[0].keys())
        first = pg.locator('.ds-answer').first.get_attribute('data-right') is not None
        check(f'quick right answers score 8 each ({result(pg)})', result(pg) == (f'6 of 6 right, +48' if first else '5 of 6 right, +40') and score(pg) == (48 if first else 40))
        pg.wait_for_timeout(400)
        pg.keyboard.press('Enter')

        # File 2: by keys, everything wrong
        check('Enter goes on to the next file', eventually(pg, lambda: phase(pg) == 'study'))
        before = score(pg)
        rows = read(pg)
        kinds.append(pg.locator('.ds-tab').inner_text())
        shut(pg)
        for k in range(6):
            answer(pg, rows, k, right=False, keys=True)
        check('wrong answers score nothing', eventually(pg, lambda: result(pg) == '0 of 6 right, +0') and score(pg) == before)
        check('every missed cell is marked on the page', pg.locator('.ds-cell[data-mark=missed]').count() >= 4 and pg.locator('.ds-cell[data-mark=right]').count() == 0)
        check('each answer is listed beside the right one', pg.locator('.ds-answer').count() == 6 and all(x.startswith('You said') and 'It was' in x for x in pg.locator('.ds-answer-a').all_inner_texts()))
        pg.wait_for_timeout(300)
        pg.click('.ice-reveal button')

        # File 3: by keys, everything right
        eventually(pg, lambda: phase(pg) == 'study')
        rows = read(pg)
        kinds.append(pg.locator('.ds-tab').inner_text())
        check(f'three files, three kinds {kinds}', len(set(kinds)) == 3)
        shut(pg)
        for k in range(6):
            answer(pg, rows, k, keys=True)
        check('keys 1 to 4 answer too', eventually(pg, lambda: result(pg) == '6 of 6 right, +48') and score(pg) == before + 48)
        check('right cells are marked on the page', pg.locator('.ds-cell[data-mark=right]').count() >= 4 and pg.locator('.ds-cell[data-mark=missed]').count() == 0)
        pg.wait_for_timeout(500)
        shot(pg, 'reveal')
        pg.click('.ice-reveal button')
        check('results show, with the setup', eventually(pg, lambda: pg.locator('#results-title').is_visible()) and '45 s to study' in pg.locator('.results-kicker').inner_text())

    if 'clock' in parts:
        pg = start(context(), 'deep', '&study=30&rounds=1')
        t0 = pg.evaluate('performance.now()')
        rows = read(pg)
        check('deep has 6 entries of a name and 3 facts', len(rows) == 6 and all(len(r) == 4 for r in rows))
        shot(pg, 'deep')
        pg.keyboard.press('p')
        check('pausing shuts the file', eventually(pg, lambda: pg.locator('.ds-closed').count() == 1 and pg.locator('.ds-table').count() == 0))
        pg.wait_for_timeout(3000)
        pg.click('button:has-text("Resume")')
        check('resuming opens the same file', eventually(pg, lambda: read(pg) == rows))
        check('the file shuts by itself when time is up', eventually(pg, lambda: phase(pg) == 'ask', 36000))
        took = (pg.evaluate('performance.now()') - t0) / 1000
        check(f'after 30 s, the pause not counted ({took:.1f} s with a 3 s pause)', 32.5 <= took <= 35)
        check('a question left alone moves on', eventually(pg, lambda: pg.locator('.ds-slip-n').inner_text() == 'Question 2 of 6', 17000))
        for k in range(1, 6):
            answer(pg, rows, k)
        check('the one that ran out says so', eventually(pg, lambda: pg.locator('.ds-answer-a').first.inner_text().startswith('No answer. It was')) and result(pg) == '5 of 6 right, +40')
        shot(pg, 'deep-reveal')

    if 'phone' in parts:
        for w in (390, 320):
            for lang in ('en-US', 'id-ID'):
                pg = start(context(viewport={'width': w, 'height': 844}, is_mobile=True, has_touch=True, locale=lang), 'deep')
                pg.wait_for_timeout(400)
                fits = 'document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".ds-paper")].every(e => e.scrollWidth <= e.clientWidth)'
                check(f'{w} {lang}: the whole file fits the width', pg.evaluate(fits))
                box, bar = pg.locator('.ds-folder').bounding_box(), pg.locator('.ds-bar').bounding_box()
                check(f'{w} {lang}: file and button in view ({bar["y"] + bar["height"]:.0f} of 844)', box['y'] >= 0 and bar['y'] + bar['height'] <= 844)
                shot(pg, f'phone-{w}-{lang}')
                pg.evaluate('scrollTo(0, 400)')
                pg.locator('.ds-bar button').click()
                pg.wait_for_selector('.ds-choice')
                pg.wait_for_timeout(700)
                top, last = pg.locator('.ds-folder').bounding_box(), pg.locator('.ds-choice').last.bounding_box()
                check(f'{w} {lang}: the question and its choices are in view', top['y'] >= 0 and last['y'] + last['height'] <= 844 and last['height'] >= 44 and pg.evaluate(fits))
                shot(pg, f'phone-{w}-{lang}-ask')
                for _ in range(6):
                    pg.locator('.ds-choice').first.tap()
                    pg.wait_for_timeout(300)
                check(f'{w} {lang}: the marked file fits too', phase(pg) == 'reveal' and pg.evaluate(fits))
                shot(pg, f'phone-{w}-{lang}-reveal')

    if 'axe' in parts:
        for scheme in ('ice', 'deep'):
            ctx = context(bypass_csp=True)
            ctx.add_init_script("localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false, theme: '%s' }, version: 1 }))" % scheme)
            pg = start(ctx, 'mid')
            check(f'the {scheme} theme is on', pg.evaluate("document.documentElement.dataset.theme") == scheme)
            pg.add_script_tag(path='node_modules/axe-core/axe.min.js')
            run = "axe.run().then(r => r.violations.map(v => v.id + ': ' + v.nodes[0].target))"
            pg.wait_for_timeout(400)
            bad = pg.evaluate(run)
            rows = read(pg)
            shut(pg)
            pg.wait_for_timeout(400)
            bad += pg.evaluate(run)
            for k in range(6):
                answer(pg, rows, k, right=k % 2 == 0)
            pg.wait_for_timeout(500)
            bad += pg.evaluate(run)
            check(f'no accessibility violations, {scheme} {bad or ""}', not bad and phase(pg) == 'reveal')
            shot(pg, f'reveal-{scheme}')

    def open_room(files):
        ctx = context(bypass_csp=True)
        host = open_page(ctx)
        host.goto(base + '/rooms?game=dossier')
        host.get_by_role('group', name='Depth', exact=True).locator('label', has_text='Mid').click()
        host.fill('#create-name', 'Ana')
        host.click('button:has-text("Open room")')
        host.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
        code = re.search(r'room=([A-Z0-9]{6})', host.url).group(1)
        host.get_by_role('group', name='Seconds to study', exact=True).locator('label', has_text='30').click()
        host.get_by_role('group', name='Rounds', exact=True).locator('label', has_text=files).click()
        guest = open_page(ctx)
        guest.goto(f'{base}/rooms?join={code}')
        guest.fill('#join-name', 'Budi')
        guest.click('button:has-text("Join room")')
        guest.wait_for_selector('[data-room-phase="lobby"]', timeout=10000)
        check('guest sees the setup', eventually(guest, lambda: '30 s to study' in guest.locator('.lobby-game').inner_text()))
        guest.set_viewport_size({'width': 390, 'height': 844})
        guest.evaluate('scrollTo(0, document.body.scrollHeight)')
        host.wait_for_selector('button:has-text("Start game"):enabled')
        host.click('button:has-text("Start game")')
        for pg in (host, guest):
            pg.wait_for_selector('.ds-board[data-phase=study] .ds-table', timeout=20000)
        return host, guest

    def points(pg, who):
        return int(pg.locator('.room-scores .seat', has_text=who).locator('.seat-score').inner_text().split()[0])

    pip = lambda pg: pg.locator('.room-pip .speech-line').first.text_content() or ''
    status = lambda pg: pg.locator('.ds-slip-status').inner_text()

    if 'room' in parts:
        host, guest = open_room('2')
        rows = read(host)
        check('both phones open the same file', read(guest) == rows and len(rows) == 5)
        check('no buzzer where everyone answers', host.locator('.buzzer').count() + guest.locator('.buzzer').count() == 0)
        guest.wait_for_timeout(500)
        shot(guest, 'room-phone')
        guest.get_by_role('button', name='Ready', exact=True).click()
        check('one ready phone waits, its file still open', eventually(host, lambda: '1 of 2 ready' in host.locator('.ds-bar').inner_text()) and phase(guest) == 'study' and guest.locator('.ds-table').count() == 1 and 'You are ready' in guest.locator('.ds-bar').inner_text())
        host.get_by_role('button', name='Ready', exact=True).click()
        check('everyone ready shuts it on both phones', eventually(guest, lambda: phase(guest) == 'ask') and eventually(host, lambda: phase(host) == 'ask'))
        check('both phones get the same question and choices', guest.locator('.ds-q').inner_text() == host.locator('.ds-q').inner_text() and guest.locator('.ds-choice-text').all_inner_texts() == host.locator('.ds-choice-text').all_inner_texts())
        guest.wait_for_timeout(400)
        last = guest.locator('.ds-slip-status').bounding_box()
        check('on a phone the question and choices are in view', guest.locator('.ds-folder').bounding_box()['y'] >= 0 and last['y'] + last['height'] <= 844)
        for k in range(6):
            answer(guest, rows, k, right=False)
            if k == 0:
                check('an answer locks in and waits', eventually(guest, lambda: 'Answer in. Waiting for the others' in status(guest) and '1 of 2 answered' in status(guest)) and guest.locator('.ds-choice[data-picked]').count() == 1)
                check('nothing says yet whether it was right', guest.locator('.ds-answer, [data-mark]').count() == 0)
                shot(guest, 'room-phone-locked')
                guest.locator('.ds-choice').nth(3).click(force=True)
                guest.wait_for_timeout(150)
                check('and cannot be changed', guest.locator('.ds-choice[data-picked]').count() == 1 and guest.locator('.ds-slip-n').inner_text() == 'Question 1 of 6')
            answer(host, rows, k)
        check('the last answer brings the file back everywhere', eventually(guest, lambda: phase(guest) == 'reveal') and eventually(host, lambda: phase(host) == 'reveal'))
        # The checks above hold up question 1, so its bonus may be a point or two short
        won = points(guest, 'Ana')
        check(f'quick right answers score up to 8 each, wrong ones nothing ({won})', 45 <= won <= 48 and result(host) == f'6 of 6 right, +{won}' and result(guest) == '0 of 6 right, +0' and points(host, 'Budi') == 0)
        names = guest.locator('.ds-rank-name').all_inner_texts()
        check(f'ranked by points, your own row marked {names}', names == ['Ana', 'Budi (you)'] and guest.locator('.ds-rank[data-me] .ds-rank-name').inner_text() == 'Budi (you)')
        check('each phone marks its own answers', host.locator('[data-mark=missed]').count() == 0 and guest.locator('[data-mark=right]').count() == 0 and guest.locator('.ds-answer').count() == 6)
        check('Pip names who had it by heart', eventually(guest, lambda: 'Ana had the whole file by heart.' in pip(guest)))
        guest.wait_for_timeout(300)
        shot(host, 'room')
        shot(guest, 'room-phone-reveal')
        host.add_script_tag(path='node_modules/axe-core/axe.min.js')
        bad = host.evaluate("axe.run().then(r => r.violations.map(v => v.id + ': ' + v.nodes[0].target))")
        check(f'no accessibility violations in a room {bad or ""}', not bad)
        kind = host.locator('.ds-tab').inner_text()
        host.click('button:has-text("Next file")')
        check('the next file opens on every phone, of another kind', eventually(guest, lambda: phase(guest) == 'study' and '2 of 2' in guest.locator('.match-head').inner_text() and guest.locator('.ds-tab').inner_text() != kind) and eventually(host, lambda: read(host) == read(guest)))
        host.click('button:has-text("End game")')
        check('ending the game shows results everywhere', eventually(guest, lambda: guest.locator('[data-room-phase="results"]').count() == 1) and 'Ana' in guest.locator('#results-title').inner_text())

    if 'roomclock' in parts:
        host, guest = open_room('1')
        rows = read(guest)
        guest.get_by_role('button', name='Ready', exact=True).click()
        check('without everyone ready, the clock shuts the file', eventually(guest, lambda: phase(guest) == 'ask', 33000) and eventually(host, lambda: phase(host) == 'ask'))
        answer(guest, rows, 0)
        check('a question waits for its clock when someone has not answered', guest.locator('.ds-slip-n').inner_text() == 'Question 1 of 6')
        check('then moves on without them', eventually(guest, lambda: guest.locator('.ds-slip-n').inner_text() == 'Question 2 of 6', 18000))
        host.close()
        check('the guest takes over when the host leaves', eventually(guest, lambda: guest.locator('button:has-text("End game")').count() == 1, 20000))
        for k in range(1, 6):
            now = int(guest.locator('.ds-slip-n').inner_text().split()[1]) - 1 if phase(guest) == 'ask' else 6
            if now > k:
                continue
            answer(guest, rows, k)
        check('and the match still finishes and scores', eventually(guest, lambda: phase(guest) == 'reveal', 20000) and points(guest, 'Budi') >= 32)
        check('someone who never answered ranks last', guest.locator('.ds-rank').last.locator('.ds-rank-how').inner_text() == 'No answers')

    b.close()

print()
print('console errors:', errors or 'none')
fails = [r for r in results if r.startswith('FAIL')]
print(f'{len(results) - len(fails)}/{len(results)} passed')
sys.exit(1 if fails or errors else 0)
