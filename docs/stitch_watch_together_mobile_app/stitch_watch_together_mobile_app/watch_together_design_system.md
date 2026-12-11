---
name: "Watch Together — Quiet Room"
description: "A dark, cinema-like mobile design system for two people sharing video and music in sync at night."
---

## Overview

Watch Together is a private, calm space for two people in a long-distance relationship to watch videos or listen to music in sync while on a video call. The interface feels like a quiet room at night: deep charcoal surfaces, soft off-white type, and a single warm amber lamp-like accent. There are no feeds, no likes, no follower counts, and nothing competing for attention.

## Colors

The palette is strictly restrained to deep charcoal, soft off-white, and one warm amber accent (`#E8A33D`). No gradients, no neon hues, and no pink or romantic clichés are used anywhere.

- **Background & Surfaces:** Deep charcoal (`#101014`) anchors the screen so video and lyrics feel cinema-like. Elevated cards and bottom sheets step up gently through `#1B1B1F` and `#303034` without harsh borders.
- **Text:** Soft off-white (`#F5F2EC`) avoids harsh pure-white halation on dark surfaces. Muted secondary labels use `#ACAAB0`.
- **Warm Amber Accent:** `#E8A33D` is reserved exclusively for active playback, sync confirmation, and primary one-thumb actions.

```yaml
colors:
  amber: "#E8A33D"
  primary: "#E8A33D"
  on-primary: "#2A1800"
  primary-container: "#462B00"
  on-primary-container: "#FFDDB5"
  surface: "#101014"
  surface-container-low: "#16161B"
  surface-container: "#1B1B1F"
  surface-container-high: "#25252B"
  surface-container-highest: "#303034"
  on-surface: "#F5F2EC"
  on-surface-variant: "#ACAAB0"
  outline: "#5F5E63"
  outline-variant: "#303034"
  error: "#FF897D"
  on-error: "#410002"
```

## Typography

**Poppins** provides clean geometric sans-serif clarity for headings, room titles, and large synced lyrics. **Lato** handles warm, legible UI controls, labels, and queue metadata. **Red Hat Mono** renders timestamps in `tabular-nums` so playback counters never jitter.

```yaml
typography:
  display-lg:
    fontFamily: "Poppins"
    fontSize: 36px
    fontWeight: 600
    lineHeight: 42px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Poppins"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Poppins"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 30px
    letterSpacing: -0.2px
  headline-md:
    fontFamily: "Poppins"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 26px
  lyric-active:
    fontFamily: "Poppins"
    fontSize: 26px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.2px
  lyric-inactive:
    fontFamily: "Poppins"
    fontSize: 20px
    fontWeight: 500
    lineHeight: 30px
  title-md:
    fontFamily: "Lato"
    fontSize: 16px
    fontWeight: 700
    lineHeight: 22px
  body-lg:
    fontFamily: "Lato"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
  body-md:
    fontFamily: "Lato"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
  label-lg:
    fontFamily: "Lato"
    fontSize: 15px
    fontWeight: 700
    lineHeight: 20px
  label-sm:
    fontFamily: "Lato"
    fontSize: 12px
    fontWeight: 700
    lineHeight: 16px
    letterSpacing: 0.2px
  mono-sm:
    fontFamily: "Red Hat Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
```

## Layout & Spacing

Designed for mobile portrait (`390x844`) and one-thumb reach. Primary playback, call controls, and mode switching sit comfortably in the lower half of the screen. All interactive tap targets are at least `48px` by `48px`. Generous `16px`–`24px` spacing keeps the room calm and uncluttered. Video playback uses a true `16:9` aspect ratio container, and partner/self video tiles sit in dedicated corners or shelves so they never cover the center of the video or the lyrics.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  page-margin: 20px
  touch-target: 48px
```

## Elevation & Depth

Hierarchy relies on tonal surface stepping (`#101014` → `#1B1B1F` → `#25252B`) rather than heavy drop shadows or glowing effects. Subtle `1px` `outline-variant` borders separate floating video tiles from dark video edges when needed. No backdrop-blur glassmorphism or gradients are used.

## Shapes

Generous, pillowy rounded corners (`16px` to `20px`) soften every card, video frame, and call tile, making the space feel tactile and calm. Buttons and status pills use full pill rounding.

```yaml
rounded:
  sm: 8px
  DEFAULT: 16px
  md: 16px
  lg: 20px
  full: 9999px
```

## Motion & Micro-interaction

Motion is gentle and unhurried—like dimming a lamp or sliding a wooden coaster. Interactive taps respond immediately, while sheets and mode switches ease smoothly without bounce. Nothing pulses or loops for attention.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 240ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 160ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

All UI text is in English using short, warm, plain words. Avoid technical jargon ("latency", "WebRTC", "sync offset", "bitrate", "buffer")—instead say "In sync", "With Maya", "Play together", "Paste a link". Use sentence case everywhere. Button labels name the action warmly and directly.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
