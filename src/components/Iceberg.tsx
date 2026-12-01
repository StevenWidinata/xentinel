import { useId } from 'react'

/**
 * The home iceberg. viewBox 600 x 900, the waterline sits at y = 260,
 * so a little under a third shows above water and the rest fades into the deep.
 * Lit by the low sun from the left: warm on the faces that look at it, cyan in the shade.
 */
export function Iceberg() {
  const uid = useId().replace(/:/g, '')
  const fade = `berg-fade-${uid}`
  const mask = `berg-mask-${uid}`

  return (
    <svg className="iceberg" viewBox="0 0 600 900" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.2" stopColor="#fff" />
          <stop offset="0.86" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="260" width="600" height="640">
          <rect x="0" y="260" width="600" height="640" fill={`url(#${fade})`} />
        </mask>
      </defs>

      {/* Under the water */}
      <g mask={`url(#${mask})`} className="iceberg-under">
        <path d="M120 260 60 360l120 60 50-160Z" fill="#9fd8df" fillOpacity=".55" />
        <path d="m230 260-50 160 140 50 40-210Z" fill="#86ccd6" fillOpacity=".5" />
        <path d="m360 260-40 210 160-50 20-160Z" fill="#5fb0bf" fillOpacity=".5" />
        <path d="m500 260-20 160 90 30-50-150Z" fill="#4a9cad" fillOpacity=".5" />
        <path d="m60 360-30 160 170 80-20-180Z" fill="#5fb0bf" fillOpacity=".45" />
        <path d="m180 420 20 180 160 40-40-170Z" fill="#4ea0b1" fillOpacity=".45" />
        <path d="m320 470 40 170h180l30-190-90-30Z" fill="#3d8c9e" fillOpacity=".45" />
        <path d="m30 520 50 180 170 60-50-160Z" fill="#3d8c9e" fillOpacity=".4" />
        <path d="m200 600 50 160 200 40 90-160H360Z" fill="#2e7a8c" fillOpacity=".4" />
        <path d="m80 700 120 160 130 30 120-90-200-40Z" fill="#226676" fillOpacity=".4" />
        <path d="M118 266h384" stroke="#e8f6f6" strokeOpacity=".5" strokeWidth="3" />
      </g>

      {/* Above the water */}
      <g className="iceberg-top">
        <path d="m120 260 30-90 60-50 40 26-20 114Z" fill="var(--ice-sun)" />
        <path d="m210 120 90-16 80 4-40 32-90 6Z" fill="var(--ice-hi)" />
        <path d="m250 146 90-6 20 120H230Z" fill="#e3f2f3" />
        <path d="m340 140 40-32 50 42 40 50 30 60H360Z" fill="var(--ice-low)" />
        <path d="m380 108 50 42-34 10-56-20Z" fill="#b3dde3" />
        <path d="m150 170 22 18-12 72h-40Z" fill="#f3e3cc" />
        <path d="m262 168 8 44m70-40 12 52m-180 2 20-34" stroke="#fff" strokeOpacity=".6" strokeWidth="2" strokeLinecap="round" />
        {/* Low sun catching the edges that face it */}
        <path d="M121 258 150 170l60-50 90-16" fill="none" stroke="var(--sun)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" opacity=".9" />
        {/* The shaded side picks up the cold water's colour along its base */}
        <path d="M360 258h138l-14-28-60-6Z" fill="#6fbac6" opacity=".5" />
      </g>
    </svg>
  )
}
