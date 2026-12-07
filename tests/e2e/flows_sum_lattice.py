"""Sum Lattice, played for real: solo and one shared device.

The test reads the totals and the placed digits off the board, finds every grid that
solves it by trying each order of 1 to 9, and types or taps the digits in like a player.

    npm run build && npx vite preview --port 4179
    python tests/e2e/flows_sum_lattice.py http://localhost:4179
"""
import sys
from itertools import permutations
from playwright.sync_api import sync_playwright

base = sys.argv[1]
errors, results = [], []

INIT = """
localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true, countdown: false }, version: 1 }));
localStorage.setItem('xentinel-seen-howto', JSON.stringify(['sum-lattice']));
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


def board(pg):
    rows = [int(x) for x in pg.locator('.lat-total[data-side=row] > span[aria-hidden]').all_inner_texts()]
    cols = [int(x) for x in pg.locator('.lat-total[data-side=col] > span[aria-hidden]').all_inner_texts()]
    givens = pg.evaluate("""() => Object.fromEntries([...document.querySelectorAll('.lat-cell')]
        .map((b, i) => [i, b]).filter(([, b]) => b.dataset.given !== undefined).map(([i, b]) => [i, Number(b.textContent)]))""")
    return rows, cols, {int(k): v for k, v in givens.items()}


def solutions(rows, cols, givens):
    out = []
    for g in permutations(range(1, 10)):
        if any(g[c] != d for c, d in givens.items()):
            continue
        if all(sum(g[r * 3:r * 3 + 3]) == rows[r] for r in range(3)) and all(sum(g[c::3]) == cols[c] for c in range(3)):
            out.append(list(g))
    return out


def fill(pg, grid, givens, upto=9):
    """Clicks each open square and types its digit, the first `upto` of them"""
    open_cells = [c for c in range(9) if c not in givens][:upto]
    for c in open_cells:
        pg.locator('.lat-cell').nth(c).click()
        pg.keyboard.press(str(grid[c]))


def score(pg, who=None):
    chip = pg.locator('.score-chip', has_text=who) if who else pg.locator('.score-chip').first
    return int(chip.locator('.score-value').inner_text())


def pip(pg):
    return pg.locator('.ice-host .speech-line').first.text_content() or ''


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, locale='en-US')
    ctx.add_init_script(INIT)
    ctx.set_default_timeout(8000)

    # ---------- Setup ----------
    pg = open_page(ctx)
    pg.goto(base + '/play/sum-lattice?mode=solo&depth=shallow')
    clock = pg.get_by_role('group', name='Seconds per round', exact=True)
    check('setup offers 60, 90, 120 or 180 seconds', eventually(pg, lambda: clock.locator('input[type=radio]').count() == 4))
    check('90 seconds by default', clock.locator('input[value="90"]').is_checked())
    clock.locator('label', has_text='60').click()
    check('the clock goes in the link', eventually(pg, lambda: 'time=60' in pg.url))
    pg.goto(base + '/play/sum-lattice?mode=solo&depth=shallow&rounds=3&time=60')
    pg.click('button:has-text("Start")')

    # ---------- Solo round 1: typing it in ----------
    pg.wait_for_selector('.lat-cell')
    rows, cols, givens = board(pg)
    check('shallow places three digits, one in every row and column', len(givens) == 3 and len({c // 3 for c in givens}) == 3 and len({c % 3 for c in givens}) == 3)
    check('the totals add up to 45 both ways', sum(rows) == 45 and sum(cols) == 45)
    ways = solutions(rows, cols, givens)
    check('the puzzle can be solved', len(ways) >= 1)
    check('placed digits cannot be picked', pg.locator('.lat-cell[data-given][aria-disabled=true]').count() == 3)
    check('the first open square starts lit', pg.locator('.lat-cell[aria-pressed=true]').count() == 1)
    check('Pip says how many to place', eventually(pg, lambda: '6 digits to place.' in pip(pg)))
    grid = ways[0]
    # Typing straight on: each digit moves to the next empty square
    open_cells = [c for c in range(9) if c not in givens]
    pg.locator('.lat-cell').nth(open_cells[0]).click()
    for c in open_cells[:-1]:
        pg.keyboard.press(str(grid[c]))
    check('typing moves on to the next empty square', pg.locator('.lat-cell').nth(open_cells[-1]).get_attribute('aria-pressed') == 'true')
    check('placed digits sink on the sky', pg.locator('.lat-digit[data-used]').count() == 8)
    check('not solved with a square to go', pg.locator('.ice-result').count() == 0)
    pg.locator('.lat-digit', has_text=str(grid[open_cells[-1]])).click()
    check('the last digit solves it at once', eventually(pg, lambda: pg.locator('.ice-result[data-kind=right]').count() == 1))
    check('and scores 10', score(pg) == 10)
    check('the result says so', 'You: every total hit, +10' in pg.locator('.ice-result').inner_text())
    check('every total catches the sun', pg.locator('.lat-total[data-state=ok]').count() == 6)
    check('Pip cheers', eventually(pg, lambda: 'Every total hit.' in pip(pg)))
    pg.wait_for_timeout(300)
    pg.keyboard.press('Enter')

    # ---------- Solo round 2: lines going wrong, clearing, start over, pause ----------
    pg.wait_for_selector('.lat-cell')
    rows, cols, givens = board(pg)
    ways = solutions(rows, cols, givens)
    # Fill a row off its total: the row's open squares with the biggest digits left
    r = next(r for r in range(3) if any(r * 3 + c not in givens for c in range(3)))
    cells = [r * 3 + c for c in range(3) if r * 3 + c not in givens]
    free = sorted((d for d in range(1, 10) if d not in givens.values()), reverse=True)
    for c, d in zip(cells, free):
        pg.locator('.lat-cell').nth(c).click()
        pg.keyboard.press(str(d))
    made = sum(free[:len(cells)]) + sum(givens.get(r * 3 + c, 0) for c in range(3))
    if made != rows[r]:
        check('a full row off its total turns red', pg.locator('.lat-total[data-side=row]').nth(r).get_attribute('data-state') == 'off')
        check('and Pip points at it', eventually(pg, lambda: f'Row {r + 1} makes {made}. It wants {rows[r]}.' in pip(pg)))
    else:
        results.append('SKIP  the biggest digits happened to hit the row total')
    pg.locator('.lat-cell').nth(cells[0]).click()
    pg.keyboard.press('Backspace')
    check('Backspace clears the square', pg.locator('.lat-cell').nth(cells[0]).inner_text().strip() == '')
    pg.click('button:has-text("Start over")')
    check('start over keeps only the placed digits', pg.locator('.lat-cell[data-filled]').count() == 0 and pg.locator('.lat-cell[data-given]').count() == 3)
    pg.keyboard.press('p')
    check('pausing hides the grid', eventually(pg, lambda: pg.locator('.lat-cell').count() == 0 and pg.locator('.lat-hidden').count() == 1))
    pg.click('button:has-text("Resume")')
    check('resuming shows it again', eventually(pg, lambda: pg.locator('.lat-cell').count() == 9))
    # A different grid from the one the puzzle was dealt from still counts, when there is one
    fill(pg, ways[-1], givens)
    check('any grid that hits every total counts', eventually(pg, lambda: score(pg) == 20))
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')

    # ---------- Solo round 3: the clock runs out ----------
    pg.wait_for_selector('.lat-cell')
    rows, cols, givens = board(pg)
    fill(pg, solutions(rows, cols, givens)[0], givens, upto=2)
    check('time with the grid unsolved scores nothing', eventually(pg, lambda: 'Time. No points' in pg.locator('.ice-result').inner_text(), 64000))
    check('and shows one way to fill it', pg.locator('.lat-small[data-tone=way] .lat-small-grid span').count() == 9)
    check('the grid as it was left stays on the sea', pg.locator('.lat-cell[data-filled]').count() == 2)
    check('score stays', score(pg) == 20)
    pg.wait_for_timeout(300)
    pg.click('.ice-reveal button')
    check('results show', eventually(pg, lambda: pg.locator('#results-title').is_visible()))
    check('results name the clock', '60 s per round' in pg.locator('.results-kicker').inner_text())
    best = pg.evaluate("JSON.parse(localStorage.getItem('xentinel-scores')).state.best")
    check('best is kept per clock', 'sum-lattice/3/60' in best)

    # ---------- One device, two players ----------
    pg.goto(base + '/play/sum-lattice?mode=device&depth=mid&rounds=3')
    pg.click('button:has-text("Start")')
    pg.wait_for_selector('.lat-cell')
    rows, cols, givens = board(pg)
    check('mid places one digit', len(givens) == 1)
    ways = solutions(rows, cols, givens)
    check('nobody can fill squares before buzzing', pg.locator('.lat-cell[tabindex="0"]').count() == 0)
    check('buzzers are open', eventually(pg, lambda: pg.get_by_role('button', name='Buzz for Player 2').count() == 1))
    pg.keyboard.press('l')
    check('a key buzzes', eventually(pg, lambda: pg.locator('.lat-for').inner_text() == 'Player 2, fill it in'))
    fill(pg, ways[0], givens, upto=3)
    pg.click('button:has-text("Pass")')
    check('passing is a miss', eventually(pg, lambda: pg.locator('.score-chip[data-locked]', has_text='Player 2').count() == 1))
    check('Pip asks for someone else', eventually(pg, lambda: 'Anyone else?' in pip(pg)))
    check('the grid goes back to how it was dealt', pg.locator('.lat-cell[data-filled]').count() == 0)
    pg.get_by_role('button', name='Buzz for Player 1').click()
    check('tapping a name buzzes too', eventually(pg, lambda: pg.locator('.lat-for').inner_text() == 'Player 1, fill it in'))
    check('every buzz starts from the dealt grid', pg.locator('.lat-cell[data-filled]').count() == 0)
    fill(pg, ways[0], givens)
    check('a solved grid wins the round', eventually(pg, lambda: 'Player 1: every total hit, +10' in pg.locator('.ice-result').inner_text()))
    check('only that player scores', eventually(pg, lambda: score(pg, 'Player 1') == 10) and score(pg, 'Player 2') == 0)
    pg.wait_for_timeout(300)
    eventually(pg, lambda: pg.evaluate("document.activeElement?.closest('.ice-reveal') != null"))
    pg.keyboard.press('Enter')
    check('Enter moves to the next round', eventually(pg, lambda: pg.locator('.ice-reveal').count() == 0))

    # Round 2: both pass, nobody has it
    pg.wait_for_selector('.lat-cell')
    for key, who in (('a', 'Player 1'), ('l', 'Player 2')):
        eventually(pg, lambda: pg.get_by_role('button', name=f'Buzz for {who}').count() == 1)
        pg.keyboard.press(key)
        eventually(pg, lambda: pg.locator('.lat-for').count() == 1)
        pg.click('button:has-text("Pass")')
    check('with everyone out, nobody filled it in', eventually(pg, lambda: 'Nobody filled it in' in pg.locator('.ice-result').inner_text()))
    check('and one way is shown', pg.locator('.lat-small[data-tone=way]').count() == 1)

    # ---------- Phone ----------
    phone = b.new_context(viewport={'width': 390, 'height': 844}, locale='en-US', has_touch=True)
    phone.add_init_script(INIT)
    mob = open_page(phone)
    mob.goto(base + '/play/sum-lattice?mode=solo&depth=deep&rounds=3')
    mob.click('button:has-text("Start")')
    mob.wait_for_selector('.lat-cell')
    rows, cols, givens = board(mob)
    check('deep places nothing', givens == {})
    check('deep leaves few ways in', 1 <= len(solutions(rows, cols, givens)) <= 6)
    fits = mob.evaluate("""() => { const s = document.querySelector('.lat-sea').getBoundingClientRect();
        return [...document.querySelectorAll('.lat-digit, .lat-cell, .lat-total')].every(e => { const r = e.getBoundingClientRect(); return r.left >= s.left && r.right <= s.right }) }""")
    check('the tray, grid and totals fit a phone', fits)
    check('nothing runs off the page', mob.evaluate('document.documentElement.scrollWidth <= innerWidth'))
    grid = solutions(rows, cols, givens)[0]
    mob.locator('.lat-cell').nth(0).tap()
    for c in range(9):
        mob.locator('.lat-digit', has_text=str(grid[c])).tap()
    check('tapping digits on the sky solves it', eventually(mob, lambda: mob.locator('.ice-result[data-kind=right]').count() == 1))

    b.close()

print()
fails = [r for r in results if r.startswith('FAIL')]
print(f'{len(results) - len(fails)} passed, {len(fails)} failed')
if errors:
    print('Console errors:')
    for e in errors:
        print('  ', e)
sys.exit(1 if fails or errors else 0)
