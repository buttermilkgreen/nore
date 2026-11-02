# Changelog

## [1.0.8] - 2026-11-02

### Live Map & Dashboard
- Added a home icon marker on the live map showing your configured home location coordinates.
- Streamlined map header controls with clean icon-only buttons for zoom-to-fit, perimeter boundary toggling, and collapsing the map.
- Cleaned up the live map header by removing redundant subtitle text and provider badges.
- Fixed vessel thumbnail rendering in the live fleet table and story circle to reliably display newly downloaded ship photos.

### Leaderboards & Metrics
- Aggregated Longest Moored leaderboard statistics into single running totals so each vessel appears only once.
- Eliminated horizontal scrolling on leaderboard cards with condensed headers, tighter spacing, and responsive text truncation.

### Settings & Geofencing
- Added address, harbour, and postcode search with one-click device GPS detection to easily set geofence home coordinates.
- Moved Home Reference Point into top-level Geofence settings with collapsible manual coordinate controls.
- Added a one-click Reset to Defaults button and ensured saved dashboard settings reliably persist across container reboots.
- Improved text contrast in the Simulator panel for clear legibility across light and dark themes.

## [1.0.7] - 2026-11-02

### Home Assistant & Ingress
- Fixed vessel  photos failing to load under Home Assistant Ingress.

## [1.0.6] - 2026-11-02

### Live Map & Dashboard Layout
- Added an interactive OpenStreetMap/Leaflet live map with vessel trails, heading arrows, click-to-inspect, and desktop/mobile responsiveness.
- Positioned the live map alongside the active vessels table on desktop and below on mobile, with a collapsible "Hide Map" toggle.
- Condensed the "Currently in View" table layout with fixed proportional columns, sticky headers, and internal scrolling.

### Tides & Water Levels
- Added an interactive Tide card displaying a continuous 24-hour water curve, live level fill, high/low times, and touch/cursor scrubbing.
- Added global tide settings supporting UK Admiralty EasyTide and US NOAA CO-OPS stations with automatic regional port detection.
- Added an automatic tidal offset calculator for channel lead/lag times, vertical datum selection, and height unit preferences (metres/feet).
- Improved reference port detection to prioritize primary stations with complete low-water data over drying secondary ports.

### Vessel Details & Photo Management
- Added a three-way photo action menu on vessel cards to refresh images, upload custom photos, or clear images back to placeholders.
- Added country flags and last-seen timestamps to vessel cards while streamlining redundant coordinates, headings, and status badges.
- Refined dialog alignment, leaderboard single-line typography, and 24-hour story swipe sensitivity to prevent accidental slide changes.

### Deep Linking & Navigation
- Added URL hash deep linking (`#<mmsi>` and `#story`) with automatic two-way address bar syncing and error toasts for unknown vessels.

### Settings & System
- Added an in-app Release Notes dialog with keyword search and version filtering, backed by a dedicated API endpoint.
- Consolidated all photo metrics, custom upload counts, and cleanup actions into a single dedicated Settings section.

### Home Assistant & Ingress Support
- Fixed vessel image routing under Home Assistant Ingress subpaths to prevent 404 errors on thumbnails, stories, and popups.

## [1.0.5] - 2026-11-01

### Dashboard & Layout
- Moved "Currently in View" to the top of the dashboard, displaying it conditionally only when ships are actively tracked.
- Added vessel photo thumbnails with fallback icons to the active vessels table and mobile cards.
- Consolidated summary metrics into a single four-column row across desktop and mobile, removing redundant counters.
- Enhanced popup dialog close buttons with prominent backdrop-blurred circular styling.

### Vessel Photos & Blacklisting
- Added adaptive photo containers to vessel dialogs and story cards, preventing image cropping and letterboxing across aspect ratios.
- Added a thumbs-down action on vessel photos to blacklist inaccurate images and automatically fetch alternatives.
- Added an interactive refresh button on photo placeholders to re-query external image providers while excluding blacklisted photos.
- Added a blacklisted photos counter and restore button in Settings to clear accidental blacklists.

### Home Assistant & Reverse Proxy Support
- Added native support for Home Assistant Ingress and reverse proxies using relative Vite assets and dynamic API/WebSocket base path detection.
- Preserved proxy subpath prefixes across single-page navigation between the dashboard and settings views.

## [1.0.4] - 2026-10-28

### Frontend & UI
- Set light mode as the default theme for new sessions while persisting user toggle preferences.
- Expanded the header to full width on desktop displays for an edge-to-edge layout.
- Formatted all timestamps app-wide with time preceding the date in the selected local timezone, removing raw UTC labels.

### Dashboard & Leaderboards
- Added Flag, Vessel Category, and Day of the Week leaderboards showing unique ship and total transit counts.
- Removed the legacy mobile tables proof-of-concept comparison page and route.

### Settings & Configuration
- Redesigned Settings into a collapsible accordion layout with visual selector cards for geofence modes.
- Added an MMSI Blacklist to exclude specific vessels from tracking and transit history.
- Added a configurable Mooring Classification Delay before slow-moving vessels accumulate moored time.
- Added a System Timezone selector defaulting to London (`Europe/London`).
- Consolidated photo cache statistics, database metrics, and backfilling actions under System settings.

## [1.0.3] - 2026-10-26

### Frontend & UI
- Migrated the web interface to a React, Tailwind CSS, and shadcn/ui SPA for faster navigation and smooth interactions.
- Added a light and dark mode toggle to the top navigation toolbar.
- Replaced the text status banner with a compact live AIS reception indicator dot with hover metrics.
- Optimized mobile viewports to prevent horizontal scrolling on tables and metrics.
- Simplified vessel type names to concise, friendly labels (e.g., "Cargo Ship", "Tanker").

### Dashboard & Leaderboards
- Recorded active vessels immediately into recent passings and leaderboards without waiting for session exit.
- Ordered "Currently in View" ships chronologically by first-seen arrival time.
- Truncated leaderboards to top 3 entries with an expandable "Show more" view for top 10.
- Renamed technical "CPA" to "Distance" across all tables and leaderboards.
- Added pagination to Recent Passings displaying up to 50 vessels at 10 per page.

### 24-Hour Stories & Photos
- Restored the 24-hour summary story slide, filtering strictly to vessels seen within the last 24 hours.
- Switched to a single verified photo per vessel with expanded banner heights to prevent cropped images.

### Fixes & System Runtime
- Fixed the Settings server restart button to reboot the process in-place with automatic frontend reconnection.
