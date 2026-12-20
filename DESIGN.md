---
name: DownIt
description: Download your own videos, audio and captions from YouTube and Facebook, one numbered claim ticket at a time.
colors:
  violet-ink: "oklch(0.47 0.2 285)"
  violet-ink-dark: "oklch(0.75 0.13 290)"
  violet-wash: "oklch(0.955 0.024 288)"
  violet-wash-ink: "oklch(0.4 0.18 285)"
  paper: "oklch(0.984 0.003 286)"
  surface: "oklch(1 0 0)"
  ink: "oklch(0.19 0.014 286)"
  graphite: "oklch(0.49 0.016 286)"
  tint: "oklch(0.962 0.006 286)"
  border: "oklch(0.912 0.006 286)"
  hairline: "oklch(0.88 0.008 286)"
  perforation: "oklch(0.82 0.01 286)"
  charcoal: "oklch(0.165 0.006 286)"
  charcoal-surface: "oklch(0.2 0.007 286)"
  charcoal-raised: "oklch(0.22 0.008 286)"
  chalk: "oklch(0.955 0.004 286)"
  success: "oklch(0.52 0.13 155)"
  warning: "oklch(0.6 0.13 70)"
  destructive: "oklch(0.54 0.2 25)"
typography:
  display:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "3rem"
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: "-0.035em"
  display-mobile:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.125rem"
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: "-0.035em"
  title:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.6
    fontFeature: "\"ss01\", \"cv11\""
  label:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.25
  spec:
    fontFamily: "Geist Mono, ui-monospace, monospace"
    fontSize: "0.6875rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0.08em"
rounded:
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "14px"
  2xl: "18px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  2xl: "40px"
  3xl: "56px"
components:
  button-primary:
    backgroundColor: "{colors.violet-ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.lg}"
    height: "36px"
    padding: "0 12px"
  button-analyze:
    backgroundColor: "{colors.violet-ink}"
    textColor: "{colors.paper}"
    typography: "{typography.label}"
    rounded: "{rounded.xl}"
    height: "52px"
    padding: "0 20px"
  button-outline:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    height: "36px"
    padding: "0 12px"
  button-outline-hover:
    backgroundColor: "{colors.tint}"
  button-outline-mobile:
    height: "32px"
    padding: "0 10px"
  button-processing:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    height: "36px"
  input-url:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    height: "52px"
  card-result:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.2xl}"
  ticket:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.xl}"
  tab-list:
    backgroundColor: "{colors.tint}"
    rounded: "{rounded.lg}"
    height: "40px"
  mobile-tab-bar:
    backgroundColor: "{colors.paper}"
    height: "64px"
---

# Design System: DownIt

## Overview

**Creative North Star: "The Claim Ticket"**

Every download is a numbered claim ticket that the visitor redeems before it expires. The rest of the interface is a calm, well-lit counter around that object: an off-white ground, white surfaces, one deep violet ink, and Geist set tightly. DownIt is a tool people use for one task, so it is **Operate** mode. You can scan it, it behaves the same way every time, and its brand shows in small, exact details rather than decoration.

The ticket is the one signature. A ticket has a mono number (`No. 0042`), a perforated seam with two punched notches, a stub that holds the action, and a "valid until" time. Its state shows in its **shape as well as its colour**, so it still reads in greyscale or for colour-blind visitors. Everything else stays quiet: hairline rules, small uppercase mono spec labels, and honest one-line explanations when something isn't available.

Density is moderate. The link box is always visible in the first screen at 375×812. On a phone the site behaves like an installed app: a slim top bar, a bottom tab bar, compact buttons, no visible scrollbars and no double-tap delay. The visitor's actual media (thumbnails, titles, real sizes) is the only imagery, and nothing on screen is invented.

**Key Characteristics:**
- One accent (violet) on a violet-tinted neutral scale (hue 286), in light and dark themes.
- Geist Sans for the interface; Geist Mono for ticket numbers, specs, sizes and times.
- State shown by line shape: dashed = queued, moving seam = processing, solid = ready, struck-through number = expired, red edge = failed.
- Soft violet-tinted shadows on two surfaces only (the link box and the panels); everything else is flat.
- Short, purposeful motion on the expo-out curve; all decorative motion stops under reduced motion.

## Colors

One violet ink against a neutral scale with a faint violet tint. Status colours appear only where they carry meaning.

### Primary
- **Violet Ink** (`violet-ink`): the only accent. Used for the Analyze button, a ready Download button, the focus ring, "Your way." in the headline, the processing seam, the active tab-bar pill, the caret and the selection tint. In dark mode it lightens to **Soft Violet** (`violet-ink-dark`) so it keeps contrast on charcoal.
- **Violet Wash** (`violet-wash`, with `violet-wash-ink` text): accent backgrounds such as the hover on the active nav item and the active-count badge.

### Neutral
- **Paper** (`paper`): the page background in light mode. It is never pure white, so white surfaces lift off it.
- **Surface** (`surface`): cards, the link box, tickets and popovers.
- **Ink** (`ink`): text and headings.
- **Graphite** (`graphite`): secondary text, spec labels and meta lines. It is the lightest text colour allowed on Paper and Surface (passes WCAG AA for small text).
- **Tint** (`tint`): tab-list wells, the processing button and skeletons.
- **Border / Hairline** (`border`, `hairline`): `border` outlines panels; `hairline` is slightly stronger and is used for dashed queued and placeholder outlines and for dividers.
- **Perforation** (`perforation`): only for the ticket's dotted seam.
- **Charcoal / Charcoal Surface / Charcoal Raised / Chalk**: the dark theme's background, surface, popover and text. In dark mode, borders become white at 8–13% opacity rather than solid greys.

### Status
- **Success** (`success`): only for "Downloaded" check marks and the ready status dot.
- **Warning** (`warning`): limits and "needs FFmpeg"-style notes.
- **Destructive** (`destructive`): failed tickets, field errors and the clear-history confirmation.

### Named Rules
**The One Ink Rule.** Violet is the only hue that means "act here". If two violet things compete in one view, one of them should go back to outline or neutral.

**The Tinted Neutral Rule.** Every neutral carries hue 286 at very low chroma. Never add a true grey such as `#888` or `gray-500`; it breaks the single-palette feel in both themes.

**The Pale Text Floor.** Graphite is the lightest text colour. Don't fade text with opacity, because faded placeholder text failed the axe contrast check. Draw placeholder shapes as dashed rules instead.

## Typography

**Display Font:** Geist Sans (with ui-sans-serif, system-ui)
**Body Font:** Geist Sans
**Label/Mono Font:** Geist Mono (with ui-monospace)

**Character:** a tightly set grotesque for anything a person reads, paired with a mono for anything a machine issued: ticket numbers, resolutions, bitrates, sizes and times. The stylistic sets `ss01` and `cv11` are on globally.

### Hierarchy
- **Display** (600, 3rem desktop / 2.125rem mobile, line height 1.05, −0.035em): the one hero headline, "Your media. *Your way.*", with the second sentence in Violet Ink. Nothing else on the site is this size.
- **Title** (600, about 1.125rem, line height 1.3): the media title in the result card, panel headings such as "Recent tickets", and page titles on the secondary pages.
- **Body** (400, 0.9375rem, line height 1.6): the supporting line, explanations and prose pages (kept to about 65ch).
- **Label** (500, 0.875rem desktop / 0.75rem mobile buttons): buttons, tabs and nav.
- **Spec** (Geist Mono 500, 0.6875rem, 0.08em, UPPERCASE, tabular numbers): `MP4 · 1080p`, `WITH AUDIO · 174 MB`, `YOUTUBE · 12:34`, `No. 0042`, and the column headings Quality / Format / Size.

### Named Rules
**The Machine Voice Rule.** Anything the system issued or measured is set in Geist Mono with tabular numbers. Anything a person wrote (titles, channel names, explanations) is set in Geist Sans. Don't mix them in one string.

**The One Display Rule.** Display size appears once per page, in the hero. Panels use Title.

## Layout

A single centered column. The page container is 64rem (`max-w-5xl`) with 16px gutters on phones and 24px from `sm` up. The hero and link box sit in a narrower 48rem column (`max-w-3xl`) inside it, and are left-aligned on phones and centered from `sm` up.

Order from top to bottom: header, hero, link box with its platform row, results (only after an analysis), the Recent tickets panel, then the footer on desktop. Results and tickets are 40px apart on mobile and 56px on desktop, and there are 32px between the two panels.

The **result card** is two columns from `lg` (1024px): a 19rem details column (thumbnail, title, channel, spec line) with a hairline on its right, and a column for the Video / Audio / Captions tabs. The format list is a three-column table: Quality / Format at the flexible width, Size at 5.5rem, and the action at 9rem. Below `lg` the card stacks, and on phones the size moves inline under the label.

**Tickets respond to their container, not the viewport.** A ticket row shows a wide meta column and a labelled action from a 42rem container (`@2xl`). Below that, the meta folds under the title and the action becomes a 32px icon button. A full ticket switches to the boarding-pass layout (stub along the bottom) in containers narrower than 32rem.

**Mobile (below 640px):** a 52px top bar and a 64px bottom tab bar (Download, History, About), both padded for safe areas. Pages fade in. There is no footer, and scrollbars are hidden on phones and coarse pointers. Breakpoints: `sm` 640px, `lg` 1024px.

## Elevation & Depth

Mostly flat, layered by tone, with two soft shadows tinted with the violet hue so they never look grey and dirty. The link box gets the lower shadow because it is where the visitor works. The result card and the tickets panel get the higher one because they are the main panels. Tickets, rows, tabs and buttons sit flat on their panel, separated by hairlines. In dark mode the shadows turn into plain black at higher opacity, and depth mostly comes from the surface being lighter than the ground. A very faint violet glow (7% / 6%) sits behind the hero; it is the only decorative light on the page.

### Shadow Vocabulary
- **Soft** (`--elev-1`: `0 1px 2px oklch(0.25 0.03 286 / 0.05), 0 4px 16px -8px oklch(0.25 0.05 286 / 0.1)`): the link box and the Analyze button.
- **Raised** (`--elev-2`: `0 1px 2px oklch(0.25 0.03 286 / 0.06), 0 12px 32px -12px oklch(0.3 0.08 286 / 0.18)`): the result card and the Recent tickets panel.

### Named Rules
**The Two Shadows Rule.** Only Soft and Raised exist. A third shadow, a coloured glow on a button, or a shadow on a ticket inside a panel is a defect.

## Shapes

Moderately rounded, and never pill-shaped except for status dots and the active tab-bar pill. The base radius is 10px (`--radius: 0.625rem`), and the scale steps from it:
- buttons, tab wells and thumbnails in rows: 8–10px;
- the link box, Analyze button and full tickets: 14px;
- panels: 18px.

A child's radius is always smaller than its parent's.

The ticket owns the only unusual shapes. Two semicircular notches (7px radius) are punched out with a CSS mask, so they are real holes that show the page behind. Between them runs a 1px dotted seam in Perforation. Dashed outlines mean "not yet" (a queued ticket or a placeholder row). The struck-through ticket number means "gone".

## Components

### Buttons
Precise and quiet. The button you'll want next is the only filled one.
- **Shape:** gently rounded (10px). The Analyze button uses 14px to match the link box.
- **Analyze:** Violet Ink fill, 52px tall, semibold label, Soft shadow, with a trailing arrow. While analyzing it shows a spinner and stays the same width. It is disabled at 50% opacity when the box is empty.
- **Format action:** one button that changes state in place:
  - Download (outline);
  - Processing (Tint fill, spinner, `aria-busy`);
  - Download (Violet fill, a link to the file);
  - Download again (outline, with a circular-arrow icon);
  - Try again (failed).
  The label slides in on change, and "Downloaded" settles in with a small spring.
- **Sizes:** 36px tall from `sm` up. On phones it is 32px with 12px text and 14px icons, and a pseudo-element extends the tap area to about 44px.
- **Hover / Focus:** outline buttons fill with Tint on hover. Focus is a 2px Violet ring offset by 2px everywhere. Pressing nudges the button down 1px.

### Inputs / Fields
- **Link box:** a 52px white box, 14px radius, Soft shadow, with the platform icon at the left. The icon changes to YouTube or Facebook as you type. Paste and Clear sit inside on the right, and the text is 16px on phones so iOS doesn't zoom.
- **Focus:** the border turns Violet at 60%, and a 10% violet halo fades and scales in around the box (0.25s, expo-out).
- **Error:** the border turns red at 70%, a one-line explanation appears below, and the Analyze button gets a faint red ring.

### Tabs
A Tint well, 40px on desktop. On phones it is a full-width 48px three-column grid. Each trigger has an icon, a label and a mono count. The active tab is a white raised chip.

### Cards / Containers
- **Result card:** Surface, 18px radius, 1px border, Raised shadow. Its two columns are divided by a hairline, and it opens with a 0.4s rise.
- **Recent tickets panel:** the same treatment, with a header row (title, "N in progress", a link to History) above a list of ticket rows divided by hairlines.

### Ticket (signature)
- **Full ticket** (History): body and stub with the perforated seam and notches; it becomes a boarding pass in narrow containers. State is shown by shape: dashed border (queued), a violet seam that moves at 0.9s per cycle (processing), a violet-tinted border and seam (ready), a red-tinted border (failed), a faded ground with the number struck through (expired).
- **Ticket row** (home): a 64–96px thumbnail, the mono number with its status dot, the title, a spec line, the expiry or state, and a labelled action. Rows animate in and out as a list.
- **Placeholder:** dashed outline rows with dashed rules where the text would be. No faded text.

### Navigation
- **Desktop:** a sticky 56px header on 70–85% Paper with background blur. The wordmark is on the left. Download / History / About sit on the right as 14px medium text, with the active item in Ink. History carries a mono active-count badge, and a hairline divider separates the theme toggle.
- **Mobile:** a 52px top bar with the wordmark and theme toggle. The bottom tab bar has icon and label pairs, and the active tab sits in a 12% violet pill that slides between tabs.

### Toasts
Sonner, at the top right, below the header (4.25rem / 1.25rem offset). On phones they span the width under the top bar. The automatic-download toast uses an arrow that drops into a tray three times and then stops.

## Do's and Don'ts

### Do:
- **Do** give every download a ticket number, a state and an expiry. The job is something the visitor can see, not a hidden spinner.
- **Do** show state by shape as well as colour: dashed, moving, solid, struck through.
- **Do** set specs, sizes, numbers and times in Geist Mono uppercase with tabular numbers (`.spec`).
- **Do** leave out formats that can't be downloaded and explain why in one plain line, instead of showing them greyed out.
- **Do** keep the link box in the first screen at 375×812 on every page state.
- **Do** use the expo-out curve `cubic-bezier(0.16, 1, 0.3, 1)` at 0.18–0.4s, and stop every repeating animation under `prefers-reduced-motion`.
- **Do** give compact mobile buttons a tap area of about 44px.

### Don't:
- **Don't** add a second accent hue, a gradient fill on buttons, or glassmorphism panels.
- **Don't** fade text with opacity to make it look secondary; use Graphite.
- **Don't** show progress percentages or a progress bar that isn't real. Processing shows as a spinner and a moving seam.
- **Don't** show sizes, formats or captions the server didn't report. Unknown sizes show "—".
- **Don't** add shadows beyond Soft and Raised, or put shadows on rows inside a panel.
- **Don't** let the hero grow; Display appears once, and the link box must stay above the fold.
