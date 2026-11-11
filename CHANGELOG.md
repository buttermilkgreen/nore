# Changelog

## [1.1.0] - 2026-11-11

### Dashboard & Layout
- Added drag-and-drop reordering and visibility toggles in Settings to customise dashboard tables.

### Vessel Details & Telemetry
- Added vessel width, draught, and compass travel bearings across ship cards and stories.
- Added left or right passage direction indicators with an option to prioritise them over compass degrees.

## [1.0.93] - 2026-11-10

### Performance & Speed
- Improved startup and page load times across the dashboard.
- Reduced interface lag and map stutter during busy ship traffic.

### Dashboard & Cards
- Smoothed live map vessel tracking and marker animations.
- Cleaned up ship card layouts and text alignment across the dashboard.

### Fixes
- Fixed occasional app freezes and tide forecast dropouts during connection issues.

## [1.0.92] - 2026-11-06

### Live Map & Dashboard
- Overlaid map action controls directly onto the map canvas for a cleaner look.
- Added a toggle to show or hide ship position dots along movement trails.
- Added a Time in Zone leaderboard ranking vessels by total time tracked.

### Vessel Cards & Story
- Added milestone award badges and confetti animations for record-breaking vessels.
- Redesigned ship cards to display live speed, destination, and zone passage times.

### Fixes
- Fixed an app crash when starting up with older databases.
- Fixed tide cards showing past events instead of the next upcoming tides.
- Fixed duplicate ship entries when restarting the server while vessels were in view.
- Fixed background memory buildup and freezing during heavy ship traffic.
- Fixed clipped vessel status badges with concise labels and tap popovers.

## [1.0.91] - 2026-11-03

### Vessel Photos
- Updated how vessel photos are displayed so they appear larger without truncation.

### Fixes
- Made Home Assistant Ingress connection and photo loading more reliable.

## [1.0.9] - 2026-11-03

### 24-Hour Stories & Awards
- Added celebratory awards and confetti for record-breaking vessels in the daily story.
- Added country flag badges to story cards and made all summary ships clickable.

### Live Map & Navigation
- Added a map lock button to save your preferred view position and zoom level.
- Centered the live map tighter around active ships.

### Vessel Details & Photos
- Added ambient color glow behind portrait ship photos.
- Simplified vessel status badges to clear terms like "Under way".

### Fixes
- Fixed mobile ship popups to fit cleanly on screen without cropping photos.

## [1.0.8] - 2026-11-02

### Live Map & Dashboard
- Added a home location pin to the live map.
- Simplified map header buttons with clean icons for zooming, boundaries, and collapsing.
- Combined moored statistics into a single total per vessel on leaderboards.

### Settings & Geofencing
- Added address search and one-click GPS detection to easily set your home location.
- Added a one-click Reset to Defaults button in Settings.

### Fixes
- Fixed missing ship photo thumbnails in the live table and story circle.
- Fixed leaderboard tables causing horizontal scrolling on smaller screens.
- Fixed hard-to-read text contrast in Settings simulator notices.

## [1.0.7] - 2026-11-02

### Dashboard & Settings
- Simplified the tide card title for a cleaner look matching other cards.
- Added an info button beside the version number in Settings to open Release Notes.

### Fixes
- Fixed ship photos failing to load when running inside Home Assistant.

## [1.0.6] - 2026-11-02

### Live Map & Dashboard
- Added a live interactive map showing active ships, heading arrows, and movement trails.
- Positioned the live map beside active ships on desktop and below on mobile, with a hide toggle.
- Streamlined the active vessels table to prevent horizontal scrolling.

### Tides & Water Levels
- Added an interactive 24-hour Tide card with live water levels, high/low times, and touch scrubbing.
- Added global tide support for UK and US stations with automatic local port detection and timing offsets.

### Vessel Details & Photos
- Added photo management options to refresh images, upload custom photos, or remove photos.
- Added country flags and last-seen times to ship cards.
- Added direct web links to open any ship card or the daily story via URL.

### Fixes
- Fixed vessel photos failing to load in Home Assistant.

## [1.0.5] - 2026-11-01

### Dashboard & Layout
- Moved active ships to the top of the dashboard, showing only when vessels are in view.
- Added ship photo thumbnails to the active vessels list and mobile cards.
- Streamlined summary metric cards into a clean single row across all screens.

### Vessel Photos
- Added a thumbs-down button on ship photos to reject bad images and find alternatives.
- Added photo blacklist management in Settings to restore mistakenly rejected photos.

### Home Assistant & Networking
- Added full support for running inside Home Assistant and custom reverse proxies.

### Fixes
- Fixed ship photos stretching, letterboxing, or getting cropped in cards and stories.

## [1.0.4] - 2026-10-28

### Appearance & Navigation
- Set light mode as the default theme while preserving user theme preferences.
- Expanded the header bar to full width on desktop screens.
- Formatted all times in your local timezone, removing raw UTC references.

### Dashboard & Leaderboards
- Added leaderboards for Flag Country, Vessel Category, and Day of the Week.

### Settings & Configuration
- Redesigned Settings into clean, collapsible accordion sections.
- Added an exclusion list to block specific ships from being tracked.
- Added a local timezone picker defaulting to London time.

## [1.0.3] - 2026-10-26

### Design & Interface
- Upgraded the web interface to a modern, responsive design with instant page transitions.
- Added a light and dark mode toggle button to the top navigation bar.
- Replaced the data banner with a pulsing live status dot in the header.
- Cleaned up vessel category names to friendly labels (e.g. "Cargo Ship", "Tanker").

### Dashboard & Stories
- Ships in view now appear in recent transits immediately without waiting until they leave.
- Simplified technical "CPA" terms to "Distance" across all dashboards.
- Added top 3 / top 10 expansion toggles to leaderboards and page controls to recent transits.
- Added 24-hour ship stories showing top vessels seen over the past day.

### Fixes
- Fixed the Settings restart button to seamlessly reboot without disconnecting.
