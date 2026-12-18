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
  move: svg([<path key="a" d="M12 3v18M3 12h18" />, <path key="b" d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />]),
  marquee: svg(<rect x="4" y="5" width="16" height="14" strokeDasharray="3 2.4" />),
  'ellipse-marquee': svg(<ellipse cx="12" cy="12" rx="8.5" ry="6.5" strokeDasharray="3 2.4" />),
  lasso: svg([<path key="a" d="M6.5 15.5C3.5 13 3.5 8.5 7 6s9.5-2.5 12 .5 1 8-4 9c-2.6.5-5 .2-6.5-.5" />, <path key="b" d="M8.5 15c-1.5 1-1.6 2.8-.2 3.6 1.2.7 2.2-.2 1.6-1.4" />]),
  'poly-lasso': svg([<path key="a" d="M5 17L4 7l8-3 8 5-3 9-7-1" />, <path key="b" d="M10 17c-1.3.8-1.4 2.4-.2 3.1 1 .6 2-.2 1.4-1.3" />]),
  'magic-wand': svg([<path key="a" d="M4 20L15 9" />, <path key="b" d="M15 9l2-2M17 3v2.5M20.5 7H18M19.6 4.4l-1.7 1.7M13 4.4l1.2 1.2" />]),
  clone: svg([<path key="a" d="M9 21h6M10 21v-3h4v3M8.5 18h7l-.6-3.5H9.1z" />, <path key="b" d="M12 14.5V9" />, <circle key="c" cx="12" cy="6" r="3" />]),
  brush: svg([<path key="a" d="M14.5 4.5l5 5L11 18l-5-5z" />, <path key="b" d="M6 13c-2 0-3 1.5-3 3.5S2 20 2 20s3.5.5 5.5-1.5S8 15 6 13z" />]),
  eraser: svg([<path key="a" d="M4 15l9-9 7 7-6 6H8z" />, <path key="b" d="M9 10l6 6M8 19h12" />]),
  fill: svg([<path key="a" d="M5 11l7-7 7 7-7 7z" />, <path key="b" d="M19 14s2 2.4 2 3.8a2 2 0 01-4 0c0-1.4 2-3.8 2-3.8z" />]),
  gradient: svg([<rect key="a" x="3.5" y="5" width="17" height="14" />, <path key="b" d="M7 5v14M10.5 5v14M14 5v14" strokeOpacity="0.5" />]),
  rect: svg(<rect x="4" y="6" width="16" height="12" rx="1" />),
  ellipse: svg(<ellipse cx="12" cy="12" rx="8.5" ry="6.5" />),
  line: svg(<path d="M5 19L19 5" />),
  pen: svg([<path key="a" d="M12 3l5 8-5 10-5-10z" />, <path key="b" d="M12 13v8" />, <circle key="c" cx="12" cy="12" r="1.4" />]),
  text: svg([<path key="a" d="M5 6V4h14v2M12 4v16M9 20h6" />]),
  number: svg(<path d="M10 4L8 20M16 4l-2 16M5 9h15M4 15h15" />),
  eyedropper: svg([<path key="a" d="M14 6l4 4M4 20l2-1 9-9-4-4-9 9z" />, <path key="b" d="M15.5 4.5a2.1 2.1 0 013 3L17 9l-2-2z" />]),
  hand: svg(<path d="M8 13V6.5a1.5 1.5 0 013 0V12m0-6.5a1.5 1.5 0 013 0V12m0-5a1.5 1.5 0 013 0v6.5c0 4-2.5 7-6 7-3 0-4.5-1.5-6-4l-1.6-2.8a1.4 1.4 0 012.3-1.6L8 13" />),
  zoom: svg([<circle key="a" cx="10.5" cy="10.5" r="6" />, <path key="b" d="M15 15l5 5M8 10.5h5M10.5 8v5" />]),
  crop: svg(<path d="M7 3v14h14M3 7h14v14" />),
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
