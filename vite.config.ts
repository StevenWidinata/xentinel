import { createHash } from 'node:crypto'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/**
 * Production-only HTML hardening:
 * - preloads the two Latin font files the first screen needs, so text paints in its real face sooner
 * - adds a Content-Security-Policy that allows only this site's own files, plus the one inline
 *   theme script by its hash (so the page never flashes the wrong theme), and network connections
 *   only to this site and, when rooms are on, to that one Supabase project (HTTPS and its websocket)
 */
function htmlHardening(connect: string[]): Plugin {
  return {
    name: 'xentinel-html-hardening',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const bundle = ctx.bundle ?? {}
        const assets = Object.keys(bundle)

        // Each lazily loaded page, with every chunk it pulls in (except the entry, already loading)
        const routeFiles: Record<string, string> = {
          '/games/': 'routes/GameDetail.tsx',
          '/games': 'routes/Library.tsx',
          '/play/': 'routes/Play.tsx',
          '/rooms': 'routes/Rooms.tsx',
          '/settings': 'routes/Settings.tsx',
        }
        const chunks = Object.values(bundle).filter((c) => c.type === 'chunk')
        const entry = chunks.find((c) => c.isEntry)?.fileName
        const deps = (file: string, seen = new Set<string>()): string[] => {
          const c = chunks.find((x) => x.fileName === file)
          if (!c || seen.has(file) || file === entry) return []
          seen.add(file)
          return [file, ...c.imports.flatMap((i) => deps(i, seen))]
        }
        const routeMap: Record<string, string[]> = {}
        for (const [prefix, src] of Object.entries(routeFiles)) {
          const chunk = chunks.find((c) => c.facadeModuleId?.replace(/\\/g, '/').endsWith(`src/${src}`))
          if (!chunk) continue
          const js = deps(chunk.fileName)
          // Page styles too, as stylesheets Vite's own loader will then recognise and skip
          const css = js.flatMap((f) => [...(chunks.find((x) => x.fileName === f)?.viteMetadata?.importedCss ?? [])])
          routeMap[prefix] = [...js, ...new Set(css)]
        }
        // Starts fetching the opened page's code alongside the entry, instead of after it
        const preloadScript = `<script>(function(){var m=${JSON.stringify(routeMap)},p=location.pathname,k=Object.keys(m).filter(function(x){return x.slice(-1)==='/'?p.indexOf(x)===0&&p.length>x.length:p===x||p===x+'/'})[0];if(!k)return;m[k].forEach(function(f){var l=document.createElement('link');l.rel=f.slice(-4)==='.css'?'stylesheet':'modulepreload';l.href='/'+f;document.head.appendChild(l)})})()</script>`
        html = html.replace('</head>', `  ${preloadScript}\n  </head>`)
        const fonts = [/figtree-latin-wght-normal-[\w-]+\.woff2$/, /bricolage-grotesque-latin-wdth-normal-[\w-]+\.woff2$/]
          .map((re) => assets.find((a) => re.test(a)))
          .filter(Boolean)
          .map((href) => `<link rel="preload" href="/${href}" as="font" type="font/woff2" crossorigin>`)
          .join('\n    ')

        // Browsers read every line ending as \n, so a checkout with Windows ones must hash the same
        const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
          ([, body]) => `'sha256-${createHash('sha256').update(body.replace(/\r\n?/g, '\n')).digest('base64')}'`,
        )
        const csp = [
          "default-src 'self'",
          `script-src 'self' ${hashes.join(' ')}`,
          "style-src 'self'",
          "img-src 'self' data:",
          "font-src 'self'",
          ["connect-src 'self'", ...connect].join(' '),
          "media-src 'self'",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
        ].join('; ')

        return html.replace(
          '<meta charset="UTF-8" />',
          `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />\n    ${fonts}`,
        )
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const connect: string[] = []
  if (env.VITE_SUPABASE_URL) {
    // Only an exact https://<ref>.supabase.co origin is allowed into the policy
    const url = new URL(env.VITE_SUPABASE_URL)
    if (url.protocol !== 'https:' || !/^[a-z0-9]+\.supabase\.co$/.test(url.hostname)) {
      throw new Error('VITE_SUPABASE_URL must look like https://<project-ref>.supabase.co')
    }
    connect.push(`https://${url.hostname}`, `wss://${url.hostname}`)
  }
  return {
    plugins: [react(), htmlHardening(connect)],
  }
})
