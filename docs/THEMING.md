# UI theming

The UI uses Tailwind CSS. Colors, fonts and animations live in `tailwind.config.js`. The operations console primitives live in `src/index.css`. Vite embeds `VITE_APP_NAME`, `VITE_APP_SUBTITLE` and `VITE_BMC_HOST_SUFFIX` at build time; static branding is in `index.html` and `public/favicon/`.

## Surfaces

`src/App.tsx` sets `document.body.dataset.surface` to `login` before sign-in and `ops` after. The login surface is branded and decorative. The `ops` surface is dense, flat and built for desktop scanning. Keep that split when adding screens.

## Themes

Dark is the default. The theme toggle sets `dark` or `light` on `<html>` and stores the choice in `localStorage.theme`. Tailwind uses `darkMode: 'class'`, and a custom `light:` variant matches `.light &`.

| Token | Dark | Light (`enterprise-light-*`) |
| --- | --- | --- |
| 900 background | `#0A1628` | `#F3F6FC` |
| 800 | `#162236` | `#FFFFFF` surface |
| 700 surface | `#1E2A3E` | `#E8EEF8` |
| 600 hover/border | `#2B3A52` | `#C6D2E6` |
| 500 accent | `#4B8BF7` | `#4B8BF7` |
| 400 light accent | `#7BA7F9` | `#7BA7F9` |

Status colors are `status-success` `#22C55E`, `status-warning` `#F59E0B` and `status-error` `#EF4444`. Use theme and status tokens rather than raw hex values.

## Action colors

Host actions keep one meaning everywhere: row actions, quick actions, host detail and confirmation dialogs.

| Action | Meaning |
| --- | --- |
| Open | positive / success |
| Close | caution / warning |
| Monitor | intervention / info |
| Requeue | neutral / supporting |

## Console primitives

Build authenticated screens from the `.ops-*` classes in `src/index.css`, such as `.ops-shell`, `.ops-topbar`, `.ops-sidebar`, `.ops-panel`, `.ops-metric-card`, `.ops-table`, `.ops-button-primary`, `.ops-button-secondary`, `.ops-button-ghost`, `.ops-banner`, `.ops-empty-state`, `.ops-chip` and `.ops-badge-*`. Keep surfaces flatter than the login screen and avoid decorative gradients on authenticated screens.

Custom animations: `animate-fade-in`, `animate-slide-in`, `animate-slide-up`, `animate-scale-in`, `animate-shimmer`, `animate-flow` and `animate-pulse-slow`. Skeleton loaders are in `src/components/skeletons/`.

## Review checklist

- Dark and light themes both stay readable, with visible keyboard focus.
- Action colors keep the meanings above.
- Selected state is visible without being loud.
- Empty states do not look like broken screens.
- Long-running actions show progress.
- Embedded panels such as Reports match the shell.
- Icon-only buttons have an `aria-label`; errors use `role="alert"`.
