# Changelog

## [1.0.6] - 2026-11-02

### Live Map & Dashboard Layout
- Added a real-time OpenStreetMap/Leaflet map that displays active vessels with heading arrows and movement trails when ships are in view.
- Positioned the live map alongside the "Currently in View" table on desktop (with aligned heights, synchronized scrolling, and a collapsible "Hide Map" toggle) and directly below it on mobile.
- Supported clicking any vessel marker or trail on the map to instantly open its detailed vessel card.
- Condensed the "Currently in View" table layout with fixed proportional columns, sticky headers, and internal scrolling to eliminate horizontal scrollbars.

### Tides & Water Levels
- Added an interactive Ocean Watch–style Tide card displaying a continuous 24-hour tide curve, live water level fill, upcoming high/low times, and interactive cursor/touch scrubbing.
- Added global tide settings supporting UK Admiralty EasyTide and US NOAA CO-OPS stations with automatic regional port detection.
- Added an automatic tidal offset calculator to estimate the lead or lag between your location and the reference port, with options for vertical datums and height units (metres or feet).
- Improved tide reference port detection and station status labeling so full-range primary ports are preferred over drying secondary stations.

### Vessel Details & Photo Management
- Added a three-way photo action menu on vessel cards: Refresh (re-fetch image), Upload (custom user photo), and Delete (clear cached photos and revert to placeholder).
- Added the vessel's flag (country of registry) and last-seen timestamp to ship cards while streamlining redundant coordinate, heading, and overlay badges.
- Improved ship photo overlays, leaderboard single-line typography, and dialog alignment on mobile screens.
- Enhanced gesture sensitivity on the 24-hour maritime story to prevent vertical scrolling from accidentally triggering slide changes.

### Deep Linking & Navigation
- Added URL hash deep linking support (`#<mmsi>` to open any vessel modal directly, and `#story` for the 24-hour story) with automatic two-way address bar syncing.
- Added toast alerts when navigating to an unrecognized or unrecorded MMSI hash link.

### Settings & Release Notes
- Added an interactive in-app Release Notes viewer in Settings with keyword search and version filtering, backed by a dedicated API endpoint.
- Consolidated all photo metrics, custom upload counters, and photo management tools into a single dedicated section in Settings.

### Home Assistant & Ingress Support
- Added `resolvePhotoUrl()` helper to ensure all vessel thumbnails, story hero images, and dialog photos resolve seamlessly under Home Assistant Ingress subpaths without 404 errors.

## [1.0.5] - 2026-11-01

### Dashboard & Layout
- Moved the "Currently in View" table to the very top of the dashboard and configured it to display conditionally only when at least one vessel is actively in view.
- Added ship photo thumbnails (with an icon fallback) alongside vessel names in the "Currently in View" table and mobile card views.
- Removed the redundant "Currently in View" metric card and "Last Spotted" banner, consolidating the summary metrics into a single four-column row across mobile and desktop.
- Made popup dialog close (`X`) buttons more prominent with a circular backdrop-blurred design.

### Vessel Photos & Blacklisting
- Enhanced vessel popups and daily recap story cards with adaptive photo containers that fit varying aspect ratios without cropping ship hulls or displaying black bars.
- Added a thumbs-down button on vessel photos to instantly blacklist inaccurate images and fetch alternative pictures (or fallback gracefully to vessel icons).
- Added an interactive refresh button on vessel photo placeholders to re-query external photo providers while honoring blacklisted images.
- Added a Blacklisted Photos counter and a "Clear Blacklist" action in Settings to restore inadvertently flagged photos.

### Home Assistant & Reverse Proxy Support
- Added native support for running behind Home Assistant Ingress (`hass_ingress` and Add-ons) and subpath reverse proxies.
- Configured relative asset base paths in Vite ensuring all JavaScript, CSS, and static assets resolve correctly under subpath proxies.
- Implemented dynamic base path detection for REST API requests and WebSocket streaming connections for seamless Home Assistant embedding without URL rewriting rules.
- Preserved Ingress and reverse proxy subpath prefixes when navigating between the live dashboard and settings pages.

## [1.0.4] - 2026-10-28

### Frontend & UI
- Made light mode the default theme for new sessions while preserving theme toggle preferences.
- Expanded the header bar to span full width on desktop displays for an edge-to-edge layout.
- Updated date and time formatting across the entire app (tables, transit history, and 24-hour ship stories) so time precedes the date.
- Removed all user-facing references to "UTC" across dashboard metrics, tables, headers, and daily recap reports, formatting all times in the selected local timezone.

### Dashboard & Leaderboards
- Added a "Flag" leaderboard displaying country flags, country names, unique vessel counts, and total transit counts.
- Added a "Vessel Category" leaderboard displaying vessel categories (Cargo Ship, Passenger Ship, Tanker, etc.), unique vessel counts, and total transits.
- Added a "Day of the Week" leaderboard displaying traffic distribution across days with unique ship counts and total transits.
- Removed the legacy mobile tables proof-of-concept comparison page and route.

### Settings & Configuration
- Redesigned the Settings page from a tab-based layout into a clean, collapsible accordion list with all sections collapsed by default for a distraction-free overview.
- Added visual radio selector cards for easily switching between radial distance, bounding box, or unrestricted geofence tracking.
- Streamlined settings into dedicated collapsible sections: Geofencing Perimeter, Transit & Inactivity Thresholds, Vessel Filters & Watchlist, Daily Summary & Wrapped Story, Photo Library & Storage, Fleet Simulator & Testing, and System.
- Integrated switches, sliders, dropdowns, and numeric controls with live status badges throughout the settings sections, with sticky Save and Navigation controls.
- Added an MMSI Blacklist under "Filters & Watchlist" to exclude specified comma-separated vessels from being recorded or tracked.
- Added a Mooring Classification Delay setting under "Tracking Thresholds" so vessels must remain at or below the moored speed threshold for a configurable duration (in minutes) before being counted as moored.
- Added a Timezone selector under "System" defaulting to GMT London time (`Europe/London`).
- Consolidated photo library cache stats, disk usage, and real-time database file size/transit count metrics into the "System" section.
- Relocated and renamed the photo backfilling action to "Backfill Photos" inside the "Fleet Simulator & Testing" section.

## [1.0.3] - 2026-10-26

### Frontend & UI
- Upgraded the interface to Shadcn, a modern React and Tailwind CSS framework for overall smoother UX.
- Added a light/dark mode toggle button to the top toolbar.
- SImplfied status dot in the header that displays live AIS reception status and message counts.
- Eliminated horizontal scrolling on mobile devices so tables and metrics display cleanly on all screen sizes.
- Cleaned up vessel type names across tables and stories to use concise, friendly labels (e.g., "Cargo Ship", "Tanker").

### Dashboard & Leaderboards
- Ships in view now appear immediately in recent transits and leaderboard tables without waiting until they leave the zone.
- Updated the "Currently in View" table to order ships by when they were first seen with new arrivals at the top.
- Leaderboard tables now display the top 3 entries with a "Show more" toggle to view the top 10.
- Reorganised leaderboard columns for readability.
- Renamed "CPA" to "Distance" across all dashboards which is the distance from your home location.
- Paginated Recent Passings to display up to 50 ships at 10 per page.

### 24-Hour Stories & Vessel Photos
- 24-hour ship stories now only shows vessels seen in the last 24 hours.
- Switched to a single verified photo per vessel to prevent unrelated images from appearing.
- Increased the photo banner height in vessel stories so ship photos are no longer cropped.

### Fixes & System Runtime
- Fixed an issue where the restart button in Settings shut down the server instead of restarting it, ensuring seamless in-place reboots and automatic page reconnection.
