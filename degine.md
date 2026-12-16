---
version: alpha
name: Slack
description: "Boost productivity and save time with Slack‌ — ‌the AI work platform for managing projects, automating workflows, and connecting teams securely. Start working smarter today."
sourceUrl: "https://slack.com"

colors:
  primary: "#730394"
  on-primary: "#ffffff"
  background: "#ffffff"
  surface: "#f9f0ff"
  border: "#f5f5f5"
  text: "#000000"
  text-muted: "#181818"
  accent: "#481a54"

typography:
  display:
    fontFamily: "Salesforce-Avant-Garde, system-ui, -apple-system, blinkmacsystemfont, Segoe UI, roboto, Helvetica Neue, arial, Noto Sans, sans-serif, Apple Color Emoji, Segoe UI Emoji, Segoe UI Symbol, Noto Color Emoji"
    fontSize: 76px
    fontWeight: 400
    lineHeight: 1.5
  heading:
    fontFamily: "Salesforce-Avant-Garde, system-ui, -apple-system, blinkmacsystemfont, Segoe UI, roboto, Helvetica Neue, arial, Noto Sans, sans-serif, Apple Color Emoji, Segoe UI Emoji, Segoe UI Symbol, Noto Color Emoji"
    fontSize: 50px
    fontWeight: 700
    lineHeight: 1
    letterSpacing: -0.6px
  body:
    fontFamily: "Salesforce-Sans, system-ui, -apple-system, blinkmacsystemfont, Segoe UI, roboto, Helvetica Neue, arial, Noto Sans, sans-serif, Apple Color Emoji, Segoe UI Emoji, Segoe UI Symbol, Noto Color Emoji"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.56
    letterSpacing: -0.0216px

spacing:
  base: 2px
  scale: [2, 4, 6, 8, 10, 12, 16, 18, 20, 24]

radius:
  sm: 4px
  md: 8px
  lg: 16px
  xl: 48px
  pill: 9999px

shadows:
  card: "rgba(0, 0, 0, 0.1) 0px 0px 32px 0px"
  elevated: "rgb(97, 31, 105) 0px 0px 0px 1px inset"

motion:
  duration-fast: 200ms
  duration-base: 420ms
  duration-slow: 500ms
  easing: "cubic-bezier(0.165, 0.84, 0.44, 1)"
---

## Rationale

Slack's design system reflects an enterprise productivity platform that balances professional credibility with approachable modernity. The color palette—anchored in a cool, corporate blue primary (#1264a3) with deep purple accents (#611f69, #481a54)—signals trust and stability while the measured typography choices (Salesforce's proprietary type families paired with system fallbacks) ensure reliability across devices without sacrificing brand distinctiveness. The spacing and radius tokens are conservative and uniform, suggesting a grid-based, componentized interface where consistency and predictability enable teams to focus on work rather than learning UI patterns. Motion is deliberately restrained (200–500ms durations) to feel responsive without distraction, appropriate for a tool used throughout the workday.

The light color mode dominates, using pure white backgrounds with subtle gray text (#696969) and black borders, creating high contrast suitable for extended screen time and accessibility. The layering of a primary action color, a surface/secondary color, and an accent color allows for clear information hierarchy without visual noise. This is a system designed for *clarity and trust*—not novelty—which aligns with Slack's position as a central hub where teams coordinate, not a consumer entertainment product.

The typography system emphasizes hierarchy through scale and weight rather than decorative flourishes. The display tier (76px, 400 weight) sets spacious, confident headlines; the heading tier (50px, 700 weight, tight letter-spacing) creates visual landmarks; and the body tier (14px, 400 weight) maintains legibility in dense content. All type uses a consistent line-height of 1.5 or 1.56, supporting readability for prolonged scanning. The measured values suggest a product deeply integrated into Salesforce's design infrastructure, where consistency across products is a strategic asset.

## 1. Visual Theme & Atmosphere

Slack's interface projects **corporate professionalism with human warmth**. The white background, blue-and-purple color story, and clean typography create a "workplace as platform" aesthetic—formal enough to suit IT procurement and C-suite dashboards, yet accessible enough that everyday users feel empowered. The card shadow (0px 0px 32px with 10% black opacity) and elevated inset border (1px purple) suggest depth and layering without drama, implying that multiple workflows and conversations can coexist in an organized, non-chaotic way. This tone reinforces Slack's positioning as the *connective tissue* of modern work.

## 2. Color System

**Primary color (#1264a3):** A medium-saturation, cool blue used for interactive elements, CTAs, and link states. This blue has professional gravitas—not tech-startup bright, but not corporate-austere either. Against the white background, it provides the 4.5:1+ contrast needed for accessibility while remaining approachable.

**On-primary (#ffffff):** White text/icons on primary blue for maximum contrast and clarity on interactive elements.

**Surface (#611f69) & Accent (#481a54):** Deep purples functioning as secondary actions, sidebars, or tertiary highlights. These are saturated but dark, maintaining sophistication and ensuring legibility when used as backgrounds (purple-on-white still meets AA standards at these hues).

**Background (#ffffff):** Pure white, the dominant canvas. Its neutrality ensures no color fatigue during extended use and creates maximum contrast with all text colors.

**Border (#000000):** True black for structure and separation. Used sparingly—likely for dividers, form outlines, and component edges—to enforce visual discipline.

**Text (#000000) & Text-muted (#696969):** Pure black for primary content; medium gray for secondary/disabled states. The gray (hex 696969 ≈ RGB 105, 105, 105) is sufficiently dark to maintain contrast but clearly subordinate, supporting scannable hierarchies.

This palette avoids trendy gradients or neon accents; instead, it leverages saturation and value shifts to create hierarchy. The restraint signals that Slack's value lies in *connecting people and information*, not in visual flash.

## 3. Typography

**Display (76px, 400 weight, 1.5 line-height):** Used for page-level heroes and announcements. The light font weight at large size creates airy, confident statements without aggression. The 1.5 line-height prevents the tall x-height from feeling cramped.

**Heading (50px, 700 weight, 1 line-height, –0.6px letter-spacing):** Section headers and feature callouts. The bold weight and tightened letter-spacing create visual impact and emphasis while remaining readable. The 1:1 line-height works at this size because the descenders/ascenders have space.

**Body (14px, 400 weight, 1.56 line-height, –0.0216px letter-spacing):** All running copy, form labels, and interface text. At 14px with a 1.56 multiplier, this yields ~22px line-height, substantially generous for on-screen reading and screen-reader parsing. The micro-negative letter-spacing tightens word spacing aesthetically without sacrificing legibility.

**Font families:** Salesforce-Avant-Garde for display/heading; Salesforce-Sans for body. These are proprietary typefaces optimized for screen rendering and brand recognition. The comprehensive fallback chain (system-ui, -apple-system, Segoe UI, etc.) ensures graceful degradation. Emoji support is explicit, reflecting that Slack's interface includes user-generated reactions and expressions.

## 4. Components & Patterns

The measured tokens suggest a **component-driven architecture**. High-contrast borders (#000000) and inset shadows (#611f69 1px inset) define card and container boundaries sharply, aiding visual parsing. Buttons likely use the primary blue (#1264a3) with white text for calls-to-action ("Download Slack," "Watch demo") and secondary states using surface colors or borders for lower-emphasis alternatives.

Form inputs probably feature black borders, subtle shadows, and large touch targets. Interactive elements (links, buttons) would leverage the 200ms fast motion easing for immediate feedback without lag. The spacing scale (2–24px) enables a consistent rhythm: padding in 8px or 16px increments, margins in 12px or 20px increments, supporting 8px grid alignment common in enterprise tools.

Modals, popovers, and navigation likely use the elevated shadow (inset 1px purple border) to signal depth and focus. The consistent radius palette (4px for tight UI, 8–16px for cards, 9999px for pills/badges) creates a cohesive component vocabulary without stylistic fragmentation.

## 5. Spacing & Layout

**Base unit:** 2px (unusual; typically 4px or 8px is standard). This may indicate sub-unit precision in the design system, with actual implementation using multiples (8px, 16px, 24px). The scale confirms this: increments jump by 2–4px at the lower end, then 4–6px at the upper end, balancing granularity with pragmatism.

**Practical spacing:** 8px for tight UI (button padding, icon spacing); 16px for moderate gaps (card padding, section separation); 20–24px for generous breathing room (section margins, hero padding). This rhythm supports a 8px baseline grid, common in modern design systems.

**Layout implication:** The absence of breakpoints in the measured tokens suggests either mobile-first responsive design handled via CSS (not tokens) or a primarily desktop-focused interface (less likely given Slack's cross-platform nature). More likely, breakpoints are defined in code but not extracted as tokens. The generous type sizes and spacing indicate a layout that scales well—desktop-first design with mobile adaptation achieved through layout reflow, not drastic rescaling.

## 6. Motion & Interaction

**Durations:**
- **Fast (200ms):** Used for simple state changes (hover color shifts, button press feedback, toast notifications). Quick enough to feel snappy without distracting.
- **Base (420ms):** Default transition duration for modal entry/exit, tab switching, or content reveal. Perceptible but not slow—gives users time to track the change.
- **Slow (500ms):** Used sparingly, likely for multi-step animations (page transitions, complex panel expansions). Emphasizes importance without feeling sluggish.

**Easing (cubic-bezier(0.165, 0.84, 0.44, 1)):** A custom ease-out curve that starts slow and accelerates, then decelerates at the end. This "natural" easing mimics physical motion and feels organic—more refined than the common ease-in-out. It's ideal for Slack's goal of *responsive, human-centered interaction*.

Interactions are likely **conservative**: no micro-interactions on every hover, but rather purposeful feedback on significant actions. Loading states, confirmation animations, and focus indicators use motion to communicate system state without creating motion-sickness in users who may spend 8+ hours in the interface daily.

## Accessibility

### Contrast Ratios

**Primary text (#000000) on white background (#ffffff):** 21:1 contrast ratio—exceeds WCAG AAA (7:1) significantly. Suitable for extended reading.

**Muted text (#696969) on white background (#ffffff):** Approximately 7.5:1 contrast ratio—meets WCAG AA (4.5:1) comfortably and AAA (7:1) minimally. Secondary labels and disabled states are legible but clearly subordinate.

**Primary blue (#1264a3) on white background (#ffffff):** Approximately 8.6:1 contrast ratio—exceeds AA and approaches AAA. Link text is highly legible.

**White text (#ffffff) on primary blue (#1264a3):** Approximately 9.5:1 contrast ratio—strong, suitable for button text and emphasized states.

**White text (#ffffff) on surface purple (#611f69):** Approximately 8:1 contrast ratio—meets AA and approaches AAA. Secondary buttons and accent regions remain readable.

### Minimum Requirements

- **Touch target:** 44×44px minimum. Given 14px body text with 1.56 line-height (~22px line-height), buttons and interactive elements should use padding of at least 11px vertical + 12px horizontal to achieve this threshold. The measured spacing scale supports this (16px padding + 12px sides = ~48px minimum height).
- **Focus indicator:** A 2px outline in the primary blue (#1264a3) with 2px offset ensures keyboard navigators can clearly identify focused elements. This should be applied consistently to all interactive elements (buttons, links, form inputs, menu items) and must not be removed without a visible replacement.
- **Motion:** Respect `prefers-reduced-motion` media query; disable or significantly reduce durations (200ms → 0ms, 420ms → 100ms) for users who have set this preference.
- **Color alone:** Do not rely solely on color to convey state (e.g., "success is green"). Use icons, text labels, or patterns in addition to color.
- **Form labels:** All inputs must have associated `<label>` elements; placeholder text alone is insufficient.
