import type { TextData } from '../doc/types'
import { fieldKey, type Roster } from './roster'

// Race numbers: type layers with outlines, a slant, a width and a shadow. They are set again from
// the type after every change, and can take each car's number from the roster's number column.

export type NumberStyleId = 'plain' | 'outline' | 'double' | 'triple'

export const NUMBER_STYLES: { id: NumberStyleId; label: string }[] = [
  { id: 'plain', label: 'Plain' },
  { id: 'outline', label: 'One Outline' },
  { id: 'double', label: 'Two Outlines' },
  { id: 'triple', label: 'Three Outlines, Shadow' }
]

/** Roster columns read as the car's number. */
export const NUMBER_KEYS = ['number', 'no', 'num', 'car_number', 'car_no', 'car']

/** The roster's number field as a token ("{Number}"), or "{number}" when there is no roster. */
export function numberToken(roster: Roster | undefined): string {
  const col = roster?.columns.find((c) => NUMBER_KEYS.includes(fieldKey(c)))
  return `{${col ?? 'number'}}`
}

/** A new number's type in a preset style: the fill in `fg`, outlines alternating `bg` and `fg`. */
export function numberData(style: NumberStyleId, font: string, size: number, fg: string, bg: string, text: string): TextData {
  const t: TextData = { text, font, size, bold: false, italic: false, color: fg, align: 'center', letterSpacing: 0, number: true }
  const w = Math.max(1, Math.round(size * 0.035))
  if (style === 'outline') t.outlines = [{ color: bg, width: Math.max(1, Math.round(size * 0.045)) }]
  if (style === 'double') t.outlines = [{ color: bg, width: w }, { color: fg, width: w }]
  if (style === 'triple') {
    t.outlines = [{ color: bg, width: w }, { color: fg, width: w }, { color: bg, width: w }]
    t.shadow = { color: '#000000', x: Math.round(size * 0.03), y: Math.round(size * 0.03) }
  }
  return t
}
