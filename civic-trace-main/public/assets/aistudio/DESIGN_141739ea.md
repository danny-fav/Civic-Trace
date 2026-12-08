---
name: CivicTrace Design System
colors:
  surface: '#f8f9ff'
  surface-dim: '#cbdbf5'
  surface-bright: '#f8f9ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#eff4ff'
  surface-container: '#e5eeff'
  surface-container-high: '#dce9ff'
  surface-container-highest: '#d3e4fe'
  on-surface: '#0b1c30'
  on-surface-variant: '#43474d'
  inverse-surface: '#213145'
  inverse-on-surface: '#eaf1ff'
  outline: '#74777e'
  outline-variant: '#c3c6ce'
  surface-tint: '#49607c'
  primary: '#00152a'
  on-primary: '#ffffff'
  primary-container: '#102a43'
  on-primary-container: '#7a92b0'
  inverse-primary: '#b0c9e8'
  secondary: '#006a63'
  on-secondary: '#ffffff'
  secondary-container: '#90f4e9'
  on-secondary-container: '#007169'
  tertiary: '#031523'
  on-tertiary: '#ffffff'
  tertiary-container: '#192a39'
  on-tertiary-container: '#8092a3'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#d1e4ff'
  primary-fixed-dim: '#b0c9e8'
  on-primary-fixed: '#011d35'
  on-primary-fixed-variant: '#314863'
  secondary-fixed: '#90f4e9'
  secondary-fixed-dim: '#73d7cd'
  on-secondary-fixed: '#00201d'
  on-secondary-fixed-variant: '#00504a'
  tertiary-fixed: '#d2e4f8'
  tertiary-fixed-dim: '#b7c8db'
  on-tertiary-fixed: '#0b1d2b'
  on-tertiary-fixed-variant: '#384958'
  background: '#f8f9ff'
  on-background: '#0b1c30'
  surface-variant: '#d3e4fe'
typography:
  display-lg:
    fontFamily: Inter
    fontSize: 3rem
    fontWeight: '700'
    lineHeight: 3.5rem
    letterSpacing: -0.025em
  display-lg-mobile:
    fontFamily: Inter
    fontSize: 2.25rem
    fontWeight: '700'
    lineHeight: 2.75rem
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Inter
    fontSize: 2rem
    fontWeight: '600'
    lineHeight: 2.5rem
    letterSpacing: -0.015em
  headline-lg-mobile:
    fontFamily: Inter
    fontSize: 1.5rem
    fontWeight: '600'
    lineHeight: 2rem
    letterSpacing: -0.01em
  headline-md:
    fontFamily: Inter
    fontSize: 1.25rem
    fontWeight: '600'
    lineHeight: 1.75rem
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Inter
    fontSize: 1.125rem
    fontWeight: '600'
    lineHeight: 1.5rem
    letterSpacing: 0em
  body-lg:
    fontFamily: Inter
    fontSize: 1.125rem
    fontWeight: '400'
    lineHeight: 1.75rem
    letterSpacing: 0em
  body-md:
    fontFamily: Inter
    fontSize: 1rem
    fontWeight: '400'
    lineHeight: 1.5rem
    letterSpacing: 0em
  body-sm:
    fontFamily: Inter
    fontSize: 0.875rem
    fontWeight: '400'
    lineHeight: 1.25rem
    letterSpacing: 0.005em
  label-md:
    fontFamily: Inter
    fontSize: 0.875rem
    fontWeight: '500'
    lineHeight: 1.25rem
    letterSpacing: 0.01em
  label-sm:
    fontFamily: Inter
    fontSize: 0.75rem
    fontWeight: '600'
    lineHeight: 1rem
    letterSpacing: 0.03em
  data-metric:
    fontFamily: Inter
    fontSize: 1.5rem
    fontWeight: '700'
    lineHeight: 2rem
    letterSpacing: -0.02em
rounded:
  sm: 0.125rem
  DEFAULT: 0.25rem
  md: 0.375rem
  lg: 0.5rem
  xl: 0.75rem
  full: 9999px
spacing:
  gutter: 1rem
  gutter-tablet: 1.5rem
  gutter-desktop: 2rem
  margin: 1rem
  margin-tablet: 2rem
  margin-desktop: 3rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2.5rem
---

## Brand & Style

This design system establishes an authoritative, accessible, and radically transparent digital framework for civic accountability in Nigeria. The platform bridges everyday citizens, investigative monitors, and government agencies. Visual clarity, high legibility across varied device tiers, and uncompromising structural integrity take precedence over ornamental trends.

### Tone & Personality
- **Trustworthy & Authoritative:** Evokes institutional credibility without bureaucratic friction. The UI mirrors high-integrity public registries and editorial journalism.
- **Action-Oriented & Empowering:** Reporting mechanisms and civic actions feel immediate, clear, and consequential.
- **Inclusive & Resilient:** Engineered for performant utility on low-bandwidth networks, variable mobile displays, and high-glare environments.

### Design Movement: Modern Civic Precision
A disciplined combination of **Functional Minimalism** and **Information Architecture-driven Data Density**. Visual noise is eliminated; hierarchy relies on precise spatial distribution, razor-thin structural borders (`1px`), clean tabular data alignment, and purposeful contextual status signals.

## Colors

The palette leverages contrast to communicate gravity and state. Interactive focus is strictly preserved for civic engagement actions, while the core canvas remains quiet, structured, and legible under direct sunlight.

### Light Mode Baseline
- **Primary Canvas:** `#F5F7F8` (Off-white, reduces ocular fatigue compared to pure white).
- **Surface Elevation:** `#FFFFFF` (Pure white containers, cards, and modal sheets).
- **Primary Ink (Headings & Key Structures):** `#102A43` (Deep Navy).
- **Body & Structural Neutrals:** `#263746` (Slate) for high-contrast reading text, `#64748B` (Charcoal) for secondary metadata and timestamps.
- **Accent & Primary Actions:** `#168C83` (Vibrant Teal) for primary action triggers, engagement voting, and verified badges.
- **Borders & Partitions:** `#E2E8F0` for crisp boundaries.

### Dark Mode Adaptation
- **Background Canvas:** `#101820`
- **Surface Layer:** `#192630`
- **Primary Text:** `#F2F6F8`
- **Secondary Text:** `#A6B4BF`
- **Interactive Accent:** `#35B8A9`
- **Structural Borders:** `#30414D`

### 7-Step Civic Status Palette
To prevent misinterpretation of accountability workflows, the seven lifecycle states have fixed, semantic token pairings (Background / Text / Border):
1. **Submitted:** `#F1F5F9` / `#475569` / `#CBD5E1` (Neutral Archive)
2. **Under Review:** `#EFF6FF` / `#1D4ED8` / `#BFDBFE` (Inquiry Blue)
3. **Needs Information:** `#FFFBEB` / `#B45309` / `#FDE68A` (Attention Amber)
4. **Accepted:** `#F0FDF4` / `#15803D` / `#BBF7D0` (Approval Mint)
5. **In Progress:** `#F5F3FF` / `#6D28D9` / `#DDD6FE` (Execution Violet)
6. **Resolved:** `#ECFDF5` / `#047857` / `#A7F3D0` (Resolution Green)
7. **Rejected:** `#FEF2F2` / `#B91C1C` / `#FECACA` (Dismissal Red)

## Typography

The typographic hierarchy uses **Inter** across all UI layers. For statistics, accountability tracking, budget amounts, and verification timestamps, `font-variant-numeric: tabular-nums` is required to ensure alignment in data tables and verification timelines.

### Implementation Principles
- **Weight Restraint:** Weights are restricted to `400` (Regular), `500` (Medium), `600` (Semi-Bold), and `700` (Bold). Headings prioritize `600` rather than ultra-heavy weights to keep interfaces calm and institutional.
- **Editorial Legibility:** Long-form civic dispute details and official responses enforce a strict 65-character maximum line length (`max-w-prose`) with a `1.5` to `1.75` line height to maximize scannability.

## Layout & Spacing

This design system uses a strictly bounded, responsive fluid grid anchored by an 8pt base grid rhythm (with a 4pt micro-step for compact badges and indicators).

### Breakpoints & Canvas Bounds
- **Mobile (<640px):** 4-column layout, `margin`: `1rem` (16px), `gutter`: `1rem`. Full-width card stack.
- **Tablet (640px – 1023px):** 8-column layout, `margin-tablet`: `2rem` (32px), `gutter-tablet`: `1.5rem` (24px). Split view for list/detail browsing.
- **Desktop (≥1024px):** 12-column layout, `margin-desktop`: `3rem` (48px), `gutter-desktop`: `2rem` (32px), constrained to a maximum content width of `1280px` centered on the viewport.

### Spatial Discipline
Internal component spacing follows strict containment rules:
- Component micro-elements (icons next to labels, status dots): `space-xs` (4px) or `space-sm` (8px).
- Internal form and card paddings: `space-md` (16px) on mobile scaling to `space-lg` (24px) on desktop.
- Structural section separations: `space-xl` (40px).

## Elevation & Depth

To reinforce accountability, stability, and speed, this design system avoids multi-layer ambient blur, excessive drop shadows, and simulated lighting models. Depth is established through **tonal separation** paired with **precise, low-contrast structural borders**.

### Layer Tiers
- **Tier 0 (Canvas):** Ground level (`#F5F7F8` in light mode, `#101820` in dark mode). Structural base for background grids and split panes.
- **Tier 1 (Surface Containers):** Pure white `#FFFFFF` (or `#192630` in dark mode) surrounded by a crisp `1px solid #E2E8F0` border. Used for incident cards, tracking sheets, feed modules, and data tables.
- **Tier 2 (Sticky Headers & Navigation):** Solid surface matching Tier 1 with an anchor border: `border-b: 1px solid #E2E8F0`. No drop shadow.
- **Tier 3 (Floating Overlays & Action Sheets):** Modals, confirmation dialogs, and popovers maintain the `1px solid #E2E8F0` perimeter border and add a single, restrained ambient shadow: `box-shadow: 0 10px 15px -3px rgba(16, 42, 67, 0.08), 0 4px 6px -4px rgba(16, 42, 67, 0.04)`.

## Shapes

The design system enforces a **Soft (Level 1)** corner geometry. Rounded corners remain modest to preserve a dependable, serious civic-utility aesthetic.

### Corner Radii Tokens
- **Default (0.25rem / 4px):** Applied to form inputs, utility buttons, inline code, status tags, verification chips, and data table headers.
- **Large (0.5rem / 8px):** Applied to container cards, modal dialogs, map floating panels, and full-screen sheets.
- **Extra Large (0.75rem / 12px):** Reserved for hero search surfaces and large media preview viewports.
- **Circular (9999px):** Avatars, step status numbers in linear timelines, and icon-only utility toggles.

## Components

### Buttons
- **Primary:** Background `#168C83`, text `#FFFFFF`, radius `4px`, padding `0.625rem 1.25rem`. Hover: `#12716A`. Focus: visible ring with `2px` offset (`#168C83`).
- **Secondary (Institutional):** Background `#102A43`, text `#FFFFFF`, radius `4px`, padding `0.625rem 1.25rem`. Hover: `#1B3B5D`.
- **Outline (Civic Support/Upvote):** Background `transparent`, border `1px solid #CBD5E1`, text `#263746`. Active/Supported state transitions to border `#168C83`, background `#F0FDFA`, text `#168C83`.
- **Destructive:** Background `#FEF2F2`, border `1px solid #FECACA`, text `#B91C1C`. Hover: `#FEE2E2`.

### Status Badges & Chips
- Badges render with `rounded-sm` (4px), uppercase tracking (`0.03em`), font size `0.75rem`, weight `600`, and horizontal padding `0.5rem`, vertical padding `0.25rem`.
- Must match the explicit 7-Step Status System tokens. A `6px` solid status circle precedes the label text for immediate visual accessibility.

### Input Fields & Selectors
- Background `#FFFFFF` (dark mode `#192630`), border `1px solid #CBD5E1`, border-radius `4px`, text `#102A43`. Padding `0.625rem 0.875rem`.
- Focus state: Border color changes to `#168C83` with a zero-offset box-shadow of `0 0 0 1px #168C83`.
- Helper text and error messages sit strictly below the field using `label-sm`. Errors display `#B91C1C` with an accompanying warning icon.

### Cards (Incident & Accountability Reports)
- Surface: `#FFFFFF`, border: `1px solid #E2E8F0`, border-radius `8px`, padding `1.25rem`.
- Divided internally by structural lines rather than spacing alone: card metadata footer uses `border-t: 1px solid #F1F5F9`.
- Hover behavior: For clickable incident items, the border darkens to `#CBD5E1` with no positional shift or zoom transforms.

### Verification & Progress Tracker (Nigeria Civic Trace Timeline)
- Linear chronological timeline: `2px` vertical connecting spine (`#E2E8F0`).
- Checkpoint nodes: `24px` circles with tabular step numbers. Completed steps fill with `#168C83` and a white checkmark. Current active step pulses with an outer ring of `#CCFBF1`. Pending steps render with neutral surface `#F1F5F9` and text `#64748B`.
- Each step features a mandatory timestamp, public actor identification label, and public evidence attachment drawer.

### Checkboxes & Radio Controls
- Base: `16px x 16px`, border `1.5px solid #64748B`, corner radius `2px` for checkboxes, `9999px` for radios.
- Checked state: Background `#168C83`, border-color `#168C83`. Indicator icon in crisp white `#FFFFFF`.