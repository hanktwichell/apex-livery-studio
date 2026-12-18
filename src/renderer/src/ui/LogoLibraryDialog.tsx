import { useEffect, useMemo, useState } from 'react'
import { editor } from '../editor/Editor'
import { paintSwatches } from '../editor/carPaints'
import { CAR_PAINTS } from '../editor/carPaintList'
import { BRANDS, brandSwatches, colorTitle } from '../editor/brandColors'
import { findCompanies, libraryCompanies, looseGroups, type LibraryCompany } from '../editor/logoLibrary'
import type { SwatchGroup } from '../editor/swatches'
import { sourceFromFile } from '../io/sourceFile'
import { createCanvas } from '../doc/document'
import type { LibraryLogo } from '../../../shared/ipc'
import { Modal, closeDialog } from './DialogsExtra'
import { useEditor } from './useEditor'

// The logo and palette library: saved logos sorted by company, with each company's logo
// variants, its saved palettes and its built-in brand colors.

const MIME: Record<string, string> = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' }
const thumbs = new Map<string, Promise<string | null>>()

/** A small picture of a saved logo, made once per file version. */
function thumbUrl(logo: LibraryLogo): Promise<string | null> {
  const key = `${logo.path}|${logo.mtime}|${logo.size}`
  let p = thumbs.get(key)
  if (!p) {
    p = (async () => {
      try {
        const f = await window.api.readFile(logo.path)
        if (MIME[logo.ext]) return URL.createObjectURL(new Blob([f.data as BlobPart], { type: MIME[logo.ext] }))
        const src = await sourceFromFile(`${logo.variant}.${logo.ext}`, f.data, { pdf: { long: () => 256 } })
        const k = Math.min(1, 256 / Math.max(src.width, src.height))
        const c = createCanvas(Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k)))
        c.getContext('2d')!.drawImage(src.image, 0, 0, c.width, c.height)
        return c.toDataURL('image/png')
      } catch {
        return null
      }
    })()
    thumbs.set(key, p)
  }
  return p
}

function LogoThumb({ logo }: { logo: LibraryLogo }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    void thumbUrl(logo).then((u) => live && setUrl(u))
    return () => {
      live = false
    }
  }, [logo.path, logo.mtime, logo.size])
  if (url === undefined) return <div className="logo-thumb-img muted small">...</div>
  if (url === null) return <div className="logo-thumb-img muted small">.{logo.ext}</div>
  return <img className="logo-thumb-img" src={url} alt={logo.variant} draggable={false} />
}

function Chips({ colors, title }: { colors: { hex: string; name?: string }[]; title?: (i: number) => string }) {
  return (
    <div className="brand-chips">
      {colors.map((c, i) => (
        <span
          key={`${i}${c.hex}`}
          className="brand-chip"
          style={{ background: c.hex }}
          title={title ? title(i) : c.name ? `${c.name}: ${c.hex.toUpperCase()}` : c.hex.toUpperCase()}
          onClick={(e) => editor.setColor(e.ctrlKey || e.metaKey ? 'bg' : 'fg', c.hex)}
        />
      ))}
    </div>
  )
}

export function LogoLibraryDialog() {
  useEditor()
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const logos = editor.logoLibrary
  const palettes = editor.swatchLibrary
  const companies = useMemo(() => libraryCompanies(logos ?? [], palettes, BRANDS, true), [logos, palettes])
  const saved = useMemo(() => companies.filter((c) => c.logos.length || c.palettes.length), [companies])
  // With nothing saved yet, the built-in brands are shown so there is somewhere to start.
  const showAll = all || !saved.length
  const list = useMemo(() => findCompanies(showAll ? companies : saved, query), [companies, saved, showAll, query])
  const loose = useMemo(() => looseGroups(palettes, companies), [palettes, companies])
  const sel = editor.libraryCompany
  const company = (sel && companies.find((c) => c.name.toLowerCase() === sel.toLowerCase())) || (sel ? { name: sel, logos: [], palettes: [] } : null)
  const hasDoc = !!editor.doc
  const open = (name: string): void => {
    editor.libraryCompany = name
    setPicked(null)
    editor.emit()
  }
  useEffect(() => {
    if (!sel && list.length) open(list[0].name)
  }, [sel, list.length])

  const newCompany = async (): Promise<void> => {
    const n = await editor.prompt('New Company', 'Name', query.trim())
    if (n?.trim()) open(n.trim().slice(0, 80))
  }

  return (
    <Modal
      title="Logo and Palette Library"
      width={900}
      onClose={closeDialog}
      foot={
        <>
          <button onClick={() => void newCompany()} title="Start a company to save logos and palettes in">
            New Company...
          </button>
          <button onClick={() => void editor.importLogoPack(false)} title="A .zip with a folder per company and the logo files in it">
            Import Pack...
          </button>
          <button onClick={() => void editor.importLogoPack(true)} title="A folder with a folder per company and the logo files in it">
            Import Folder...
          </button>
          <button onClick={() => void window.api.logosFolder().then((p) => window.api.openPath(p))} title="Documents/Liveryhaus/Logos">
            Open Logos Folder
          </button>
          <span className="spacer" />
          <button className="primary" onClick={closeDialog}>
            Close
          </button>
        </>
      }
    >
      <div className="lib-cols">
        <div className="lib-side">
          <div className="row">
            <input className="grow" type="search" placeholder="Search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
          </div>
          <div className="row">
            <select className="grow" value={showAll ? 'all' : 'saved'} onChange={(e) => setAll(e.target.value === 'all')} disabled={!saved.length}>
              <option value="saved">Saved ({saved.length})</option>
              <option value="all">All Brands ({companies.length})</option>
            </select>
          </div>
          <div className="lib-list">
            {list.map((c) => (
              <div key={c.name} className={`lib-company${company?.name === c.name ? ' on' : ''}`} onClick={() => open(c.name)}>
                <span className="grow">{c.name}</span>
                <span className="muted small">{[c.logos.length ? `${c.logos.length} logo${c.logos.length > 1 ? 's' : ''}` : '', c.palettes.length ? `${c.palettes.length} pal.` : ''].filter(Boolean).join(', ')}</span>
              </div>
            ))}
            {!list.length && <div className="brand-none muted">No companies match.</div>}
          </div>
        </div>
        <div className="lib-main">
          {company ? (
            <CompanyView key={company.name} c={company} hasDoc={hasDoc} picked={picked} setPicked={setPicked} />
          ) : (
            <div className="brand-none muted">Pick a company, or start one with New Company.</div>
          )}
          {loose.length > 0 && !query && (
            <>
              <div className="section-title">Other Library Palettes</div>
              {loose.map((g) => (
                <PaletteRow key={g.id} g={g} hasDoc={hasDoc} company={company?.name ?? null} />
              ))}
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}

function CompanyView({ c, hasDoc, picked, setPicked }: { c: LibraryCompany; hasDoc: boolean; picked: string | null; setPicked: (p: string | null) => void }) {
  const mine = c.logos.some((l) => !l.builtIn)
  const layer = editor.activeLayer
  const canSaveLayer = layer?.kind === 'pixel'
  const logo = c.logos.find((l) => l.path === picked) ?? null

  const rename = async (l: LibraryLogo): Promise<void> => {
    const n = await editor.prompt('Rename Logo', 'Variant', l.variant)
    if (n?.trim()) await editor.renameLibraryLogo(l, l.company, n.trim())
  }
  const move = async (l: LibraryLogo): Promise<void> => {
    const n = await editor.prompt('Move Logo to Company', 'Company', l.company)
    if (n?.trim()) await editor.renameLibraryLogo(l, n.trim(), l.variant)
  }
  const copyBuiltIn = async (l: LibraryLogo): Promise<void> => {
    const f = await window.api.readFile(l.path)
    await window.api.saveLogo(c.name, l.variant, l.ext, f.data)
    await editor.refreshLogos()
    editor.toast(`Saved a copy of ${l.variant} to your logos.`, 'ok', 2500)
  }
  const logoMenu = async (l: LibraryLogo): Promise<void> => {
    setPicked(l.path)
    const pick = await window.api.popupMenu([
      { id: 'place', label: 'Place in File', enabled: hasDoc },
      { id: 'palette', label: 'Save Its Colors as a Palette' },
      { type: 'separator' },
      ...(l.builtIn
        ? [{ id: 'copy', label: 'Copy to My Logos' }]
        : [
            { id: 'rename', label: 'Rename...' },
            { id: 'move', label: 'Move to Company...' },
            { id: 'show', label: 'Show in Folder' },
            { type: 'separator' as const },
            { id: 'delete', label: 'Move to Trash' }
          ])
    ])
    if (pick === 'place') await editor.placeLibraryLogo(l)
    else if (pick === 'palette') await editor.paletteFromLibraryLogo(l)
    else if (pick === 'copy') await copyBuiltIn(l)
    else if (pick === 'rename') await rename(l)
    else if (pick === 'move') await move(l)
    else if (pick === 'show') await window.api.showItem(l.path)
    else if (pick === 'delete') await editor.removeLibraryLogo(l)
  }
  const renameCompany = async (): Promise<void> => {
    const n = await editor.prompt('Rename Company', 'Name', c.name)
    if (n?.trim()) await editor.renameLibraryCompany(c.name, n.trim())
  }
  const saveLayer = async (): Promise<void> => {
    const l = editor.activeLayer
    const n = await editor.prompt('Save Layer as Logo', 'Variant', l ? l.name.replace(/\.(svg|png|pdf|ai|jpe?g|webp|gif|bmp|psd)$/i, '') : 'Primary')
    if (n?.trim()) await editor.saveLayerLogo(c.name, n.trim())
  }
  const brandColors = c.brand ? brandSwatches(c.brand) : []
  const paints = CAR_PAINTS.filter((p) => p.make.toLowerCase() === c.name.toLowerCase())

  return (
    <>
      <div className="lib-head">
        <h3 className="grow">{c.name}</h3>
        {c.brand && <span className="muted small">{c.brand.category}</span>}
        {mine && (
          <button className="ghost" onClick={() => void renameCompany()}>
            Rename...
          </button>
        )}
      </div>

      <div className="section-title">Logos</div>
      <div className="logo-grid">
        {c.logos.map((l) => (
          <div
            key={l.path}
            className={`logo-tile${picked === l.path ? ' on' : ''}`}
            title={[`${l.variant} (.${l.ext})`, l.builtIn ? 'Built in' : '', l.source ? `Source: ${l.source}` : '', l.license ? `License: ${l.license}` : '', hasDoc ? 'Double-click to place it in the file' : ''].filter(Boolean).join('\n')}
            onClick={() => setPicked(l.path)}
            onDoubleClick={() => void editor.placeLibraryLogo(l)}
            onContextMenu={(e) => {
              e.preventDefault()
              void logoMenu(l)
            }}
          >
            <LogoThumb logo={l} />
            <div className="logo-tile-name">
              <span className="grow">{l.variant}</span>
              {l.builtIn && <span className="lib-tag">Built in</span>}
            </div>
          </div>
        ))}
        {!c.logos.length && <div className="muted small logo-none">No logos for {c.name} yet. Import logo files, or select a logo layer and save it here.</div>}
      </div>
      <div className="row lib-actions">
        <button onClick={() => void editor.importLibraryLogos(c.name)}>Import Logos...</button>
        <button disabled={!canSaveLayer} onClick={() => void saveLayer()} title={canSaveLayer ? `Save "${layer?.name}" as a logo of ${c.name}` : 'Select a logo layer first'}>
          Save Selected Layer...
        </button>
        <span className="spacer" />
        <button disabled={!logo} onClick={() => logo && void logoMenu(logo)}>
          {'\u22EF'}
        </button>
        <button className="primary" disabled={!logo || !hasDoc} onClick={() => logo && void editor.placeLibraryLogo(logo)} title={hasDoc ? 'Place the selected logo in the file' : 'Open a file first'}>
          Place in File
        </button>
      </div>

      <div className="section-title">Palettes</div>
      {c.palettes.map((g) => (
        <PaletteRow key={g.id} g={g} hasDoc={hasDoc} company={c.name} />
      ))}
      {c.brand && brandColors.length > 0 && (
        <div className="lib-palette">
          <div className="lib-palette-name">
            <span>Brand Colors</span>
            <span className="muted small">Built in</span>
          </div>
          <Chips colors={brandColors} title={(i) => colorTitle(c.brand!.colors.find((x) => x.hex.toLowerCase() === brandColors[i].hex) ?? c.brand!.colors[0], c.brand)} />
          <div className="lib-palette-acts">
            <button className="ghost" onClick={() => editor.saveCompanyPalette(c.name, brandColors, c.name)} title="Keep a copy in your library that you can change">
              Save
            </button>
            <button className="ghost" disabled={!hasDoc} onClick={() => editor.addBrandGroups([c.brand!.name], 'file')}>
              Add to File
            </button>
          </div>
        </div>
      )}
      {paints.length > 0 && (
        <div className="lib-palette">
          <div className="lib-palette-name">
            <span>Factory Paints</span>
            <span className="muted small">Built in</span>
          </div>
          <Chips colors={paintSwatches(paints)} />
          <div className="lib-palette-acts">
            <button className="ghost" onClick={() => editor.addPaintSwatches(paints, 'library')} title="Save to your library">
              Save
            </button>
            <button className="ghost" disabled={!hasDoc} onClick={() => editor.addPaintSwatches(paints, 'file')}>
              Add to File
            </button>
            <button className="ghost" onClick={() => void editor.command('car-paints')} title="Factory Paint Colors">
              Open...
            </button>
          </div>
        </div>
      )}
      {!c.palettes.length && !c.brand && !paints.length && <div className="muted small">No palettes for {c.name} yet.</div>}
      <div className="row lib-actions">
        <button onClick={() => void editor.importCompanyPalette(c.name)} title="Import Swatches (.ase, .aco, .gpl)">
          Import Palette...
        </button>
        <button disabled={!logo} onClick={() => logo && void editor.paletteFromLibraryLogo(logo)} title="A palette of the selected logo's colors">
          From Selected Logo
        </button>
        <button disabled={!canSaveLayer} onClick={() => editor.addLayerColors('library') && void tieNewest(c.name)} title="A palette of the selected layer's colors">
          From Layer
        </button>
      </div>
    </>
  )
}

/** Ties the library's newest palette to a company (after From Layer made it). */
async function tieNewest(company: string): Promise<void> {
  const g = editor.swatchLibrary[editor.swatchLibrary.length - 1]
  if (g && !g.company) editor.setPaletteCompany(g.id, company)
}

function PaletteRow({ g, hasDoc, company }: { g: SwatchGroup; hasDoc: boolean; company: string | null }) {
  const menu = async (): Promise<void> => {
    const pick = await window.api.popupMenu([
      { id: 'file', label: 'Add to File', enabled: hasDoc },
      { id: 'rename', label: 'Rename...' },
      { id: 'company', label: 'Move to Company...' },
      ...(company && g.company !== company ? [{ id: 'here', label: `Move to ${company}` }] : []),
      { id: 'export', label: 'Export Swatches...' },
      { type: 'separator' as const },
      { id: 'delete', label: 'Delete Palette' }
    ])
    if (pick === 'file') editor.addPaletteToFile(g)
    else if (pick === 'rename') {
      const n = await editor.prompt('Palette Name', 'Name', g.name)
      if (n !== null) editor.renameSwatchGroup('library', g.id, n)
    } else if (pick === 'company') {
      const n = await editor.prompt('Move Palette to Company', 'Company', g.company ?? company ?? '')
      if (n !== null) {
        editor.setPaletteCompany(g.id, n.trim() || null)
        if (n.trim()) editor.libraryCompany = n.trim()
      }
    } else if (pick === 'here' && company) editor.setPaletteCompany(g.id, company)
    else if (pick === 'export') await editor.exportSwatchGroup('library', g.id)
    else if (pick === 'delete') editor.deleteSwatchGroup('library', g.id)
  }
  return (
    <div className="lib-palette" onContextMenu={(e) => (e.preventDefault(), void menu())}>
      <div className="lib-palette-name">
        <span title={g.name}>{g.name}</span>
        <span className="muted small">
          {g.colors.length} color{g.colors.length === 1 ? '' : 's'}
        </span>
      </div>
      <Chips colors={g.colors} />
      <div className="lib-palette-acts">
        <button className="ghost" disabled={!hasDoc} onClick={() => editor.addPaletteToFile(g)}>
          Add to File
        </button>
        <button className="ghost" onClick={() => void menu()} title="Palette Options">
          {'\u22EF'}
        </button>
      </div>
    </div>
  )
}
