import { useMemo } from 'react'
import { encode } from 'uqr'

/**
 * A QR code drawn from the encoder's grid as one SVG path, so no generated markup is
 * ever injected into the page. Dark ink on ice, with the quiet zone scanners need.
 */
export function QrCode({ value, label, size = 168 }: { value: string; label: string; size?: number }) {
  const { path, n } = useMemo(() => {
    const qr = encode(value, { ecc: 'M', border: 2 })
    let d = ''
    qr.data.forEach((row, y) => {
      let x = 0
      while (x < row.length) {
        if (!row[x]) {
          x++
          continue
        }
        const start = x
        while (x < row.length && row[x]) x++
        d += `M${start} ${y}h${x - start}v1h${start - x}z`
      }
    })
    return { path: d, n: qr.size }
  }, [value])

  return (
    <svg className="qr" viewBox={`0 0 ${n} ${n}`} width={size} height={size} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={n} height={n} fill="#fff" />
      <path d={path} fill="#0a1d24" />
    </svg>
  )
}
