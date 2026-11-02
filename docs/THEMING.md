# UI Theming & Styling Guide

## Overview

LSF-WebManage uses a modern, professional design system built on Tailwind CSS with a custom enterprise color palette. The theme emphasizes clarity, usability, and accessibility while maintaining a sophisticated enterprise aesthetic.

**Styling Approach**: Tailwind utility-first CSS  
**Configuration**: `tailwind.config.js`  
**Build System**: PostCSS with Vite

### Authenticated Surface Model

The login surface and the authenticated operations console intentionally use different visual treatments:

- `login` surface:
  - branded
  - atmospheric
  - more decorative
- `ops` surface:
  - denser
  - flatter
  - operational
  - optimized for desktop scanning

This split is controlled through `document.body.dataset.surface` in `src/App.tsx`.

---

## Color System

### Enterprise Color Palette

The system uses a carefully designed dark theme with blue accents:

#### Dark Mode Colors (Default)

```javascript
// In tailwind.config.js
colors: {
  enterprise: {
    900: '#0A1628',  // Deepest background
    800: '#162236',  // Primary navy background
    700: '#1E2A3E',  // Surface/card background
    600: '#2B3A52',  // Hover/interactive elements
    500: '#4B8BF7',  // Primary accent blue
    400: '#7BA7F9',  // Light accent blue
  }
}
```

**Usage Examples**:
- `bg-enterprise-900` - Main page background
- `bg-enterprise-700` - Card/component surfaces
- `text-enterprise-500` - Primary accent text/icons
- `hover:bg-enterprise-600` - Interactive hover states

#### Light Mode Colors

```javascript
colors: {
  enterprise: {
    light: {
      900: '#FFFFFF',  // Background
      800: '#F8FAFC',  // Surface
      700: '#F1F5F9',  // Surface alt
      600: '#E2E8F0',  // Hover
      500: '#4B8BF7',  // Primary (same)
      400: '#7BA7F9',  // Secondary (same)
    }
  }
}
```

**Activation**: Add `light` class to parent element:
```tsx
<div className="light">
  <div className="bg-enterprise-light-900 text-slate-800">
    Light mode content
  </div>
</div>
```

### Status Colors

Semantic colors for system states:

```javascript
colors: {
  status: {
    success: '#22C55E',  // Green
    warning: '#F59E0B',  // Amber
    error: '#EF4444',    // Red
  }
}
```

**Usage**:
```tsx
<span className="text-status-success">Running</span>
<span className="text-status-warning">Pending</span>
<span className="text-status-error">Failed</span>
```

### Text Colors

**Dark Mode**:
- Primary text: `text-slate-100`, `text-slate-200`
- Secondary text: `text-slate-400`, `text-enterprise-400`
- Muted text: `text-slate-500`, `text-slate-600`

**Light Mode**:
- Primary text: `text-slate-800`, `text-slate-900`
- Secondary text: `text-slate-600`
- Muted text: `text-slate-500`

---

## Typography

### Font Families

```javascript
fontFamily: {
  sans: ['Inter var', 'system-ui', 'sans-serif'],
  display: ['Cal Sans', 'Inter var', 'system-ui', 'sans-serif'],
}
```

**Usage**:
- Body text: Default (`font-sans`)
- Headings: `font-display`
- Code/monospace: Browser default

### Font Sizes

Standard Tailwind scale used:
- `text-xs` - 12px
- `text-sm` - 14px
- `text-base` - 16px (default)
- `text-lg` - 18px
- `text-xl` - 20px
- `text-2xl` - 24px
- `text-3xl` - 30px
- `text-4xl` - 36px

---

## Component Patterns

### Buttons

The authenticated shell uses semantic action coloring instead of a single neutral button style for all operations.

#### Operational Action Semantics

- `Open`: positive / success
- `Close`: caution / warning
- `Monitor`: intervention / info
- `Requeue`: neutral / supporting

These meanings must stay consistent across:
- row actions
- selected-host quick actions
- host detail actions
- review and confirmation flows

**Primary Button**:
```tsx
<button className="px-4 py-2 bg-enterprise-500 text-white rounded-md hover:bg-enterprise-600 focus:outline-none focus:ring-2 focus:ring-enterprise-500 focus:ring-opacity-50 transition-colors duration-200">
  Action
</button>
```

**Secondary Button**:
```tsx
<button className="px-4 py-2 bg-enterprise-700 text-slate-200 rounded-md hover:bg-enterprise-600 focus:outline-none focus:ring-2 focus:ring-enterprise-500 transition-colors duration-200">
  Cancel
</button>
```

**Danger Button**:
```tsx
<button className="px-4 py-2 bg-status-error text-white rounded-md hover:bg-red-600 focus:outline-none focus:ring-2 focus:ring-status-error transition-colors duration-200">
  Delete
</button>
```

### Input Fields

**Text Input**:
```tsx
<input
  type="text"
  className="w-full px-3 py-2 bg-enterprise-700 border border-enterprise-600 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-enterprise-500 focus:border-enterprise-500 transition-all duration-200"
  placeholder="Enter value..."
/>
```

**Textarea**:
```tsx
<textarea
  className="w-full px-3 py-2 bg-enterprise-700 border border-enterprise-600 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-enterprise-500 resize-none transition-all duration-200"
  rows={4}
/>
```

### Cards

**Standard Card**:
```tsx
<div className="bg-enterprise-700 rounded-lg shadow-lg p-6">
  <h3 className="text-xl font-semibold text-slate-100 mb-4">Card Title</h3>
  <p className="text-slate-300">Card content...</p>
</div>
```

**Hover Card**:
```tsx
<div className="bg-enterprise-700 rounded-lg shadow-lg p-6 hover:bg-enterprise-600 transition-colors duration-200 cursor-pointer">
  Interactive card content
</div>
```



### Tables

```tsx
<table className="min-w-full divide-y divide-enterprise-600">
  <thead className="bg-enterprise-800">
    <tr>
      <th className="px-6 py-3 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
        Header
      </th>
    </tr>
  </thead>
  <tbody className="bg-enterprise-700 divide-y divide-enterprise-600">
    <tr className="hover:bg-enterprise-600 transition-colors duration-150">
      <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-200">
        Data
      </td>
    </tr>
  </tbody>
</table>
```

---

## Operations Console Primitives

The redesigned authenticated shell is built on reusable primitives defined in `src/index.css`.

Primary primitives:
- `.ops-shell`
- `.ops-topbar`
- `.ops-sidebar`
- `.ops-panel`
- `.ops-metric-card`
- `.ops-table`
- `.ops-button-primary`
- `.ops-button-secondary`
- `.ops-button-ghost`
- `.ops-banner`
- `.ops-empty-state`
- `.ops-chip`

Design intent:
- keep surfaces flatter than the login screen
- keep density high enough for real operator workflows
- make state chips, actions, and warnings visually distinct
- avoid decorative gradients and effects on authenticated screens unless they improve hierarchy

## Review Requirements

When changing authenticated styles, verify:
- dark and light themes both remain readable
- button color meaning stays stable
- selected state is visible without becoming visually loud
- empty states do not look like broken screens
- long-running actions display progress clearly
- legacy embedded components, especially `Reports`, do not clash with the shell visually

## Animations

### Transitions

**Standard Transitions**:
```javascript
transitionTimingFunction: {
  'bounce-in': 'cubic-bezier(0.68, -0.55, 0.265, 1.55)',
  'smooth': 'cubic-bezier(0.4, 0, 0.2, 1)',
}
```

**Usage**:
```tsx
<div className="transition-all duration-200 ease-smooth">
  Content
</div>
```

### Keyframe Animations

**Fade In**:
```tsx
<div className="animate-fade-in">
  Fading in content
</div>
```

**Slide In**:
```tsx
<div className="animate-slide-in">
  Sliding in content
</div>
```

**Shimmer Effect**:
```tsx
<div className="animate-shimmer bg-gradient-shimmer">
  Loading shimmer
</div>
```

**Available Animations**:
- `animate-fade-in` - 0.3s fade in
- `animate-slide-in` - 0.3s slide from bottom
- `animate-slide-up` - 0.2s slide up
- `animate-scale-in` - 0.2s scale from 95% to 100%
- `animate-shimmer` - 2.5s repeating shimmer
- `animate-pulse-slow` - 8s slow pulse

---

## Backgrounds & Gradients

### Gradient Backgrounds

```javascript
backgroundImage: {
  'gradient-enterprise': 'linear-gradient(135deg, var(--tw-gradient-stops))',
  'gradient-radial': 'radial-gradient(var(--tw-gradient-stops))',
  'gradient-shimmer': 'linear-gradient(90deg, transparent, rgba(75, 139, 247, 0.08), transparent)',
  'grid-dark': 'linear-gradient(to right, rgba(75, 139, 247, 0.1) 1px, transparent 1px), linear-gradient(to bottom, rgba(75, 139, 247, 0.1) 1px, transparent 1px)',
  'glow-dark': 'radial-gradient(circle at 50% 0%, rgba(75, 139, 247, 0.15), transparent 60%), radial-gradient(circle at 0% 100%, rgba(75, 139, 247, 0.15), transparent 60%)',
}
```

**Usage**:
```tsx
<div className="bg-gradient-enterprise from-enterprise-800 to-enterprise-900">
  Gradient background
</div>

<div className="bg-grid-dark">
  Grid pattern background
</div>
```

### Shadow System

**Enterprise Shadows**:
```javascript
boxShadow: {
  'enterprise': '0 4px 20px -2px rgba(75, 139, 247, 0.15)',
  'enterprise-lg': '0 8px 30px -4px rgba(75, 139, 247, 0.2)',
}
```

**Usage**:
```tsx
<div className="shadow-enterprise">Standard shadow</div>
<div className="shadow-enterprise-lg">Large shadow</div>
```

---

## Responsive Design

### Breakpoints

Standard Tailwind breakpoints:
- `sm`: 640px
- `md`: 768px
- `lg`: 1024px
- `xl`: 1280px
- `2xl`: 1536px

**Usage**:
```tsx
<div className="px-4 sm:px-6 lg:px-8">
  Responsive padding
</div>

<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
  Responsive grid
</div>
```

### Mobile-First Approach

```tsx
{/* Mobile: stack vertically, Desktop: side by side */}
<div className="flex flex-col lg:flex-row gap-4">
  <div>Left</div>
  <div>Right</div>
</div>

{/* Mobile: full width, Desktop: fixed width */}
<div className="w-full lg:w-96">
  Content
</div>
```

---

## Dark Mode Implementation

### Configuration

```javascript
// In tailwind.config.js
darkMode: 'class',  // Class-based dark mode
```

**Activation**:
```tsx
<html className="dark">
  {/* Dark mode active */}
</html>
```

### Dark Mode Utilities

```tsx
<div className="bg-white dark:bg-enterprise-900 text-black dark:text-white">
  Adapts to dark mode
</div>
```

**Note**: Current implementation defaults to dark mode. Light mode support exists via `.light` class on parent elements.

---

## Auto-Refresh Visual System

### Loading States

**Spinner**:
```tsx
<div className="animate-spin rounded-full h-8 w-8 border-b-2 border-enterprise-500"></div>
```

**Skeleton Loaders**: See `src/components/skeletons/`

### Refresh Indicators

**Auto-refresh Active**:
```tsx
<div className="flex items-center gap-2 text-sm text-slate-400">
  <div className="w-2 h-2 bg-enterprise-500 rounded-full animate-pulse"></div>
  <span>Auto-refresh active (90s)</span>
</div>
```

**Last Updated**:
```tsx
<div className="text-xs text-slate-500">
  Last updated: {new Date().toLocaleTimeString()}
</div>
```

---

## Accessibility

### Color Contrast

All color combinations meet **WCAG AA** standards:
- Text on enterprise-900: Uses slate-100/200 (AAA)
- Text on enterprise-700: Uses slate-100/200 (AA)
- Status colors: High contrast against dark backgrounds

### Focus States

All interactive elements include visible focus indicators:

```tsx
<button className="focus:outline-none focus:ring-2 focus:ring-enterprise-500 focus:ring-offset-2 focus:ring-offset-enterprise-900">
  Accessible button
</button>
```

### Screen Reader Support

```tsx
<button aria-label="Close modal" className="...">
  <X className="w-5 h-5" />
</button>

<div role="alert" aria-live="polite">
  {errorMessage}
</div>
```

---

## Build Configuration

### PostCSS Configuration

**File**: `postcss.config.js`

```javascript
export default {
  plugins: [
    require('postcss-import'),     // @import support
    require('postcss-nesting'),    // Nested CSS rules
    require('tailwindcss'),        // Tailwind processing
    require('autoprefixer'),       // Browser prefixes
  ],
};
```

### Tailwind Configuration

**File**: `tailwind.config.js`

```javascript
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: { /* custom colors */ },
      fontFamily: { /* custom fonts */ },
      animation: { /* custom animations */ },
      // ... other extensions
    },
  },
  plugins: [
    function({ addVariant }) {
      addVariant('light', '.light &');
    }
  ],
};
```

### CSS Entry Point

**File**: `src/index.css`

```css
@tailwind base;
@tailwind components;
@tailwind utilities;

/* Global styles */
@layer base {
  html {
    @apply bg-enterprise-900 text-slate-100;
  }
}

/* Custom components */
@layer components {
  .btn-primary {
    @apply px-4 py-2 bg-enterprise-500 text-white rounded-md hover:bg-enterprise-600 transition-colors;
  }
}
```

---

## Best Practices

### Utility-First Approach

**Do**:
```tsx
<div className="flex items-center justify-between p-4 bg-enterprise-700 rounded-lg">
  Content
</div>
```

**Don't**:
```css
/* Avoid custom CSS when utilities work */
.custom-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1rem;
  background-color: #1E2A3E;
  border-radius: 0.5rem;
}
```

### Color Usage

1. **Use Theme Colors**: Always use `enterprise.*` and `status.*` colors
2. **Opacity for Variation**: Use `/20`, `/50`, `/80` for transparency
3. **Semantic Naming**: Use status colors semantically (success/warning/error)

### Responsive Design

1. **Mobile First**: Start with mobile layout, add breakpoints for larger screens
2. **Consistent Spacing**: Use spacing scale (4, 8, 12, 16, 24, 32...)
3. **Test All Breakpoints**: Verify layout at all standard breakpoints

### Performance

1. **Purge Unused**: Tailwind JIT removes unused utilities
2. **Avoid Complex Gradients**: Use simple gradients for better performance
3. **Optimize Images**: Use appropriate formats and sizes
4. **Minimize Custom CSS**: Leverage Tailwind utilities

---

## Troubleshooting

### Styles Not Applying

**Issue**: Tailwind classes not working

**Solutions**:
1. Verify class name spelling
2. Check `content` array in `tailwind.config.js`
3. Restart Vite dev server
4. Clear build cache: `rm -rf node_modules/.vite`

### Dark Mode Not Working

**Issue**: Dark mode classes not applying

**Solutions**:
1. Verify `darkMode: 'class'` in config
2. Add `dark` class to `<html>` element
3. Check parent element classes

### Custom Colors Not Available

**Issue**: Custom color classes not recognized

**Solutions**:
1. Verify `extend.colors` in `tailwind.config.js`
2. Restart Vite dev server
3. Check for typos in color names

---

## Future Enhancements

### Planned Features
- Light mode polish and refinement
- Additional color themes (blue, green, purple)
- Advanced animation library
- Component library documentation
- Storybook integration

### Under Consideration
- CSS-in-JS migration
- Theme switcher UI component
- User preference persistence
- High contrast mode
- Reduced motion support

---

**Last Updated**: October 2025  
**Tailwind Version**: 3.4.1  
**PostCSS Version**: 8.4.35
