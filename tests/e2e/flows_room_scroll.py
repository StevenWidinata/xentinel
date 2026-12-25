"""Every room game starts in view: a phone left scrolled down in the lobby sees the top of
the board when the match starts.

Needs a build with VITE_ROOMS_LOCAL=1 and no Supabase keys, or with keys and Supabase up.

    python tests/e2e/flows_room_scroll.py http://localhost:4179 [slug ...]
"""
import re
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1]
ALL = ['iceberg-sum', 'buzz-rush', 'card-current', 'cipher-sums', 'flicker-field', 'fold-lines', 'spin-floe',
       'target-tide', 'sum-lattice', 'star-trace', 'hidden-floes', 'glint-grid', 'three-views', 'snapshot', 'ghost-maze', 'shard-rush', 'dossier', 'star-siege', 'echo-count', 'vault-run', 'floe-gambit', 'long-swim']
slugs = sys.argv[2:] or ALL
INIT = "localStorage.setItem('xentinel-settings', JSON.stringify({ state: { muted: true }, version: 1 }))"
fails = 0

with sync_playwright() as p:
    b = p.chromium.launch()
    for slug in slugs:
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, locale='en-US')
        ctx.add_init_script(INIT)
        ctx.set_default_timeout(12000)
        host = ctx.new_page()
        host.goto(f'{base}/rooms?game={slug}')
        host.fill('#create-name', 'Ana')
        host.click('button:has-text("Open room")')
        host.wait_for_selector('[data-room-phase=lobby]')
        code = re.search(r'room=(\w{6})', host.url).group(1)
        # Star Siege needs three; everything else starts with two
        for name in ['Budi', 'Cita'] if slug == 'star-siege' else ['Budi']:
            guest = ctx.new_page()
            guest.goto(f'{base}/rooms?join={code}')
            guest.fill('#join-name', name)
            guest.click('button:has-text("Join room")')
            guest.wait_for_selector('[data-room-phase=lobby]')
        host.wait_for_selector('button:has-text("Start game"):enabled')
        guest.evaluate('scrollTo(0, document.body.scrollHeight)')
        host.click('button:has-text("Start game")')
        guest.wait_for_selector('[data-room-phase=playing]')
        guest.wait_for_timeout(700)
        # The board is the first thing in the stage; the site header covers the top 64 px
        top = guest.evaluate("document.querySelector('.match-stage').firstElementChild.getBoundingClientRect().top")
        ok = 60 <= top <= 422
        fails += not ok
        print(('PASS' if ok else 'FAIL') + f'  {slug}: the board starts {top:.0f} px down the screen', flush=True)
        ctx.close()
    b.close()

print(f'{len(slugs) - fails}/{len(slugs)} passed')
sys.exit(1 if fails else 0)
