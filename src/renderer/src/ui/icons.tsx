import type { ReactElement } from 'react'

const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }

function svg(children: ReactElement | ReactElement[]): ReactElement {
  return (
    <svg viewBox="0 0 24 24" {...P}>
      {children}
    </svg>
  )
}

export const Icons = {
  eye: svg([<path key="a" d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" />, <circle key="b" cx="12" cy="12" r="2.8" />]),
  eyeOff: svg(<path d="M4 4l16 16" strokeOpacity="0.35" />),
  folder: svg(<path d="M3 7.5V18a1 1 0 001 1h16a1 1 0 001-1V9a1 1 0 00-1-1h-8l-2-2.5H4a1 1 0 00-1 1z" />),
  adjust: svg([<circle key="a" cx="12" cy="12" r="8" />, <path key="b" d="M12 4a8 8 0 010 16z" fill="currentColor" />]),
  back: svg(<path d="M15 5l-7 7 7 7" />),
  plus: svg(<path d="M12 5v14M5 12h14" />),
  trash: svg([<path key="a" d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13" />]),
  download: svg([<path key="a" d="M12 4v11M7.5 10.5L12 15l4.5-4.5" />, <path key="b" d="M5 19.5h14" />]),
  dup: svg([<rect key="a" x="8" y="8" width="12" height="12" rx="1" />, <path key="b" d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3" />]),
  mask: svg([<rect key="a" x="3.5" y="4.5" width="17" height="15" rx="1" />, <circle key="b" cx="12" cy="12" r="4.5" />]),
  lock: svg([<rect key="a" x="6" y="11" width="12" height="9" rx="1" />, <path key="b" d="M8.5 11V8a3.5 3.5 0 017 0v3" />]),
  fx: svg(<path d="M10 19c1.5-5 2-10 4.5-13M8 10h7M15 13l4 5M19 13l-4 5" />),
  alphaLock: svg([<rect key="a" x="4" y="4" width="16" height="16" rx="1" strokeDasharray="2.5 2" />, <path key="b" d="M9.5 13v-2a2.5 2.5 0 015 0v2" />, <rect key="c" x="8.5" y="13" width="7" height="5" rx="0.6" />]),
  history: svg([<path key="a" d="M4 12a8 8 0 102.3-5.6L4 8.5" />, <path key="b" d="M4 4v4.5h4.5M12 8v4.5l3 2" />]),
  newFolder: svg([<path key="a" d="M3 7.5V18a1 1 0 001 1h16a1 1 0 001-1V9a1 1 0 00-1-1h-8l-2-2.5H4a1 1 0 00-1 1z" />, <path key="b" d="M12 11v5M9.5 13.5h5" />])
}
