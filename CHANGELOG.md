# Changelog

## [1.0.92] - 2026-11-06

### Live Map & Dashboard
- Added a map toggle for trail waypoint pings (position dots along movement paths), defaulted off.
- Added a Time in Zone leaderboard ranking vessels by total cumulative duration spent inside boundary box.

### Fixes
- Improved resilience during restarts to prevent duplicate entries.
- Fixed an application startup crash caused by database index migration order conflicts.
- Fixed tide card predictions to strictly show upcoming high and low tides rather than times in the past.
- Fixed memory leaks and stale WebSocket connections during heavy AIS traffic bursts.
- Fixed truncated vessel status badges in the active ships table with concise labels and hover popovers.

## [1.0.91] - 2026-11-03

### Vessel Photos
- Updated how vessel photos are displayed so they appear larger without truncation.

### Fixes
- Made Home Assistant Ingress more reliable

## [1.0.9] - 2026-11-03

### 24-Hour Stories & Awards
- Added celebratory Story Card Awards and All-Time Records featuring animated confetti bursts, photo badges, and guaranteed promotion for record-breaking vessels.
- Added a Story Card Awards toggle in Daily Summary settings and an on-demand award winner generator in the simulator.
- Added country flag and nationality pills to the top-left of vessel photos in story cards.
- Made every ship on the daily story summary interactive to open detailed vessel cards without interrupting the story.

### Live Map & Navigation
- Added a padlock button in the map header to lock and persist your custom pan center and zoom level across sessions.
- Updated default live map framing to center tighter on active vessels while keeping full-perimeter view via the Fit Box button.

### Vessel Details & Photos
- Added ambient color glow backdrops behind vessel photos to eliminate empty side gutters on portrait images.
- Simplified live navigational status badges to standard labels like "Under way" with full status details available on hover.
- Streamlined the Longest Moored leaderboard by displaying only total running moored duration for each vessel.

### Fixes
- Fixed mobile vessel dialog sizing on iOS and Android to prevent image cropping and eliminate horizontal scrolling.
- Removed redundant bottom Close buttons from vessel dialogs to optimize screen space on mobile viewports.

## [1.0.8] - 2026-11-02

### Live Map & Dashboard
- Added a home icon marker on the live map showing your configured home location coordinates.
- Streamlined map header controls with clean icon-only buttons for zoom-to-fit, perimeter boundary toggling, and collapsing the map.
- Cleaned up redundant subtitle text and provider badges from the map header.

### Leaderboards & Metrics
- Aggregated Longest Moored stats into single running totals per vessel so each ship appears only once.

### Settings & Geofencing
- Added address, harbour, and postcode search with one-click device GPS detection to easily set geofence home coordinates.
- Moved Home Reference Point into top-level Geofence settings with collapsible manual coordinate controls.
- Added a one-click Reset to Defaults option with reliable cross-reboot persistence.

### Fixes
- Fixed live fleet table and story vessel thumbnail loading to reliably display newly downloaded ship photos.
- Fixed horizontal scrolling on leaderboard cards by condensing column widths and adding responsive text truncation.
- Fixed Simulator panel text contrast for clear legibility across light and dark themes.

## [1.0.7] - 2026-11-02

### Dashboard & Tides
- Simplified the tide card header by removing external link icons and displaying station names as clean static text.

### Settings & Release Notes
- Added an info `(i)` button directly beside the version number in Settings to open Release Notes, removing redundant dialog triggers.
- Removed the manual "Backfill Photos" button to streamline photo management.

### Fixes
- Fixed vessel inspection dialog photos failing to load under Home Assistant Ingress by ensuring API and image URL resolution is strictly idempotent.

## [1.0.6] - 2026-11-02

### Live Map & Dashboard
- Added an interactive OpenStreetMap/Leaflet live map with vessel trails, heading arrows, click-to-inspect, and desktop/mobile responsiveness.
- Positioned the live map alongside the active vessels table on desktop and below on mobile, with a collapsible "Hide Map" toggle.
- Condensed active vessels table with fixed proportional columns, sticky headers, and internal scrolling to eliminate horizontal scrollbars.

### Tides & Water Levels
- Added an interactive Tide card displaying a continuous 24-hour water curve, live level fill, high/low times, and touch/cursor scrubbing.
- Added global tide settings supporting UK Admiralty EasyTide and US NOAA CO-OPS stations with automatic regional port detection.
- Added an automatic tidal offset calculator for channel lead/lag times, vertical datum selection, and height unit preferences (metres/feet).
- Improved reference port detection to prioritize primary stations with complete low-water data over drying secondary ports.

### Vessel Details & Photos
- Added a three-way photo action menu (Refresh, Upload, Delete) to ship cards.
- Added vessel registry country flags and last-seen timestamps to ship cards.
- Refined dialog alignment, leaderboard single-line typography, and 24-hour story swipe sensitivity to prevent accidental slide changes.

### Deep Linking & Settings
- Added URL hash deep linking (`#<mmsi>` and `#story`) with automatic address bar syncing and error toasts.
- Added an in-app Release Notes dialog in Settings with keyword search and version filtering.
- Consolidated all photo metrics, custom upload counts, and cleanup tools under System settings.

### Fixes
- Fixed vessel image routing under Home Assistant Ingress subpaths to ensure all thumbnails, stories, and popups load without 404 errors.

## [1.0.5] - 2026-11-01

### Dashboard & Layout
- Moved "Currently in View" to the top of the dashboard, displaying it conditionally only when ships are actively tracked.
- Added vessel photo thumbnails with fallback icons to the active vessels table and mobile cards.
- Consolidated summary metrics into a single four-column row across mobile and desktop, removing redundant counters.
- Enhanced popup dialog close buttons with prominent backdrop-blurred circular styling.

### Vessel Photos & Blacklisting
- Added a thumbs-down action on photos to blacklist inaccurate images with automatic alternative fetching.
- Added an interactive refresh button on photo placeholders to re-query external image providers while excluding blacklisted photos.
- Added a blacklisted photos counter and restore button in Settings to clear accidental blacklists.

### Home Assistant & Ingress
- Added native support for Home Assistant Ingress and subpath reverse proxies using relative Vite assets and dynamic API/WebSocket base path detection.
- Preserved Ingress proxy subpath prefixes across single-page navigation between the dashboard and settings views.

### Fixes
- Fixed vessel photo letterboxing and hull cropping in dialogs and story cards with adaptive aspect-ratio containers.

## [1.0.4] - 2026-10-28

### Frontend & UI
- Set light mode as default for new sessions while persisting user toggle preferences.
- Expanded header to full width on desktop displays for an edge-to-edge layout.
- Formatted all timestamps app-wide with time preceding date in the selected local timezone, removing raw UTC labels.

### Dashboard & Leaderboards
- Added Flag, Vessel Category, and Day of the Week leaderboards showing unique ship and total transit counts.
- Removed the legacy mobile table proof-of-concept comparison page and route.

### Settings & Configuration
- Redesigned Settings into a collapsible accordion layout with visual geofence mode selectors.
- Added an MMSI Blacklist to exclude specific vessels from tracking and transit history.
- Added a configurable Mooring Classification Delay before slow-moving vessels accumulate moored time.
- Added a System Timezone selector defaulting to London (`Europe/London`).
- Consolidated photo cache statistics, database metrics, and backfilling actions under System settings.

## [1.0.3] - 2026-10-26

### Frontend & UI
- Migrated web interface to a React, Tailwind CSS, and shadcn/ui SPA for faster navigation and smooth interactions.
- Added a light and dark mode toggle to the top navigation toolbar.
- Replaced the text status banner with a compact live AIS reception indicator dot with hover metrics.
- Optimized mobile viewports to prevent horizontal scrolling on tables and metrics.
- Simplified vessel type names to concise, friendly labels (e.g., "Cargo Ship", "Tanker").

### Dashboard & Leaderboards
- Recorded active vessels immediately into recent passings and leaderboards without waiting for session exit.
- Ordered active vessels chronologically by first-seen arrival time.
- Truncated leaderboards to top 3 entries with an expandable "Show more" view for top 10.
- Renamed technical "CPA" to "Distance" across all tables and leaderboards.
- Added pagination to Recent Passings displaying up to 50 vessels at 10 per page.

### 24-Hour Stories & Photos
- Restored 24-hour summary story slide filtered strictly to the last 24 hours.
- Switched to a single verified photo per vessel with expanded banner heights to prevent cropped images.

### Fixes
- Fixed the Settings server restart button to reboot the process in-place with automatic frontend reconnection.
