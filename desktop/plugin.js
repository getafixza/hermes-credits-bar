/**
 * Credits Bar — Hermes Desktop status-bar plugin.
 *
 * Shows one compact chip per enabled platform on the right side of the status
 * bar: the platform's logo plus its live credit balance where the provider
 * exposes one (Kie.ai, Lovable, OpenRouter, DeepSeek, generic JSON). Platforms
 * with no balance API (Claude, ChatGPT, Gemini) show just the logo. Clicking a
 * chip opens that platform's top-up page.
 *
 * All configuration lives in the backend (`dashboard/plugin_api.py`) under
 * `/api/plugins/credits-bar/*` and is edited from Settings ▸ Plugins ▸ Credits
 * Bar — add, rename, re-icon, enable/disable or delete any platform there.
 * API keys are resolved by Hermes for the active backend profile (never stored in this
 * plugin's config and never sent to the renderer).
 */
import {
  atom,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  cn,
  host,
  Input,
  ListRow,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
  Tip,
  ToggleRow,
  useValue
} from '@hermes/plugin-sdk'
import { jsx, jsxs } from 'react/jsx-runtime'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

const ID = 'credits-bar'
const DONATION_URL_DEFAULT = 'https://treasurelightmedia.com/buy-me-a-coffee/'
const POLL_MS_DEFAULT = 300_000

// Built-in platform logos embedded as 40px PNG data URIs so the plugin has no
// network dependency for its icons. A platform may replace this with `iconUrl`.
const BUILTIN_ICONS = {"claude": "data:image/png;base64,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", "chatgpt": "data:image/png;base64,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", "gemini": "data:image/png;base64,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", "lovable": "data:image/png;base64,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", "kie": "data:image/png;base64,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"}

const ADAPTER_OPTIONS = [
  { id: 'kie', label: 'Kie.ai credits' },
  { id: 'lovable', label: 'Lovable workspace credits' },
  { id: 'openrouter', label: 'OpenRouter credits' },
  { id: 'deepseek', label: 'DeepSeek balance' },
  { id: 'none', label: 'No API — icon link only' }
]

const ADAPTER_HINT = {
  kie: 'GET https://api.kie.ai/api/v1/chat/credit → data. Key: KIE_API_KEY managed by Hermes (Bearer).',
  lovable: 'GET https://api.lovable.dev/v1/workspaces/<workspaceId>/credits/balance (Lovable-API-Key). Needs a Business plan or higher.',
  openrouter: 'GET https://openrouter.ai/api/v1/credits → total_credits − total_usage (Bearer).',
  deepseek: 'GET https://api.deepseek.com/user/balance → balance_infos[].total_balance (Bearer).',
  none: 'No balance is fetched. The chip is the logo only and opens your top-up page when clicked.'
}

const UNITS = [
  { id: 'credits', label: 'credits' },
  { id: 'usd', label: 'USD ($)' },
  { id: 'eur', label: 'EUR (€)' },
  { id: 'tokens', label: 'tokens' },
  { id: 'requests', label: 'requests' }
]

const DISPLAY_OPTIONS = [
  { id: 'number', label: 'Icon + balance' },
  { id: 'icon', label: 'Icon only' },
  { id: 'hidden', label: 'Hidden (link only)' }
]

// --- shared state: one atom for config + balances, refreshed by the chip bar --
const state = atom({ config: null, balances: {}, loading: false, error: '', fetchedAt: 0, missingRoute: false })
const adminState = atom({ version: 0 }) // bumped to make every mounted screen reload

function bump() {
  adminState.set({ version: adminState.get().version + 1 })
}

function restPath(path) {
  return path
}

async function api(ctx, path, opts) {
  // ctx.rest is bound to this plugin's namespace (/api/plugins/credits-bar)
  return ctx.rest(path, opts || {})
}

function isMissingRoute(error) {
  const m = error instanceof Error ? error.message : String(error || '')
  const hit = /^\s*(404|405)\b/.exec(m)
  return hit !== null
}

let inflight = null

function fetchAll(ctx, opts = {}) {
  if (inflight && !opts.force) return inflight
  if (!opts.quiet && !opts.force) state.set({ ...state.get(), loading: true })
  const p = (async () => {
    const cur = state.get()
    try {
      const cfg = await api(ctx, '/config')
      const bal = await api(ctx, '/balances')
      const map = {}
      for (const row of bal.balances || []) map[row.id] = row
      state.set({ config: cfg, balances: map, loading: false, error: '', fetchedAt: Date.now(), missingRoute: false })
    } catch (e) {
      state.set({ ...cur, loading: false, error: e?.message || String(e), missingRoute: isMissingRoute(e) })
    } finally {
      inflight = null
    }
  })()
  inflight = p
  return p
}

function iconSrcFor(platform) {
  if (!platform) return null
  if (platform.iconUrl && /^(https:\/\/|data:image\/)/.test(platform.iconUrl)) return platform.iconUrl
  const key = String(platform.icon || platform.id || '').toLowerCase()
  if (BUILTIN_ICONS[key]) return BUILTIN_ICONS[key]
  return null
}

function formatValue(row, platform) {
  if (!row || row.value == null) return ''
  const settings = platform?.settings || {}
  const decimals = Number.isFinite(settings.decimals) ? settings.decimals : 2
  const unit = settings.unit || row.currency || 'credits'
  const v = Number(row.value)
  const n = v >= 1000 ? v.toLocaleString(undefined, { maximumFractionDigits: decimals }) : v.toFixed(decimals)
  if (unit === 'usd' || unit === '$') return `$${n}`
  if (unit === 'eur' || unit === '€') return `€${n}`
  return n
}

function toneFor(platform, row) {
  if (!row || row.status !== 'ok' || row.value == null) return 'var(--ui-text-tertiary)'
  const low = Number(platform?.settings?.lowThreshold || 0)
  if (low > 0 && Number(row.value) <= low) return 'var(--destructive)'
  return 'inherit'
}

function PlatformIcon({ platform, size = 14 }) {
  const src = iconSrcFor(platform)
  if (!src) {
    return jsx('span', {
      'aria-hidden': true,
      style: {
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: size, height: size,
        borderRadius: 3, background: 'var(--ui-bg-tertiary)', color: 'var(--ui-text-secondary)',
        fontSize: 9, fontWeight: 700, lineHeight: 1
      },
      children: (platform?.name || platform?.id || '?').slice(0, 1).toUpperCase()
    })
  }
  return jsx('img', {
    src,
    alt: platform?.name || '',
    'aria-hidden': true,
    draggable: false,
    style: { width: size, height: size, objectFit: 'contain', display: 'block', borderRadius: 2 }
  })
}

function openLink(ctx, url) {
  if (!url) return
  if (ctx.os?.openExternal) {
    void ctx.os.openExternal(url)
    return
  }
  host.notify({ kind: 'error', message: 'External links are unavailable in this Hermes version.' })
}

function openTopUp(ctx, platform) {
  const url = platform?.topUpUrl
  if (!url) return
  if (ctx.os?.openExternal) {
    void ctx.os.openExternal(url)
    return
  }
  host.notify({ kind: 'error', message: 'External links are unavailable in this Hermes version.' })
}

// ---------------------------------------------------------------------------
// Status-bar chip bar
// ---------------------------------------------------------------------------

function CreditsBar({ ctx }) {
  const snap = useValue(state)
  const cfg = snap.config

  const [connecting, setConnecting] = useState(true)

  useEffect(() => {
    let stopped = false
    let timer
    let retries = 0

    async function poll() {
      await fetchAll(ctx, { quiet: true })
      if (stopped) return

      const current = state.get()
      retries = current.missingRoute ? retries + 1 : 0
      setConnecting(current.missingRoute && retries <= 15)

      const normalMs = Math.max(30, Number(current.config?.settings?.refreshSeconds || 300)) * 1000
      const nextMs = current.missingRoute
        ? (retries <= 15 ? 2000 : 30000)
        : (normalMs || POLL_MS_DEFAULT)

      timer = setTimeout(poll, nextMs)
    }

    void poll()
    return () => { stopped = true; clearTimeout(timer) }
  }, [ctx, cfg?.settings?.refreshSeconds])

  if (connecting) return null
  if (snap.missingRoute) {
    return jsx('span', {
      style: { fontSize: 10, color: 'var(--ui-text-quaternary)', padding: '0 4px' },
      children: 'credits: backend unavailable'
    })
  }
  if (!cfg) return null

  const enabled = (cfg.platforms || []).filter((p) => p.enabled !== false).filter((p) => (p.settings?.display || 'number') !== 'hidden')
  const donation = cfg.donation
  const showDonation = donation && donation.enabled !== false && donation.url
  if (enabled.length === 0 && !showDonation) return null

  return jsx('div', {
    className: 'inline-flex h-full items-center',
    style: { gap: 2 },
    children: [
      ...enabled.map((p) => jsx(Chip, { key: p.id, ctx, platform: p, row: snap.balances[p.id] })),
      showDonation ? jsx(DonationButton, { key: 'donation', ctx, donation }) : null
    ].filter(Boolean)
  })
}

// "Buy Me a Coffee" — a donation button at the right end of the status bar.
// Hovering shows the hover text (default "Buy Me a Coffee"); clicking opens the
// configured donation URL. Icon, label, hover text and their visibility are
// configured in Settings ▸ Plugins ▸ Credits Bar ▸ Buy Me a Coffee button.
const DONATION_ICON_PATHS = {
  coffee: [
    'M10 2v2', 'M14 2v2', 'M6 2v2',
    'M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1'
  ],
  beer: [
    'M5 9h11v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9Z',
    'M16 11h1.5a2.5 2.5 0 0 1 0 5H16',
    'M5 9c0-1.7 1.3-3 3-3h5c1.7 0 3 1.3 3 3',
    'M9 13v4', 'M12.5 13v4'
  ],
  cup: [
    'M4 10h12v4.5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V10Z',
    'M16 11h1.5a2.5 2.5 0 0 1 0 5H16',
    'M3 21h14'
  ],
  heart: [
    'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z'
  ],
  gift: [
    'M4 11h16v9H4Z', 'M2 7h20v4H2Z', 'M12 7v13',
    'M12 7C11 4 8 3.5 7 5s1 2.5 5 2', 'M12 7c1-3 4-3.5 5-2s-1 2.5-5 2'
  ],
  star: [
    'M12 2.5l2.95 5.98 6.6.96-4.78 4.66 1.13 6.57L12 17.5l-5.9 3.12 1.13-6.57L2.45 9.44l6.6-.96L12 2.5Z'
  ]
}
const DONATION_ICON_OPTIONS = [
  ['coffee', 'Coffee cup'], ['beer', 'Beer'], ['cup', 'Cup'], ['heart', 'Heart'],
  ['gift', 'Gift'], ['star', 'Star'], ['none', 'No icon']
]

function DonationIcon({ icon, size = 13 }) {
  const paths = DONATION_ICON_PATHS[icon] || DONATION_ICON_PATHS.coffee
  return jsx('svg', {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false,
    style: { display: 'block', flex: 'none' },
    children: paths.map((d, i) => jsx('path', { d }, i))
  })
}

function DonationButton({ ctx, donation }) {
  const hover = donation.hover || 'Buy Me a Coffee'
  const label = donation.label || 'Buy Me a Coffee'
  const showLabel = donation.showLabel === true
  const showHover = donation.showHover !== false
  const icon = donation.icon || 'coffee'
  const a11y = showHover ? hover : label
  const shownIcon = icon === 'none' && !showLabel ? 'coffee' : icon
  const button = jsx('button', {
    type: 'button',
    className: cn(
      'inline-flex h-full items-center gap-1 px-1.5 text-[0.6875rem] transition-colors',
      'text-(--ui-text-secondary) hover:bg-(--chrome-action-hover) hover:text-foreground'
    ),
    'aria-label': a11y,
    title: showHover ? hover : undefined,
    onClick: () => openTopUp(ctx, { topUpUrl: donation.url }),
    children: [
      shownIcon === 'none' ? null : jsx(DonationIcon, { key: 'i', icon: shownIcon }),
      showLabel ? jsx('span', { key: 't', style: { fontSize: 10.5 }, children: label }) : null
    ].filter(Boolean)
  })
  return showHover ? jsx(Tip, { label: hover, children: button }) : button
}

function Chip({ ctx, platform, row }) {
  const showBalance = (platform.settings?.display || 'number') === 'number' && platform.adapter !== 'none'
  const label = formatValue(row, platform)
  const tipParts = [platform.name]
  if (row?.status === 'ok' && label) tipParts.push(`${label} ${platform.settings?.unit || row.currency || 'credits'}`)
  else if (row?.status === 'error' && row.error) tipParts.push(`⚠ ${row.error}`)
  else if (row?.status === 'link-only' || platform.adapter === 'none') tipParts.push('no balance API — click to top up')
  tipParts.push(platform.topUpUrl ? 'Click to open top-up page' : '')

  return jsx(Tip, {
    label: tipParts.filter(Boolean).join(' · '),
    children: jsx('button', {
      type: 'button',
      className: cn(
        'inline-flex h-full items-center gap-1 px-1.5 text-[0.6875rem] transition-colors',
        'text-(--ui-text-secondary) hover:bg-(--chrome-action-hover) hover:text-foreground'
      ),
      'aria-label': `${platform.name}: open top-up page`,
      onClick: () => openTopUp(ctx, platform),
      children: [
        jsx(PlatformIcon, { key: 'i', platform }),
        showBalance && label
          ? jsx('span', {
              key: 'v',
              style: { fontVariantNumeric: 'tabular-nums', color: toneFor(platform, row) },
              children: row?.status === 'error' ? '!' : label
            })
          : null
      ]
    })
  })
}

// ---------------------------------------------------------------------------
// Settings page
// ---------------------------------------------------------------------------

function emptyDraft() {
  return {
    id: '', name: '', adapter: 'none', enabled: true, icon: 'Auto', iconUrl: '', topUpUrl: '',
    apiKeyEnv: '', workspaceId: '', unit: 'usd', decimals: 2, display: 'number', lowThreshold: 0,
    options: { url: '', valuePath: '', subtractPath: '' }
  }
}

function draftFromPlatform(p) {
  return {
    id: p.id, name: p.name, adapter: p.adapter, enabled: p.enabled !== false, icon: p.icon || '',
    iconUrl: p.iconUrl || '', topUpUrl: p.topUpUrl || '', apiKeyEnv: p.apiKeyEnv || '',
    workspaceId: p.workspaceId || '', unit: p.settings?.unit || 'credits', decimals: p.settings?.decimals ?? 2,
    display: p.settings?.display || 'number', lowThreshold: p.settings?.lowThreshold ?? 0,
    options: {
      url: p.options?.url || '', valuePath: p.options?.valuePath || '', subtractPath: p.options?.subtractPath || '',
      headerName: p.options?.headerName || '', authScheme: p.options?.authScheme || ''
    }
  }
}

function payloadFromDraft(d) {
  return {
    id: d.id || undefined,
    name: d.name || d.id || undefined,
    adapter: d.adapter,
    enabled: !!d.enabled,
    icon: d.icon && d.icon !== 'Auto' ? d.icon.toLowerCase() : '',
    iconUrl: d.iconUrl,
    topUpUrl: d.topUpUrl,
    workspaceId: d.workspaceId,
    settings: { unit: d.unit, decimals: d.decimals, display: d.display, lowThreshold: d.lowThreshold },
    options: {}
  }
}

const EDITABLE_ICONS = ['Auto', 'Kie', 'Claude', 'ChatGPT', 'Gemini', 'Lovable']

function Field({ label, hint, children }) {
  return jsxs('label', {
    style: { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 },
    children: [
      jsx('span', { style: { color: 'var(--ui-text-secondary)' }, children: label }),
      children,
      hint ? jsx('span', { style: { fontSize: 10.5, color: 'var(--ui-text-quaternary)' }, children: hint }) : null
    ]
  })
}

function Row({ children }) {
  return jsx('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }, children })
}

const PROVIDER_KEYS = { kie: 'KIE_API_KEY', lovable: 'LOVABLE_API_KEY', openrouter: 'OPENROUTER_API_KEY', deepseek: 'DEEPSEEK_API_KEY' }

function AdapterFields({ draft, setDraft }) {
  const d = draft
  const up = (patch) => setDraft({ ...d, ...patch })
  return jsxs('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 }, children: [
    jsx('div', { style: { fontSize: 11, color: 'var(--ui-text-tertiary)' }, children: ADAPTER_HINT[d.adapter] || '' }),
    d.adapter === 'lovable' && jsx(Field, { label: 'Workspace ID', hint: 'Found in the Lovable workspace settings URL.',
      children: jsx(Input, { value: d.workspaceId, placeholder: 'ws_...', onChange: e => up({ workspaceId: e.target.value }) }) }),
    jsx(Field, { label: 'Top-up URL', hint: 'Opens when the chip is clicked.',
      children: jsx(Input, { value: d.topUpUrl, placeholder: 'https://...', onChange: e => up({ topUpUrl: e.target.value }) }) })
  ] })
}

function CredentialRows({ ctx, draft }) {
  const name = PROVIDER_KEYS[draft.adapter]
  const [status, setStatus] = useState(null)
  useEffect(() => {
    setStatus(null)
    if (!name) return
    let alive = true
    api(ctx, '/credential/status').then(r => { if (alive) setStatus(Boolean(r.vars?.[name]?.present)) }).catch(() => {})
    return () => { alive = false }
  }, [ctx, name])
  if (!name) return null
  return jsxs('div', { style: { display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 10px', borderRadius: 8, background: 'var(--ui-bg-tertiary)' }, children: [
    jsxs('div', { style: { display: 'flex', alignItems: 'center', gap: 8 }, children: [
      jsx('span', { style: { fontWeight: 600 }, children: name }),
      jsx(Badge, { variant: status ? 'success' : 'muted', children: status == null ? 'checking...' : status ? 'configured' : 'not configured' })
    ] }),
    jsx('span', { style: { fontSize: 11 }, children: 'Manage this key in Hermes Plugins > Credits Bar configuration, or run hermes plugins config credits-bar on the backend.' })
  ] })
}

function PlatformEditor({ ctx, draft, setDraft, onSaved, onCancel, isNew, onDelete }) {
  const [busy, setBusy] = useState(false)
  const set = (patch) => setDraft({ ...draft, ...patch })
  const save = async () => {
    setBusy(true)
    try {
      const body = payloadFromDraft(draft)
      const r = isNew
        ? await api(ctx, '/config/platforms', { method: 'POST', body })
        : await api(ctx, `/config/platforms/${encodeURIComponent(draft.id)}`, { method: 'PUT', body })
      await fetchAll(ctx, { force: true })
      bump()
      onSaved?.(r?.platform || draft)
      host.notify({ kind: 'info', message: `${draft.name || draft.id} saved` })
    } catch (e) {
      host.notify({ kind: 'error', message: `Save failed: ${e?.message || e}` })
    } finally { setBusy(false) }
  }
  return jsxs('div', { style: { display: 'flex', flexDirection: 'column', gap: 14, padding: 2 }, children: [
    jsx(Row, { children: [
      jsx(Field, { label: 'Name', hint: 'Shown in the tooltip and Settings.', children: jsx(Input, { value: draft.name, placeholder: 'e.g. OpenRouter', onChange: (e) => set({ name: e.target.value }) }) }),
      jsx(Field, { label: 'ID', hint: isNew ? 'Lowercase, unique. Leave blank to auto-generate.' : 'Immutable identifier.', children: isNew
        ? jsx(Input, { value: draft.id, placeholder: 'openrouter', onChange: (e) => set({ id: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '-') }) })
        : jsx(Input, { value: draft.id, disabled: true }) })
    ] }),
    jsx(Row, { children: [
      jsx(Field, { label: 'Balance source', children: jsx(Select, {
        value: draft.adapter,
        onValueChange: (v) => set({ adapter: v }),
        children: [jsx(SelectTrigger, { children: jsx(SelectValue, {}) }), jsx(SelectContent, {
          children: ADAPTER_OPTIONS.map((o) => jsx(SelectItem, { value: o.id, children: o.label }, o.id))
        })]
      }) }),
      jsx(Field, { label: 'Icon', children: jsx(Select, {
        value: EDITABLE_ICONS.includes(draft.icon || 'Auto') ? (draft.icon || 'Auto') : 'Auto',
        onValueChange: (v) => set({ icon: v }),
        children: [jsx(SelectTrigger, { children: jsx(SelectValue, {}) }), jsx(SelectContent, {
          children: EDITABLE_ICONS.map((o) => jsx(SelectItem, { value: o, children: o }, o))
        })]
      }) })
    ] }),
    jsx(Field, { key: 'x479', label: 'Custom icon URL (optional)', hint: 'https://… or a data:image/… URL. Overrides the built-in icon.',
      children: jsx(Input, { value: draft.iconUrl, placeholder: 'https://example.com/logo.png', onChange: (e) => set({ iconUrl: e.target.value }) }) }),
    jsx(AdapterFields, { key: 'x481', draft, setDraft }),
    jsx(CredentialRows, { key: 'x482', ctx, draft, onSaved: () => fetchAll(ctx, { force: true }) }),
    jsxs('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }, children: [
      jsx(PreviewChip, { draft }),
      jsx(Field, { label: 'Unit', children: jsx(Select, { value: draft.unit, onValueChange: (v) => set({ unit: v }), children: [
        jsx(SelectTrigger, { children: jsx(SelectValue, {}) }), jsx(SelectContent, { children: UNITS.map((u) => jsx(SelectItem, { value: u.id, children: u.label }, u.id)) })
      ] }) }),
      jsx(Field, { label: 'Decimals', children: jsx(Input, { type: 'number', min: 0, max: 4, value: draft.decimals, onChange: (e) => set({ decimals: Math.max(0, Math.min(4, Number(e.target.value) || 0)) }), style: { width: 64 } }) }),
      jsx(Field, { label: 'Low-balance warning at', children: jsx(Input, { type: 'number', min: 0, value: draft.lowThreshold, onChange: (e) => set({ lowThreshold: Number(e.target.value) || 0 }), style: { width: 84 } }) })
    ] }),
    jsx(Field, { label: 'Status bar display', children: jsx(SegmentedControl, {
      value: draft.display, onChange: (id) => set({ display: id }), options: DISPLAY_OPTIONS
    }) }),
    jsx(ToggleRow, { key: 'x494', checked: !!draft.enabled, onChange: (v) => set({ enabled: v }), label: 'Enabled', description: 'Show this platform on the status bar.' }),
    jsxs('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 }, children: [
      jsx('div', { children: !isNew && onDelete
        ? jsx(Button, { variant: 'ghost', size: 'sm', onClick: onDelete, children: 'Delete platform' })
        : null }),
      jsxs('div', { style: { display: 'flex', gap: 8 }, children: [
        onCancel ? jsx(Button, { variant: 'ghost', size: 'sm', onClick: onCancel, children: 'Cancel' }) : null,
        jsx(Button, { size: 'sm', disabled: busy, onClick: save, children: isNew ? 'Add platform' : 'Save changes' })
      ] })
    ] })
  ] })
}

function PreviewChip({ draft }) {
  const p = { ...draft, settings: { unit: draft.unit, decimals: draft.decimals, display: draft.display } }
  return jsx('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, height: 24, padding: '0 8px', borderRadius: 5, border: '1px solid var(--ui-stroke-secondary)', fontSize: 11.5 }, children: [
    jsx(PlatformIcon, { key: 'x510', platform: p }),
    jsx('span', { key: 'x511', children: p.name || p.id || 'Preview' }),
    jsx('span', { style: { opacity: 0.7, fontVariantNumeric: 'tabular-nums' }, children: p.settings.display === 'icon' ? '' : p.adapter === 'none' ? '' : '0.00' })
  ] })
}

function LabelCheck({ checked, onChange, name, label }) {
  return jsxs('span', { title: label, style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--ui-text-secondary)', cursor: 'pointer', userSelect: 'none', flex: 'none' }, children: [
    jsx(Checkbox, { key: 'c', checked, onCheckedChange: (v) => onChange(v === true), 'aria-label': label }),
    jsx('span', { key: 's', onClick: () => onChange(!checked), children: name })
  ] })
}

function DonationCard({ ctx, cfg, reload }) {
  const d = cfg.donation || {}
  const base = {
    enabled: d.enabled !== false,
    label: d.label || 'Buy Me a Coffee',
    hover: d.hover || 'Buy Me a Coffee',
    url: d.url || '',
    icon: d.icon || 'coffee',
    showLabel: d.showLabel === true,
    showHover: d.showHover !== false
  }
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { setDraft({ enabled: d.enabled !== false, label: d.label || 'Buy Me a Coffee', hover: d.hover || 'Buy Me a Coffee', url: d.url || '', icon: d.icon || 'coffee', showLabel: d.showLabel === true, showHover: d.showHover !== false }) }, [d.enabled, d.label, d.hover, d.url, d.icon, d.showLabel, d.showHover])
  if (!draft) return null
  const set = (patch) => setDraft({ ...draft, ...patch })
  const dirty = Object.keys(base).some((k) => draft[k] !== base[k])
  const save = async () => {
    setBusy(true)
    try {
      await api(ctx, '/donation', { method: 'PUT', body: draft })
      await reload(); bump()
      host.notify({ kind: 'info', message: 'Donation button saved' })
    } catch (e) { host.notify({ kind: 'error', message: `Save failed: ${e?.message || e}` }) }
    finally { setBusy(false) }
  }
  return jsxs('div', { key: 'card', style: { display: 'flex', flexDirection: 'column', gap: 10 }, children: [
    jsx('div', { key: 'x534', style: { fontSize: 13, fontWeight: 600 }, children: 'Buy Me a Coffee button' }),
    jsx('div', { key: 'x535', style: { fontSize: 11.5, color: 'var(--ui-text-tertiary)' }, children: 'A small button at the right end of the status bar. The hover text shows in a tooltip when you hover; the button label, if enabled, shows as text next to the icon. Clicking opens the donation page.' }),
    jsx(ToggleRow, { key: 'show', checked: !!draft.enabled, onChange: (v) => set({ enabled: v }), label: 'Show the button', description: 'Turn off to hide it from the status bar without deleting the settings.' }),
    jsxs('div', { key: 'rowIcon', style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }, children: [
      jsx(Field, { key: 'icon', label: 'Icon', children: jsx(Select, { value: draft.icon, onValueChange: (v) => set({ icon: v }), children: [jsx(SelectTrigger, { key: 't', children: jsx(SelectValue, {}) }), jsx(SelectContent, { key: 'c', children: DONATION_ICON_OPTIONS.map(([id, l]) => jsx(SelectItem, { value: id, children: l }, id)) })] }) }),
      jsx(Field, { key: 'url', label: 'Donation URL (https)', hint: 'Opens in the browser when the button is clicked.',
        children: jsx(Input, { value: draft.url, placeholder: 'https://treasurelightmedia.com/buy-me-a-coffee/', onChange: (e) => set({ url: e.target.value }) }) })
    ] }),
    jsx(Field, { key: 'label', label: 'Button label', hint: 'Text shown next to the icon. Off by default — only the icon is shown.',
      children: jsxs('div', { style: { display: 'flex', alignItems: 'center', gap: 8 }, children: [
        jsx(LabelCheck, { key: 'c', checked: !!draft.showLabel, onChange: (v) => set({ showLabel: v }), name: 'Show', label: 'Show the button label' }),
        jsx(Input, { key: 'i', value: draft.label, disabled: !draft.showLabel, placeholder: 'Buy Me a Coffee', onChange: (e) => set({ label: e.target.value }) })
      ] }) }),
    jsx(Field, { key: 'hover', label: 'Hover text', hint: 'Tooltip shown when hovering over the button.',
      children: jsxs('div', { style: { display: 'flex', alignItems: 'center', gap: 8 }, children: [
        jsx(LabelCheck, { key: 'c', checked: !!draft.showHover, onChange: (v) => set({ showHover: v }), name: 'Show', label: 'Show the hover text' }),
        jsx(Input, { key: 'i', value: draft.hover, disabled: !draft.showHover, placeholder: 'Buy Me a Coffee', onChange: (e) => set({ hover: e.target.value }) })
      ] }) }),
    jsxs('div', { key: 'actions', style: { display: 'flex', gap: 8, alignItems: 'center' }, children: [
      jsx(DonationPreview, { key: 'p', draft }),
      jsx('span', { key: 'grow', style: { flex: 1 } }),
      jsx(Button, { key: 'test', size: 'sm', variant: 'ghost', disabled: !draft.url, onClick: () => openTopUp(ctx, { topUpUrl: draft.url }), children: 'Test link' }),
      jsx(Button, { key: 'save', size: 'sm', disabled: busy || !dirty, onClick: save, children: 'Save' })
    ] })
  ] })
}

function DonationPreview({ draft }) {
  const label = draft.label || 'Buy Me a Coffee'
  const icon = draft.icon === 'none' && !draft.showLabel ? 'coffee' : (draft.icon || 'coffee')
  return jsx('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, height: 24, padding: '0 8px', borderRadius: 5, border: '1px solid var(--ui-stroke-secondary)', fontSize: 11, color: 'var(--ui-text-secondary)' }, children: [
    icon === 'none' ? null : jsx(DonationIcon, { key: 'i', icon }),
    draft.showLabel ? jsx('span', { key: 't', children: label }) : null
  ].filter(Boolean) })
}

function SettingsPage({ ctx }) {
  const admin = useValue(adminState)
  const snap = useValue(state)
  const [cfg, setCfg] = useState(null)
  const [err, setErr] = useState('')
  const [editing, setEditing] = useState(null) // draft
  const [isNew, setIsNew] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const [fileText, setFileText] = useState('')

  const reload = useCallback(async () => {
    try {
      const c = await api(ctx, '/config')
      setCfg(c); setErr('')
    } catch (e) { setErr(e?.message || String(e)) }
  }, [ctx])

  useEffect(() => { void reload() }, [reload, admin.version])
  useEffect(() => { void fetchAll(ctx, { quiet: true }); const t = setInterval(() => { void fetchAll(ctx, { quiet: true }) }, 60000); return () => clearInterval(t) }, [ctx])

  if (err) {
    return jsx('div', { style: { padding: 16, fontSize: 12, color: 'var(--destructive)' }, children: `Backend unavailable: ${err} — make sure “credits-bar” is in plugins.enabled and the gateway was restarted.` })
  }
  if (!cfg) return jsx('div', { style: { padding: 16, fontSize: 12, color: 'var(--ui-text-tertiary)' }, children: 'Loading…' })

  const platforms = cfg.platforms || []
  const startAdd = () => { setEditing(emptyDraft()); setIsNew(true) }
  const startEdit = (p) => { setEditing(draftFromPlatform(p)); setIsNew(false) }
  const close = () => { setEditing(null); setIsNew(false) }

  const toggle = async (p, enabled) => {
    try {
      await api(ctx, `/config/platforms/${encodeURIComponent(p.id)}`, { method: 'PUT', body: { enabled } })
      await reload(); await fetchAll(ctx, { force: true }); bump()
    } catch (e) { host.notify({ kind: 'error', message: e?.message || String(e) }) }
  }
  const askDelete = (p) => setConfirm(p)
  const doDelete = async (p) => {
    setConfirm(null)
    try {
      await api(ctx, `/config/platforms/${encodeURIComponent(p.id)}`, { method: 'DELETE' })
      if (editing && editing.id === p.id) close()
      await reload(); await fetchAll(ctx, { force: true }); bump()
      host.notify({ kind: 'info', message: `${p.name} deleted` })
    } catch (e) { host.notify({ kind: 'error', message: e?.message || String(e) }) }
  }
  const move = async (idx, dir) => {
    const next = platforms.slice()
    const j = idx + dir
    if (j < 0 || j >= next.length) return
    ;[next[idx], next[j]] = [next[j], next[idx]]
    try {
      await api(ctx, '/config', { method: 'PUT', body: { settings: cfg.settings, platforms: next.map((p) => ({ ...p, settings: p.settings, options: p.options })) } })
      await reload(); bump()
    } catch (e) { host.notify({ kind: 'error', message: e?.message || String(e) }) }
  }
  const setSetting = async (patch) => {
    try {
      await api(ctx, '/config', { method: 'PUT', body: { settings: { ...cfg.settings, ...patch }, platforms: platforms.map((p) => ({ ...p })) } })
      await reload(); bump()
    } catch (e) { host.notify({ kind: 'error', message: e?.message || String(e) }) }
  }
  const exportConfig = () => {
    const copy = { settings: cfg.settings, platforms: platforms.map((p) => ({ ...p })) }
    setFileText(JSON.stringify(copy, null, 2))
  }
  const importConfig = async () => {
    try {
      const parsed = JSON.parse(fileText)
      await api(ctx, '/config', { method: 'PUT', body: { settings: parsed.settings || {}, platforms: parsed.platforms || [] } })
      await reload(); await fetchAll(ctx, { force: true }); bump(); setFileText('')
      host.notify({ kind: 'info', message: 'Configuration imported' })
    } catch (e) { host.notify({ kind: 'error', message: `Import failed: ${e?.message || e}` }) }
  }

  return jsxs('div', { style: { display: 'flex', flexDirection: 'column', gap: 18, padding: '8px 0 24px' }, children: [
    // Header + global
    jsxs('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 }, children: [
      jsx('div', { style: { fontSize: 13, fontWeight: 600 }, children: 'Platforms on the status bar' }),
      jsx('div', { style: { fontSize: 11.5, color: 'var(--ui-text-tertiary)' }, children: 'Each enabled platform is a logo chip on the right of the bottom bar. Clicking a chip opens that platform’s top-up page. API keys stay in Hermes-managed credential storage on the backend — the browser never sees them.' })
    ] }),

    // Platform list
    jsx('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 }, children: platforms.map((p, idx) => {
      const row = snap.balances[p.id]
      const isEditing = editing && !isNew && editing.id === p.id
      return jsxs('div', { key: p.id, style: { border: '1px solid var(--border)', borderRadius: 8, padding: isEditing ? 12 : 0, background: isEditing ? 'var(--card)' : 'transparent' }, children: [
        jsx('div', { style: { display: 'flex', alignItems: 'center', gap: 10, padding: isEditing ? '0 0 10px' : '8px 10px' }, children: [
          jsx(PlatformIcon, { platform: p, size: 20 }),
          jsxs('div', { style: { flex: 1, minWidth: 0 }, children: [
            jsxs('div', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600 }, children: [
              p.name,
              jsx(Badge, { variant: p.enabled === false ? 'muted' : 'default', children: p.enabled === false ? 'off' : p.adapter === 'none' ? 'link only' : 'on' })
            ] }),
            jsx('div', { style: { fontSize: 11, color: 'var(--ui-text-tertiary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, children: [
              ADAPTER_OPTIONS.find((a) => a.id === p.adapter)?.label || p.adapter,
              row?.status === 'ok' ? ` · live: ${formatValue(row, p)}` : row?.status === 'error' ? ` · ⚠ ${row.error}` : p.topUpUrl ? ` · ${p.topUpUrl}` : ''
            ].join('') })
          ] }),
          jsx(Switch, { checked: p.enabled !== false, onCheckedChange: (v) => toggle(p, v), 'aria-label': `Enable ${p.name}` }),
          jsx(Button, { variant: 'ghost', size: 'sm', disabled: idx === 0, onClick: () => move(idx, -1), title: 'Move up', children: '↑' }),
          jsx(Button, { variant: 'ghost', size: 'sm', disabled: idx === platforms.length - 1, onClick: () => move(idx, 1), title: 'Move down', children: '↓' }),
          jsx(Button, { variant: 'ghost', size: 'sm', onClick: () => (isEditing ? close() : startEdit(p)), children: isEditing ? 'Close' : 'Edit' })
        ] }),
        isEditing ? jsx('div', { children: jsx(PlatformEditor, {
          ctx, draft: editing, setDraft: setEditing, isNew: false, onCancel: close,
          onSaved: () => { close(); void reload() }, onDelete: () => askDelete(p)
        }) }) : null
      ] })
    }) }),

    jsxs('div', { style: { display: 'flex', gap: 8, alignItems: 'center' }, children: [
      jsx(Button, { size: 'sm', onClick: startAdd, disabled: !!editing, children: '+ Add platform' }),
      jsx(Button, { size: 'sm', variant: 'ghost', onClick: () => { void fetchAll(ctx, { force: true }); void reload() }, children: 'Refresh balances' }),
      jsx(Button, { size: 'sm', variant: 'ghost', onClick: () => { setConfirm({ reset: true }) }, children: 'Reset to defaults' })
    ] }),

    !isNew && editing ? null : null,

    // Add form
    editing && isNew ? jsxs('div', { style: { border: '1px solid var(--border)', borderRadius: 8, padding: 12, background: 'var(--card)', display: 'flex', flexDirection: 'column', gap: 10 }, children: [
      jsx('div', { style: { fontSize: 12.5, fontWeight: 600 }, children: 'New platform' }),
      jsx(PlatformEditor, { ctx, draft: editing, setDraft: setEditing, isNew: true, onCancel: close, onSaved: close }),
      jsx('div', { style: { fontStyle: 'italic', fontSize: 11, color: 'var(--ui-text-tertiary)' }, children: 'Note: Lovable works via its API on Business plans — on lower plans leave it as a link-only platform.' })
    ] }) : null,

    // Behaviour settings
    jsxs('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 }, children: [
      jsx('div', { style: { fontSize: 13, fontWeight: 600 }, children: 'Credits Bar behaviour' }),
      jsx(ListRow, { title: 'Refresh interval', description: 'How often balances are re-fetched while Hermes is open.', action: jsx(SegmentedControl, {
        value: String(cfg.settings?.refreshSeconds || 300), onChange: (v) => setSetting({ refreshSeconds: Number(v) }),
        options: [{ id: '60', label: '1 min' }, { id: '300', label: '5 min' }, { id: '900', label: '15 min' }, { id: '1800', label: '30 min' }]
      }) }),
      jsx(ToggleRow, { checked: !!cfg.settings?.showZero, onChange: (v) => setSetting({ showZero: v }), label: 'Show zero balances', description: 'When off, a platform at 0 shows its icon with no number.' })
    ] }),

    // Donation button
    jsx(DonationCard, { key: 'donation', ctx, cfg, reload }),

    // Share / import
    jsxs('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 }, children: [
      jsx('div', { style: { fontSize: 13, fontWeight: 600 }, children: 'Share or back up this setup' }),
      jsx('div', { style: { fontSize: 11.5, color: 'var(--ui-text-tertiary)' }, children: 'Export the platform list as JSON (contains no keys — keys stay in each user’s own .env). Another Hermes user can paste it here to get the same layout, then add their own keys.' }),
      jsx(Textarea, { value: fileText, onChange: (e) => setFileText(e.target.value), rows: 6, placeholder: 'Click Export, or paste someone else’s JSON here and press Import', style: { fontFamily: 'monospace', fontSize: 11 } }),
      jsxs('div', { style: { display: 'flex', gap: 8 }, children: [
        jsx(Button, { size: 'sm', variant: 'ghost', onClick: exportConfig, children: 'Export JSON' }),
        jsx(Button, { size: 'sm', disabled: !fileText.trim(), onClick: importConfig, children: 'Import JSON' })
      ] })
    ] }),

    jsx(ConfirmDialog, {
      open: !!confirm,
      onClose: () => setConfirm(null),
      title: confirm?.reset ? 'Reset Credits Bar to defaults?' : `Delete ${confirm?.name || ''}?`,
      description: confirm?.reset
        ? 'This removes all custom platforms and restores Kie.ai, Lovable, Claude, ChatGPT and Gemini.'
        : 'The platform is removed from the status bar. Its provider credentials remain managed by Hermes.',
      confirmLabel: confirm?.reset ? 'Reset' : 'Delete',
      destructive: true,
      onConfirm: async () => {
        if (confirm?.reset) {
          setConfirm(null)
          try { await api(ctx, '/config/reset', { method: 'POST' }); await reload(); await fetchAll(ctx, { force: true }); bump() } catch (e) { host.notify({ kind: 'error', message: e?.message || String(e) }) }
        } else if (confirm) await doDelete(confirm)
      }
    }),

    jsx('div', {
      key: 'footer',
      style: { paddingTop: 10, borderTop: '1px solid var(--ui-stroke-secondary)', textAlign: 'center', fontSize: 11.5, color: 'var(--ui-text-tertiary)' },
      children: jsx('a', {
        href: DONATION_URL_DEFAULT,
        onClick: (e) => { e.preventDefault(); openLink(ctx, e.currentTarget.href) },
        style: { textDecoration: 'underline' },
        children: 'Developed by: TreasureLight Media - Chris van der Westhuizen - Buy Me a Coffee'
      })
    })
  ] })
}

export default {
  id: ID,
  name: 'Credits Bar',
  description:
    'AI platform credit balances in the Hermes Desktop status bar. One icon chip per service: Kie.ai shows a live balance; Lovable, Claude, ChatGPT and Gemini link to their top-up pages. Click a chip to open that platform\'s top-up page, or add, rename, re-icon, disable or delete any platform in Settings ▸ Plugins ▸ Credits Bar.',
  defaultEnabled: false,
  register(ctx) {
    ctx.register({
      id: 'bar',
      area: 'statusBar.right',
      order: 150,
      render: () => jsx(CreditsBar, { ctx })
    })

    if (ctx.registerSettingsPage) {
      ctx.registerSettingsPage({
        id: 'settings',
        title: 'Credits Bar',
        icon: 'wallet',
        order: 60,
        render: () => jsx(SettingsPage, { ctx })
      })
    }
  }
}