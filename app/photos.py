"""Vessel photo fetcher and persistent photo library manager (/data/photos)."""
from __future__ import annotations

import asyncio
from collections import OrderedDict
import hashlib
import html
import json
import logging
import os
from pathlib import Path
import re
import shutil
import ssl
from typing import Any, Callable, Iterator
import urllib.error
import urllib.parse
import urllib.request

from .database import Database

_LOGGER = logging.getLogger("shipsy.photos")

PHOTOS_PER_VESSEL = 1
MAX_ATTEMPTED_MMSIS_CACHE = 5000


class _BoundedIntSet:
    """LRU-bounded integer set to prevent unbounded MMSI tracking in memory."""

    def __init__(self, maxsize: int = MAX_ATTEMPTED_MMSIS_CACHE) -> None:
        self._maxsize = max(1, int(maxsize))
        self._data: OrderedDict[int, None] = OrderedDict()

    def add(self, value: int) -> None:
        val_int = int(value)
        if val_int in self._data:
            self._data.move_to_end(val_int)
            return
        self._data[val_int] = None
        while len(self._data) > self._maxsize:
            self._data.popitem(last=False)

    def discard(self, value: int) -> None:
        self._data.pop(int(value), None)

    def clear(self) -> None:
        self._data.clear()

    def __contains__(self, value: object) -> bool:
        try:
            return int(value) in self._data  # type: ignore[arg-type]
        except (ValueError, TypeError):
            return False

    def __len__(self) -> int:
        return len(self._data)

    def __iter__(self) -> Iterator[int]:
        return iter(list(self._data.keys()))
USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
)

# Category search queries for Wikimedia Commons fallback
_CATEGORY_QUERIES: dict[str, list[str]] = {
    "Cargo Ship": ["container ship underway sea", "cargo vessel ocean", "bulk carrier ship"],
    "Tanker": ["oil tanker ship sea", "chemical tanker vessel", "LNG carrier ship"],
    "Passenger Ship": ["passenger ferry ship sea", "cruise ship ocean", "ro-ro passenger ferry"],
    "Tug": ["harbour tugboat", "tugboat ship", "svitzer tugboat"],
    "Pilot Vessel": ["pilot boat vessel", "harbour pilot launch", "maritime pilot boat"],
    "High-Speed Craft": ["high speed catamaran ferry", "fast patrol boat", "hsc catamaran"],
    "Fishing": ["fishing trawler vessel", "commercial fishing boat", "trawler sea"],
    "Pleasure Craft": ["motor yacht sea", "sailing yacht ocean", "superyacht underway"],
    "Dredging": ["hopper dredger ship", "dredging vessel", " trailing suction hopper dredger"],
}


class PhotoManager:
    """Manages fetching, storing, and serving a verified photo per vessel in /data/photos."""

    def __init__(
        self,
        database: Database,
        base_dir: str | None = None,
        photos_dir: str | None = None,
    ) -> None:
        """Initialize the photo manager."""
        self.db = database
        default_root = Path(self.db.db_path).resolve().parent / "photos"
        chosen_dir = photos_dir or base_dir
        self.photos_dir = self._resolve_writable_dir(
            Path(chosen_dir) if chosen_dir else default_root
        )
        self.debug_mmsis: _BoundedIntSet = _BoundedIntSet(MAX_ATTEMPTED_MMSIS_CACHE)
        self._in_flight: set[int] = set()
        self._in_flight_tasks: dict[int, asyncio.Task[list[str]]] = {}
        self._attempted_mmsis: _BoundedIntSet = _BoundedIntSet(MAX_ATTEMPTED_MMSIS_CACHE)
        self._tasks: set[asyncio.Task[Any]] = set()
        self._on_photos_resolved_callbacks: list[Callable[[int, list[str]], Any]] = []
        self._blacklisted_count_cache: int = 0
        self._custom_photos_count_cache: int = 0

    def mark_debug_vessel(self, mmsi: int) -> None:
        """Register a synthetic simulator MMSI so it is provided with generated card graphics."""
        self.debug_mmsis.add(int(mmsi))

    def is_debug_vessel(self, mmsi: int, vessel_name: str | None = None) -> bool:
        """Return True only if this vessel is a simulated/debug vessel."""
        mmsi_int = int(mmsi)
        if mmsi_int in self.debug_mmsis:
            return True
        if vessel_name and str(vessel_name).upper().startswith("DEBUG"):
            return True
        return False

    def is_in_flight(self, mmsi: int) -> bool:
        """Return True if a photo fetch task is currently executing for `mmsi`."""
        mmsi_int = int(mmsi)
        if mmsi_int in self._in_flight:
            return True
        task = self._in_flight_tasks.get(mmsi_int)
        return task is not None and not task.done()

    def register_on_photos_resolved(self, callback: Callable[[int, list[str]], Any]) -> None:
        """Register a listener invoked when photos have finished resolving for an MMSI."""
        self._on_photos_resolved_callbacks.append(callback)

    def _notify_photos_resolved(self, mmsi: int, urls: list[str]) -> None:
        """Dispatch registered callbacks when photos change or resolve for an MMSI."""
        mmsi_int = int(mmsi)
        for cb in self._on_photos_resolved_callbacks:
            try:
                res = cb(mmsi_int, urls)
                if asyncio.iscoroutine(res):
                    cb_task = asyncio.create_task(res)
                    self._tasks.add(cb_task)
                    cb_task.add_done_callback(self._tasks.discard)
            except Exception as err:
                _LOGGER.debug("Photo callback error for MMSI %s: %s", mmsi_int, err)

    async def wait_for_in_flight(self, mmsi: int, timeout: float = 6.0) -> list[str]:
        """If a photo fetch task is in-flight for `mmsi`, wait for its completion."""
        mmsi_int = int(mmsi)
        task = self._in_flight_tasks.get(mmsi_int)
        if task is not None and not task.done():
            try:
                return await asyncio.wait_for(asyncio.shield(task), timeout=timeout)
            except (asyncio.TimeoutError, asyncio.CancelledError, Exception):
                pass
        return self.get_vessel_photo_urls(mmsi_int)

    @staticmethod
    def _resolve_writable_dir(target: Path) -> Path:
        """Ensure the photos directory exists and is writable."""
        try:
            target.mkdir(parents=True, exist_ok=True)
            if os.access(target, os.W_OK):
                return target
        except OSError:
            pass

        fallback = Path.cwd() / "data" / "photos"
        fallback.mkdir(parents=True, exist_ok=True)
        return fallback

    def schedule_ensure_photos(
        self,
        mmsi: int,
        imo_number: str | None = None,
        vessel_name: str | None = None,
        vessel_type: str | None = None,
        ship_length: int | None = None,
        is_debug: bool = False,
    ) -> asyncio.Task[list[str]] | None:
        """Schedule a non-blocking background task to ensure a photo exists for `mmsi`."""
        mmsi_int = int(mmsi)
        existing_task = self._in_flight_tasks.get(mmsi_int)
        if existing_task is not None and not existing_task.done():
            return existing_task
        task = asyncio.create_task(
            self.ensure_photos_for_vessel(
                mmsi=mmsi_int,
                imo_number=imo_number,
                vessel_name=vessel_name,
                vessel_type=vessel_type,
                ship_length=ship_length,
                is_debug=is_debug,
            )
        )
        self._tasks.add(task)
        self._in_flight_tasks[mmsi_int] = task

        def _cleanup(t: asyncio.Task[Any]) -> None:
            self._tasks.discard(t)
            if self._in_flight_tasks.get(mmsi_int) is t:
                self._in_flight_tasks.pop(mmsi_int, None)

        task.add_done_callback(_cleanup)
        return task

    async def stop(self) -> None:
        """Cancel any in-flight background photo download tasks."""
        for t in list(self._tasks):
            if not t.done():
                t.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()

    def _deduplicate_and_reindex_vessel(self, mmsi: int, allow_svg: bool = True) -> list[Path]:
        """Inspect stored files for `mmsi`, remove identical duplicates, prune excess files, and ensure index 1 exists."""
        vessel_dir = self.photos_dir / str(int(mmsi))
        if not vessel_dir.is_dir():
            return []

        # Remove any legacy files exceeding PHOTOS_PER_VESSEL (e.g. 2.jpg, 3.jpg)
        for candidate in list(vessel_dir.iterdir()):
            if candidate.is_file() and candidate.stem.isdigit():
                if int(candidate.stem) > PHOTOS_PER_VESSEL:
                    try:
                        candidate.unlink()
                    except OSError:
                        pass

        extensions = (
            (".jpg", ".jpeg", ".png", ".webp", ".svg")
            if allow_svg
            else (".jpg", ".jpeg", ".png", ".webp")
        )
        unique_files: list[Path] = []
        seen_hashes: set[str] = set()

        for idx in range(1, PHOTOS_PER_VESSEL + 1):
            for ext in extensions:
                candidate = vessel_dir / f"{idx}{ext}"
                if candidate.is_file() and candidate.stat().st_size > 0:
                    try:
                        content_hash = hashlib.md5(candidate.read_bytes()).hexdigest()
                        if content_hash in seen_hashes:
                            try:
                                candidate.unlink()
                            except OSError:
                                pass
                            break
                        seen_hashes.add(content_hash)
                        unique_files.append(candidate)
                    except OSError:
                        pass
                    break

        # Reindex remaining files to contiguous 1..N if needed
        cleaned: list[Path] = []
        for target_idx, fpath in enumerate(unique_files, start=1):
            expected_name = f"{target_idx}{fpath.suffix.lower()}"
            if fpath.name != expected_name:
                target_path = vessel_dir / expected_name
                try:
                    fpath.rename(target_path)
                    cleaned.append(target_path)
                except OSError:
                    cleaned.append(fpath)
            else:
                cleaned.append(fpath)

        return cleaned

    def get_existing_files(self, mmsi: int, allow_svg: bool = True) -> list[Path]:
        """Return existing unique local image files for `mmsi` sorted by index."""
        return self._deduplicate_and_reindex_vessel(mmsi, allow_svg=allow_svg)

    def _is_photo_deleted(self, mmsi: int) -> bool:
        """Return True if the user explicitly binned/deleted photos for `mmsi`."""
        vessel_dir = self.photos_dir / str(int(mmsi))
        return (vessel_dir / ".deleted").is_file()

    def _clear_deleted_marker(self, mmsi: int) -> None:
        """Remove the `.deleted` marker for `mmsi` if present."""
        marker = self.photos_dir / str(int(mmsi)) / ".deleted"
        if marker.is_file():
            try:
                marker.unlink()
            except OSError:
                pass

    def has_resolved_photos(self, mmsi: int, is_debug: bool | None = None) -> bool:
        """Return True if photos exist or have already been resolved/attempted for `mmsi`."""
        mmsi_int = int(mmsi)
        if self._is_photo_deleted(mmsi_int):
            return True
        dbg = is_debug if is_debug is not None else self.is_debug_vessel(mmsi_int)
        if len(self.get_existing_files(mmsi_int, allow_svg=dbg)) > 0:
            return True
        return mmsi_int in self._attempted_mmsis

    def has_complete_photo_set(self, mmsi: int, is_debug: bool | None = None) -> bool:
        """Return True if at least one photo exists on disk for `mmsi`."""
        dbg = is_debug if is_debug is not None else self.is_debug_vessel(mmsi)
        return len(self.get_existing_files(mmsi, allow_svg=dbg)) > 0

    def get_photo_file_for_index(
        self, mmsi: int, index: int = 1, is_debug: bool | None = None
    ) -> Path | None:
        """Return the file path for a specific photo index if it exists on disk."""
        dbg = is_debug if is_debug is not None else self.is_debug_vessel(mmsi)
        vessel_dir = self.photos_dir / str(int(mmsi))
        if not vessel_dir.is_dir():
            return None
        # Prefer genuine raster photos (.jpg, .jpeg, .png, .webp)
        for ext in (".jpg", ".jpeg", ".png", ".webp"):
            candidate = vessel_dir / f"{int(index)}{ext}"
            if candidate.is_file() and candidate.stat().st_size > 0:
                return candidate
        # Only allow .svg for simulated/debug vessels
        if dbg:
            candidate = vessel_dir / f"{int(index)}.svg"
            if candidate.is_file() and candidate.stat().st_size > 0:
                return candidate
        return None

    def find_photo_file(
        self, mmsi: int, index: int, is_debug: bool | None = None
    ) -> Path | None:
        """Alias for get_photo_file_for_index."""
        return self.get_photo_file_for_index(mmsi, index, is_debug=is_debug)

    def get_vessel_photo_urls(self, mmsi: int) -> list[str]:
        """Return the list of existing unique local API image URLs for `mmsi`."""
        mmsi_int = int(mmsi)
        dbg = self.is_debug_vessel(mmsi_int)
        existing = self.get_existing_files(mmsi_int, allow_svg=dbg)
        return [
            f"/api/photos/{mmsi_int}/{int(p.stem)}"
            for p in existing
            if p.stem.isdigit()
        ]

    def get_photo_urls(self, mmsi: int) -> list[str]:
        """Alias for get_vessel_photo_urls."""
        return self.get_vessel_photo_urls(mmsi)

    async def ensure_photos_for_vessel(
        self,
        mmsi: int,
        imo_number: str | None = None,
        vessel_name: str | None = None,
        vessel_type: str | None = None,
        ship_length: int | None = None,
        allow_network: bool = True,
        is_debug: bool | None = None,
    ) -> list[str]:
        """Ensure unique images are stored locally for `mmsi` in /data/photos/<mmsi>/."""
        mmsi_int = int(mmsi)
        debug_flag = (
            is_debug
            if is_debug is not None
            else self.is_debug_vessel(mmsi_int, vessel_name)
        )
        if debug_flag:
            self.mark_debug_vessel(mmsi_int)

        vessel_dir = self.photos_dir / str(mmsi_int)
        vessel_dir.mkdir(parents=True, exist_ok=True)

        # If the user explicitly binned all photos for this vessel, stay on placeholder
        if self._is_photo_deleted(mmsi_int):
            self._attempted_mmsis.add(mmsi_int)
            return []

        # For genuine ships, remove any stale placeholder SVG cards from previous runs
        if not debug_flag:
            for old_svg in vessel_dir.glob("*.svg"):
                try:
                    old_svg.unlink()
                except OSError:
                    pass

        existing = self.get_existing_files(mmsi_int, allow_svg=debug_flag)
        if len(existing) > 0:
            return self.get_vessel_photo_urls(mmsi_int)

        if mmsi_int in self._in_flight:
            task = self._in_flight_tasks.get(mmsi_int)
            if task is not None and task is not asyncio.current_task() and not task.done():
                try:
                    return await asyncio.wait_for(asyncio.shield(task), timeout=6.0)
                except Exception:
                    pass
            return self.get_vessel_photo_urls(mmsi_int)

        self._in_flight.add(mmsi_int)
        try:
            blacklisted_hashes, blacklisted_urls = await self.db.get_blacklisted_photos()
            self._blacklisted_count_cache = len(blacklisted_hashes)

            # Genuine ships attempt online photo scraping (VesselFinder, Wikimedia Commons, ShipSpotting)
            downloaded_blobs: list[tuple[bytes, str, str, str, str]] = []
            if allow_network and not debug_flag:
                try:
                    raw_blobs = await asyncio.wait_for(
                        asyncio.to_thread(
                            self._fetch_online_images_sync,
                            mmsi_int,
                            imo_number,
                            vessel_name,
                            vessel_type,
                            blacklisted_hashes,
                            blacklisted_urls,
                        ),
                        timeout=12.0,
                    )
                except asyncio.TimeoutError:
                    _LOGGER.warning("Online photo scraping timed out after 12s for MMSI %s", mmsi_int)
                    raw_blobs = []
                for item in raw_blobs:
                    if len(item) == 5:
                        downloaded_blobs.append(item)
                    else:
                        b_bytes, b_ext, b_src = item[0], item[1], item[2]
                        b_hash = hashlib.sha256(b_bytes).hexdigest()
                        if b_hash not in blacklisted_hashes:
                            downloaded_blobs.append((b_bytes, b_ext, b_src, "", b_hash))

            if downloaded_blobs:
                # Clear out any old files in vessel_dir before writing newly resolved unique photos
                for old_f in vessel_dir.glob("*.*"):
                    try:
                        old_f.unlink()
                    except OSError:
                        pass
                for idx, (blob, ext, source, src_url, img_hash) in enumerate(
                    downloaded_blobs[:PHOTOS_PER_VESSEL], start=1
                ):
                    target_path = vessel_dir / f"{idx}{ext}"
                    target_path.write_bytes(blob)
                    await self.db.record_vessel_photo(
                        mmsi=mmsi_int,
                        photo_index=idx,
                        file_path=str(target_path),
                        file_size_bytes=len(blob),
                        source=source,
                        source_url=src_url or None,
                        image_hash=img_hash,
                    )
            elif debug_flag:
                # Debug/simulated vessels get the high-resolution vector cards (trying angles 1..3 if blacklisted)
                saved_debug = 0
                for angle_idx in range(1, 4):
                    if saved_debug >= PHOTOS_PER_VESSEL:
                        break
                    svg_bytes = self._generate_vessel_photo_svg(
                        mmsi=mmsi_int,
                        photo_index=angle_idx,
                        vessel_name=vessel_name or f"VESSEL {mmsi_int}",
                        vessel_type=vessel_type or "Vessel",
                        imo_number=imo_number,
                        ship_length=ship_length,
                    )
                    svg_hash = hashlib.sha256(svg_bytes).hexdigest()
                    if svg_hash in blacklisted_hashes:
                        continue
                    saved_debug += 1
                    target_path = vessel_dir / f"{saved_debug}.svg"
                    target_path.write_bytes(svg_bytes)
                    await self.db.record_vessel_photo(
                        mmsi=mmsi_int,
                        photo_index=saved_debug,
                        file_path=str(target_path),
                        file_size_bytes=len(svg_bytes),
                        source="debug_card",
                        source_url=f"debug://svg/{mmsi_int}/{angle_idx}",
                        image_hash=svg_hash,
                    )
            else:
                _LOGGER.info(
                    "📷 Real vessel MMSI %s (%s) has no online photos available yet; avoiding placeholder SVG.",
                    mmsi_int,
                    vessel_name or "Unknown",
                )

            return self.get_vessel_photo_urls(mmsi_int)
        except Exception as err:  # noqa: BLE001
            _LOGGER.debug("Photo ensure error for MMSI %s: %s", mmsi_int, err)
            return self.get_vessel_photo_urls(mmsi_int)
        finally:
            self._attempted_mmsis.add(mmsi_int)
            self._in_flight.discard(mmsi_int)
            urls = self.get_vessel_photo_urls(mmsi_int)
            self._notify_photos_resolved(mmsi_int, urls)

    async def reject_and_replace_photo(
        self,
        mmsi: int,
        imo_number: str | None = None,
        vessel_name: str | None = None,
        vessel_type: str | None = None,
        ship_length: int | None = None,
        allow_network: bool = True,
        is_debug: bool | None = None,
    ) -> list[str]:
        """Blacklist the currently stored photo for `mmsi`, delete it, and attempt to fetch an alternative."""
        mmsi_int = int(mmsi)
        debug_flag = (
            is_debug
            if is_debug is not None
            else self.is_debug_vessel(mmsi_int, vessel_name)
        )

        # 1. Identify current photo on disk / DB and blacklist its hash & source URL
        record = await self.db.get_vessel_photo_record(mmsi_int, 1)
        existing_file = self.find_photo_file(mmsi_int, 1, is_debug=debug_flag)

        img_hash = record.get("image_hash") if record else None
        src_url = record.get("source_url") if record else None

        if existing_file and existing_file.is_file():
            try:
                raw_bytes = existing_file.read_bytes()
                if not img_hash and raw_bytes:
                    img_hash = hashlib.sha256(raw_bytes).hexdigest()
            except OSError:
                pass
            try:
                existing_file.unlink()
            except OSError:
                pass

        # Clean up any other files in the vessel directory
        vessel_dir = self.photos_dir / str(mmsi_int)
        if vessel_dir.is_dir():
            for f in vessel_dir.glob("*.*"):
                try:
                    f.unlink()
                except OSError:
                    pass

        await self.db.delete_vessel_photos_for_mmsi(mmsi_int)

        if img_hash:
            await self.db.add_blacklisted_photo(
                mmsi=mmsi_int, image_hash=img_hash, source_url=src_url
            )
            self._blacklisted_count_cache = await self.db.get_blacklisted_photos_count()

        # 2. Reset attempted state and try to fetch an alternative non-blacklisted photo
        self._clear_deleted_marker(mmsi_int)
        self._attempted_mmsis.discard(mmsi_int)
        return await self.ensure_photos_for_vessel(
            mmsi=mmsi_int,
            imo_number=imo_number,
            vessel_name=vessel_name,
            vessel_type=vessel_type,
            ship_length=ship_length,
            allow_network=allow_network,
            is_debug=debug_flag,
        )

    async def refresh_vessel_photo(
        self,
        mmsi: int,
        imo_number: str | None = None,
        vessel_name: str | None = None,
        vessel_type: str | None = None,
        ship_length: int | None = None,
        allow_network: bool = True,
        is_debug: bool | None = None,
    ) -> list[str]:
        """Re-attempt photo search for `mmsi` (excluding any blacklisted photos)."""
        mmsi_int = int(mmsi)
        self._clear_deleted_marker(mmsi_int)
        self._attempted_mmsis.discard(mmsi_int)
        return await self.ensure_photos_for_vessel(
            mmsi=mmsi_int,
            imo_number=imo_number,
            vessel_name=vessel_name,
            vessel_type=vessel_type,
            ship_length=ship_length,
            allow_network=allow_network,
            is_debug=is_debug,
        )

    async def delete_vessel_photos(
        self,
        mmsi: int,
        blacklist_current: bool = True,
    ) -> list[str]:
        """Delete all stored photos for `mmsi` and mark it to stay on the placeholder until refreshed or uploaded."""
        mmsi_int = int(mmsi)
        debug_flag = self.is_debug_vessel(mmsi_int)

        record = await self.db.get_vessel_photo_record(mmsi_int, 1)
        existing_file = self.find_photo_file(mmsi_int, 1, is_debug=debug_flag)

        img_hash = record.get("image_hash") if record else None
        src_url = record.get("source_url") if record else None
        src_type = record.get("source") if record else None

        if existing_file and existing_file.is_file():
            try:
                raw_bytes = existing_file.read_bytes()
                if not img_hash and raw_bytes:
                    img_hash = hashlib.sha256(raw_bytes).hexdigest()
            except OSError:
                pass

        vessel_dir = self.photos_dir / str(mmsi_int)
        vessel_dir.mkdir(parents=True, exist_ok=True)
        for f in vessel_dir.glob("*.*"):
            if f.name == ".deleted":
                continue
            try:
                f.unlink()
            except OSError:
                pass

        await self.db.delete_vessel_photos_for_mmsi(mmsi_int)
        self._custom_photos_count_cache = await self.db.get_custom_photos_count()

        if blacklist_current and img_hash and src_type != "user_upload":
            await self.db.add_blacklisted_photo(
                mmsi=mmsi_int, image_hash=img_hash, source_url=src_url
            )
            self._blacklisted_count_cache = await self.db.get_blacklisted_photos_count()

        try:
            (vessel_dir / ".deleted").write_text("deleted", encoding="utf-8")
        except OSError:
            pass
        self._attempted_mmsis.add(mmsi_int)
        self._notify_photos_resolved(mmsi_int, [])
        return []

    @staticmethod
    def _detect_image_extension(
        raw_bytes: bytes,
        content_type: str | None = None,
        filename: str | None = None,
    ) -> str | None:
        """Validate image magic bytes (or extension fallback) and return canonical extension."""
        if not raw_bytes or len(raw_bytes) < 12:
            return None
        if raw_bytes.startswith(b"\xff\xd8\xff"):
            return ".jpg"
        if raw_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
            return ".png"
        if raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WEBP":
            return ".webp"

        ct = (content_type or "").lower()
        if "jpeg" in ct or "jpg" in ct:
            return ".jpg"
        if "png" in ct:
            return ".png"
        if "webp" in ct:
            return ".webp"

        if filename:
            lower_name = filename.lower()
            for ext in (".jpg", ".jpeg", ".png", ".webp"):
                if lower_name.endswith(ext):
                    return ".jpg" if ext == ".jpeg" else ext
        return None

    async def save_uploaded_photo(
        self,
        mmsi: int,
        raw_bytes: bytes,
        content_type: str | None = None,
        filename: str | None = None,
    ) -> list[str]:
        """Validate and store a single user-uploaded photo for `mmsi`, replacing any existing photos."""
        mmsi_int = int(mmsi)
        max_bytes = 15 * 1024 * 1024
        if not raw_bytes:
            raise ValueError("Uploaded file is empty")
        if len(raw_bytes) > max_bytes:
            raise ValueError("Uploaded photo exceeds 15 MB limit")

        ext = self._detect_image_extension(
            raw_bytes, content_type=content_type, filename=filename
        )
        if ext is None:
            raise ValueError("Unsupported image format. Please upload a JPEG, PNG, or WebP image.")

        vessel_dir = self.photos_dir / str(mmsi_int)
        vessel_dir.mkdir(parents=True, exist_ok=True)

        self._clear_deleted_marker(mmsi_int)
        for old_f in vessel_dir.glob("*.*"):
            try:
                old_f.unlink()
            except OSError:
                pass

        await self.db.delete_vessel_photos_for_mmsi(mmsi_int)

        target_path = vessel_dir / f"1{ext}"
        target_path.write_bytes(raw_bytes)
        img_hash = hashlib.sha256(raw_bytes).hexdigest()

        await self.db.record_vessel_photo(
            mmsi=mmsi_int,
            photo_index=1,
            file_path=str(target_path),
            file_size_bytes=len(raw_bytes),
            source="user_upload",
            source_url=filename or "user_upload",
            image_hash=img_hash,
        )
        self._custom_photos_count_cache = await self.db.get_custom_photos_count()
        self._attempted_mmsis.add(mmsi_int)
        urls = self.get_vessel_photo_urls(mmsi_int)
        self._notify_photos_resolved(mmsi_int, urls)
        return urls

    async def delete_all_custom_photos(self) -> int:
        """Delete all user-uploaded vessel photos from disk and SQLite."""
        custom_records = await self.db.get_custom_photos()
        for rec in custom_records:
            mmsi = int(rec["mmsi"])
            fpath = Path(rec["file_path"]) if rec.get("file_path") else None
            if fpath and fpath.is_file():
                try:
                    fpath.unlink()
                except OSError:
                    pass
            vessel_dir = self.photos_dir / str(mmsi)
            if vessel_dir.is_dir():
                for f in vessel_dir.glob("*.*"):
                    if f.name != ".deleted":
                        try:
                            f.unlink()
                        except OSError:
                            pass
            self._attempted_mmsis.discard(mmsi)

        deleted = await self.db.delete_custom_photos()
        self._custom_photos_count_cache = 0
        _LOGGER.info("Deleted %d custom uploaded vessel photo(s)", deleted)
        return deleted

    async def clear_blacklist(self) -> int:
        """Clear all blacklisted photos from the database and reset attempted lookup cache."""
        cleared = await self.db.clear_blacklisted_photos()
        self._blacklisted_count_cache = 0
        self._attempted_mmsis.clear()
        if self.photos_dir.is_dir():
            for child in self.photos_dir.iterdir():
                if child.is_dir():
                    marker = child / ".deleted"
                    if marker.is_file():
                        try:
                            marker.unlink()
                        except OSError:
                            pass
        return cleared

    def _fetch_online_images_sync(
        self,
        mmsi: int,
        imo_number: str | None,
        vessel_name: str | None,
        vessel_type: str | None,
        blacklisted_hashes: set[str] | None = None,
        blacklisted_urls: set[str] | None = None,
    ) -> list[tuple[bytes, str, str, str, str]]:
        """Fetch real vessel photograph from VesselFinder, with fallback to Wikimedia Commons or ShipSpotting."""
        results: list[tuple[bytes, str, str, str, str]] = []
        seen_hashes: set[str] = set(blacklisted_hashes or ())
        blocked_urls: set[str] = set(blacklisted_urls or ())

        # Sanitize IMO number (strip quotes or whitespace from raw broadcasts)
        raw_imo_str = str(imo_number).strip().strip("'\"") if imo_number else ""
        clean_imo = raw_imo_str if raw_imo_str.isdigit() and len(raw_imo_str) == 7 else None

        def add_blob(blob_bytes: bytes | None, ext: str, src: str, url: str) -> bool:
            if not blob_bytes or len(blob_bytes) <= 2048:
                return False
            bh = hashlib.sha256(blob_bytes).hexdigest()
            if bh in seen_hashes:
                return False
            seen_hashes.add(bh)
            results.append((blob_bytes, ext, src, url, bh))
            return True

        # 1. Tier 1: VesselFinder (best coverage for commercial ships by IMO or MMSI)
        vf_urls = self._scrape_vesselfinder_urls(clean_imo, mmsi, vessel_name, limit=8)
        for url in vf_urls:
            if len(results) >= PHOTOS_PER_VESSEL:
                break
            if url in blocked_urls:
                continue
            blob = self._download_url_bytes(url)
            add_blob(blob, ".jpg", "vesselfinder", url)

        # 2. Tier 2: Wikimedia Commons API (by IMO or exact vessel name)
        if len(results) < PHOTOS_PER_VESSEL:
            queries: list[str] = []
            if clean_imo:
                queries.append(f"{clean_imo}")
            if vessel_name and vessel_name.upper() not in (
                "UNKNOWN",
                "UNKNOWN VESSEL",
                "UNKNOWN SHIP NAME",
            ):
                clean_name = re.sub(r"\s+\d+$", "", vessel_name).strip()
                if len(clean_name) >= 3:
                    queries.append(f'"{clean_name}" ship')

            for q in queries:
                if len(results) >= PHOTOS_PER_VESSEL:
                    break
                wiki_urls = self._search_wikimedia_image_urls(q, limit=8)
                for w_url in wiki_urls:
                    if len(results) >= PHOTOS_PER_VESSEL:
                        break
                    if w_url in blocked_urls:
                        continue
                    blob = self._download_url_bytes(w_url)
                    add_blob(blob, ".jpg", "wikimedia", w_url)

        # 3. Tier 3: ShipSpotting gallery (by IMO or MMSI)
        if len(results) < PHOTOS_PER_VESSEL:
            candidate_urls = self._scrape_shipspotting_urls(
                clean_imo, mmsi, vessel_name, limit=8
            )
            for url in candidate_urls:
                if len(results) >= PHOTOS_PER_VESSEL:
                    break
                if url in blocked_urls:
                    continue
                blob = self._download_url_bytes(url)
                add_blob(blob, ".jpg", "shipspotting", url)

        # 4. Fallback for unlisted real vessels: category vessel photography
        if not results and vessel_type:
            cat_candidates = _CATEGORY_QUERIES.get(vessel_type, [])
            for cat_q in cat_candidates:
                if results:
                    break
                wiki_urls = self._search_wikimedia_image_urls(cat_q, limit=6)
                for w_url in wiki_urls:
                    if w_url in blocked_urls:
                        continue
                    blob = self._download_url_bytes(w_url)
                    if add_blob(blob, ".jpg", "wikimedia_category", w_url):
                        break

        return results

    def _scrape_vesselfinder_urls(
        self,
        imo_number: str | None,
        mmsi: int | None,
        vessel_name: str | None,
        limit: int = 8,
    ) -> list[str]:
        """Scrape high-resolution ship photo URLs from VesselFinder."""
        search_urls: list[str] = []
        clean_imo = str(imo_number).strip().strip("'\"") if imo_number else ""
        if clean_imo.isdigit() and len(clean_imo) == 7:
            search_urls.append(
                f"https://www.vesselfinder.com/vessels/details/{clean_imo}"
            )

        if mmsi and int(mmsi) > 0:
            search_page = f"https://www.vesselfinder.com/vessels?name={int(mmsi)}"
            html_bytes = self._download_url_bytes(search_page, timeout=4.5)
            if html_bytes:
                text = html_bytes.decode("utf-8", errors="ignore")
                matches = re.findall(
                    r'href=["\'](/vessels/details/[^"\'\s>]+)["\']', text
                )
                for m in matches:
                    full = f"https://www.vesselfinder.com{m}"
                    if full not in search_urls:
                        search_urls.append(full)

        found_urls: list[str] = []
        pattern = re.compile(
            r'https://static\.vesselfinder\.net/ship-photo/[^\s"\'<>]+',
            re.IGNORECASE,
        )
        for page_url in search_urls[:3]:
            html_bytes = self._download_url_bytes(page_url, timeout=5.0)
            if not html_bytes:
                continue
            text = html_bytes.decode("utf-8", errors="ignore")
            for m in pattern.findall(text):
                if m not in found_urls:
                    found_urls.append(m)
                if len(found_urls) >= limit:
                    return found_urls
        return found_urls

    def _scrape_shipspotting_urls(
        self,
        imo_number: str | None,
        mmsi: int,
        vessel_name: str | None,
        limit: int = 8,
    ) -> list[str]:
        """Attempt to extract photo URLs from ShipSpotting gallery HTML."""
        search_urls: list[str] = []
        clean_imo = str(imo_number).strip().strip("'\"") if imo_number else ""
        if clean_imo.isdigit() and len(clean_imo) == 7:
            search_urls.append(
                f"https://www.shipspotting.com/photos/gallery?imo={clean_imo}&sortBy=newest"
            )
        if mmsi:
            search_urls.append(
                f"https://www.shipspotting.com/photos/gallery?mmsi={mmsi}&sortBy=newest"
            )

        found_urls: list[str] = []
        pattern = re.compile(
            r"https://www\.shipspotting\.com/photos/(?:middle|big|small)/\d/\d/\d/\d+\.jpg",
            re.IGNORECASE,
        )

        for page_url in search_urls:
            html_bytes = self._download_url_bytes(page_url, timeout=3.5)
            if not html_bytes:
                continue
            text = html_bytes.decode("utf-8", errors="ignore")
            for match in pattern.findall(text):
                # Prefer middle/big resolution
                normalized = match.replace("/small/", "/middle/")
                if normalized not in found_urls:
                    found_urls.append(normalized)
                if len(found_urls) >= limit:
                    return found_urls
        return found_urls

    def _search_wikimedia_image_urls(self, query: str, limit: int = 1) -> list[str]:
        """Search Wikimedia Commons open API for ship photos matching `query`, filtering non-vessels."""
        params = urllib.parse.urlencode(
            {
                "action": "query",
                "generator": "search",
                "gsrsearch": f"filetype:bitmap {query}",
                "gsrnamespace": "6",
                "gsrlimit": str(max(limit + 3, 5)),
                "prop": "imageinfo",
                "iiprop": "url",
                "iiurlwidth": "960",
                "format": "json",
            }
        )
        api_url = f"https://commons.wikimedia.org/w/api.php?{params}"
        wiki_headers = {
            "User-Agent": "ShipsyAIS/1.0 (https://github.com/shipsy; contact: admin@shipsy.local)"
        }
        raw = self._download_url_bytes(api_url, timeout=5.0, headers=wiki_headers)
        if not raw:
            return []
        # Keywords indicating documents, drawings, badges, or portraits rather than real ships
        disallowed_keywords = (
            "portrait",
            "diagram",
            "document",
            "map",
            "flag",
            "badge",
            "chart",
            "stamp",
            "coin",
            "monument",
            "statue",
            "poster",
            "patent",
            "sign",
            "cover",
            "receipt",
            "page",
            "certificate",
            "letter",
        )
        try:
            data = json.loads(raw.decode("utf-8", errors="ignore"))
            pages = data.get("query", {}).get("pages", {})
            urls: list[str] = []
            for page in pages.values():
                title = str(page.get("title", "")).lower()
                if any(bad in title for bad in disallowed_keywords):
                    continue
                info_list = page.get("imageinfo") or []
                if info_list:
                    thumb = info_list[0].get("thumburl") or info_list[0].get("url")
                    if thumb:
                        url_path = urllib.parse.urlsplit(thumb).path.lower()
                        if url_path.endswith((".jpg", ".jpeg", ".png", ".webp")):
                            if thumb not in urls:
                                urls.append(thumb)
                if len(urls) >= limit:
                    break
            return urls
        except Exception:  # noqa: BLE001
            return []

    @staticmethod
    def _download_url_bytes(
        url: str,
        timeout: float = 6.0,
        headers: dict[str, str] | None = None,
    ) -> bytes | None:
        """Download raw bytes from `url` with robust SSL certificate handling and fallback."""
        req_headers = {
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,image/avif,image/webp,image/apng,*/*;q=0.8",
        }
        if headers:
            req_headers.update(headers)
        req = urllib.request.Request(url, headers=req_headers)

        try:
            ctx = ssl.create_default_context()
            with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
                if resp.status == 200:
                    return resp.read(3 * 1024 * 1024)
        except urllib.error.HTTPError as err:
            _LOGGER.debug("HTTP error %s downloading photo from %s", err.code, url)
            return None
        except (ssl.SSLCertVerificationError, urllib.error.URLError):
            try:
                ctx_unv = ssl._create_unverified_context()
                with urllib.request.urlopen(req, timeout=timeout, context=ctx_unv) as resp:
                    if resp.status == 200:
                        return resp.read(3 * 1024 * 1024)
            except Exception:
                return None
        except Exception:
            return None
        return None

    @staticmethod
    def _generate_vessel_photo_svg(
        mmsi: int,
        photo_index: int,
        vessel_name: str,
        vessel_type: str,
        imo_number: str | None = None,
        ship_length: int | None = None,
    ) -> bytes:
        """Synthesize a rich, high-resolution maritime photography card SVG for debug/offline ships."""
        safe_name = html.escape(str(vessel_name).upper())
        safe_type = html.escape(str(vessel_type))
        imo_label = f"IMO {html.escape(str(imo_number))}" if imo_number else f"MMSI {mmsi}"
        len_label = f"{ship_length}m LOA" if ship_length else "AIS Tracked"

        # 3 distinct camera angles / lighting themes so swiping through photos 1, 2, 3 feels dynamic
        themes = {
            1: {
                "angle": "CAM 01 • PORT BROADSIDE PROFILE",
                "sky1": "#0c192c",
                "sky2": "#1e3a5f",
                "sea1": "#0a2540",
                "sea2": "#061527",
                "accent": "#38bdf8",
                "hull": "#334155",
                "deck": "#f59e0b",
                "scale": "1.0",
            },
            2: {
                "angle": "CAM 02 • STARBOARD QUARTER (GOLDEN HOUR)",
                "sky1": "#1f1638",
                "sky2": "#7c2d12",
                "sea1": "#1e1b4b",
                "sea2": "#090d16",
                "accent": "#fb923c",
                "hull": "#1e293b",
                "deck": "#38bdf8",
                "scale": "-0.95, 0.95",
            },
            3: {
                "angle": "CAM 03 • NIGHT TELEMETRY &amp; RADAR LOCK",
                "sky1": "#041f1e",
                "sky2": "#0f172a",
                "sea1": "#022c22",
                "sea2": "#020617",
                "accent": "#10b981",
                "hull": "#0f172a",
                "deck": "#10b981",
                "scale": "1.08",
            },
        }
        t = themes.get(photo_index, themes[1])
        raw_angle = str(t["angle"]).replace("&amp;", "&")
        safe_angle = html.escape(raw_angle, quote=True)
        transform_op = (
            f"translate(400, 235) scale({t['scale']}) translate(-400, -235)"
        )

        svg = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 480" width="800" height="480">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{t['sky1']}"/>
      <stop offset="100%" stop-color="{t['sky2']}"/>
    </linearGradient>
    <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{t['sea1']}"/>
      <stop offset="100%" stop-color="{t['sea2']}"/>
    </linearGradient>
  </defs>

  <!-- Sky & Horizon -->
  <rect width="800" height="300" fill="url(#sky)"/>
  <circle cx="{620 if photo_index != 2 else 180}" cy="110" r="48" fill="{t['accent']}" opacity="0.18"/>
  <circle cx="{620 if photo_index != 2 else 180}" cy="110" r="24" fill="{t['accent']}" opacity="0.32"/>

  <!-- Radar Grid Overlay -->
  <g stroke="{t['accent']}" stroke-opacity="0.08" stroke-width="1">
    <line x1="0" y1="150" x2="800" y2="150"/>
    <line x1="0" y1="300" x2="800" y2="300"/>
    <line x1="200" y1="0" x2="200" y2="480"/>
    <line x1="400" y1="0" x2="400" y2="480"/>
    <line x1="600" y1="0" x2="600" y2="480"/>
  </g>

  <!-- Vessel Silhouette -->
  <g transform="{transform_op}">
    <!-- Superstructure / Bridge -->
    <rect x="210" y="195" width="75" height="65" rx="4" fill="#e2e8f0"/>
    <rect x="225" y="170" width="45" height="28" rx="3" fill="#cbd5e1"/>
    <rect x="230" y="177" width="35" height="8" rx="2" fill="{t['accent']}"/>
    <!-- Mast & Radar Dome -->
    <line x1="248" y1="135" x2="248" y2="170" stroke="#94a3b8" stroke-width="4"/>
    <circle cx="248" cy="135" r="6" fill="{t['accent']}"/>
    <!-- Cargo / Deck Profile -->
    <rect x="300" y="215" width="75" height="45" rx="3" fill="{t['deck']}" opacity="0.85"/>
    <rect x="382" y="208" width="75" height="52" rx="3" fill="{t['accent']}" opacity="0.75"/>
    <rect x="464" y="218" width="70" height="42" rx="3" fill="{t['deck']}" opacity="0.80"/>
    <!-- Hull -->
    <polygon points="155,255 645,255 615,305 175,305" fill="{t['hull']}" stroke="{t['accent']}" stroke-width="2" stroke-opacity="0.6"/>
    <!-- Plimsoll / Waterline Boot Top -->
    <polygon points="170,292 623,292 615,305 175,305" fill="#dc2626" opacity="0.85"/>
  </g>

  <!-- Sea & Wake -->
  <rect y="300" width="800" height="180" fill="url(#sea)"/>
  <path d="M 120 312 Q 400 322 690 310" stroke="{t['accent']}" stroke-width="2.5" stroke-opacity="0.45" fill="none"/>
  <path d="M 180 330 Q 420 340 650 328" stroke="#f8fafc" stroke-width="1.5" stroke-opacity="0.2" fill="none"/>

  <!-- Top Telemetry HUD Pill -->
  <rect x="24" y="22" width="330" height="34" rx="8" fill="#0f172a" fill-opacity="0.78" stroke="{t['accent']}" stroke-opacity="0.4"/>
  <text x="40" y="44" fill="{t['accent']}" font-family="monospace" font-size="13" font-weight="bold">{safe_angle}</text>

  <rect x="640" y="22" width="136" height="34" rx="8" fill="#0f172a" fill-opacity="0.78" stroke="#334155"/>
  <text x="708" y="44" text-anchor="middle" fill="#e2e8f0" font-family="monospace" font-size="13" font-weight="bold">PHOTO {photo_index} OF 3</text>

  <!-- Bottom Vessel Caption Banner -->
  <rect x="24" y="384" width="752" height="74" rx="12" fill="#0f172a" fill-opacity="0.85" stroke="#334155"/>
  <text x="44" y="416" fill="#f8fafc" font-family="sans-serif" font-size="22" font-weight="bold">{safe_name}</text>
  <text x="44" y="442" fill="#94a3b8" font-family="monospace" font-size="14">{safe_type} • MMSI {mmsi} • {imo_label} • {len_label}</text>
</svg>"""
        return svg.encode("utf-8")

    def get_library_stats(self) -> dict[str, Any]:
        """Compute total number of saved images, vessels covered, and disk size of /data/photos."""
        total_files = 0
        total_bytes = 0
        vessels_with_photos = 0

        if self.photos_dir.is_dir():
            for child in self.photos_dir.iterdir():
                if child.is_dir():
                    vessel_files = [
                        f
                        for f in child.iterdir()
                        if f.is_file()
                        and f.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp", ".svg")
                    ]
                    if vessel_files:
                        vessels_with_photos += 1
                        total_files += len(vessel_files)
                        for vf in vessel_files:
                            try:
                                total_bytes += vf.stat().st_size
                            except OSError:
                                pass

        if total_bytes >= 1024 * 1024:
            size_human = f"{total_bytes / (1024 * 1024):.2f} MB"
        elif total_bytes >= 1024:
            size_human = f"{total_bytes / 1024:.1f} KB"
        else:
            size_human = f"{total_bytes} B"

        return {
            "photos_dir": str(self.photos_dir),
            "total_images": total_files,
            "vessels_with_photos": vessels_with_photos,
            "total_bytes": total_bytes,
            "total_size_human": size_human,
            "blacklisted_count": self._blacklisted_count_cache,
            "custom_photos_count": self._custom_photos_count_cache,
        }

    async def get_library_stats_async(self) -> dict[str, Any]:
        """Compute photo library statistics including live counts of blacklisted and custom photos."""
        self._blacklisted_count_cache = await self.db.get_blacklisted_photos_count()
        self._custom_photos_count_cache = await self.db.get_custom_photos_count()
        return self.get_library_stats()

    async def purge_all_photos(self) -> int:
        """Delete all cached vessel images from /data/photos and clear the database table."""
        deleted_count = self.get_library_stats().get("total_images", 0)
        if self.photos_dir.is_dir():
            for child in self.photos_dir.iterdir():
                if child.is_dir():
                    shutil.rmtree(child, ignore_errors=True)
                elif child.is_file():
                    try:
                        child.unlink()
                    except OSError:
                        pass
        await self.db.delete_all_vessel_photos()
        self._custom_photos_count_cache = 0
        self._attempted_mmsis.clear()
        _LOGGER.warning("🧹 Purged %d vessel photo(s) from %s", deleted_count, self.photos_dir)
        return int(deleted_count)
