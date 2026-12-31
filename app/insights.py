"""On-demand Gemini vessel insights service for Nore.

Uses the Gemini REST API with Google Search grounding via Python stdlib
(no extra pip dependencies) to fetch concise, non-AIS maritime context
about a vessel when explicitly requested by the user.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
from typing import Any
import urllib.error
import urllib.parse
import urllib.request

from .ais_constants import get_flag_for_mmsi

_LOGGER = logging.getLogger("nore.insights")

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
ALLOWED_GEMINI_MODELS = (
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
)
_DEPRECATED_MODEL_MAP: dict[str, str] = {
    "gemini-2.5-flash": "gemini-3.5-flash-lite",
    "gemini-2.5-flash-lite": "gemini-3.5-flash-lite",
}

_GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"

_SYSTEM_INSTRUCTION = """You are a sharp, knowledgeable maritime writer creating concise vessel insight cards for a ship-spotting app.

Your job is to share ONLY genuinely interesting, factual context NOT already shown by AIS telemetry — informative and easy to scan at a glance.

STRICT RULES:
1. SMART, CRISP TONE: Write for curious adults—clear, direct, and engaging, never patronising or dumbed down, and never dense or wordy like a corporate report. Real maritime terms and acronyms (e.g. PCTC, Ro-Ro, bollard pull, azimuth thrusters, trailing suction hopper) are welcome—just weave in a quick plain-English explanation when they add interest.
2. INCLUDE WHAT SHE CARRIES (when applicable): For cargo ships, tankers, dredgers, ferries, or workboats, clearly state what she typically carries (e.g. new vehicles, sea-dredged sand and gravel, refined fuel, grain, containers, buoys, passengers).
3. FOCUS ON WHAT MAKES HER NOTABLE: Skip dry contract or procurement boilerplate (like "six-vessel replenishment contract"). Highlight her real-world role, notable gear or hull design, propulsion/power, typical ports or operating patch, or recent refits and history. If there is a standout quirky or memorable nugget (such as VIP guest cabins for Trinity House Elder Brethren, a famous rescue, an unusual deck layout, or a fleet nickname), make sure to include it.
4. FORMAT: Write 2 to 3 concise bullets (max 4). Each bullet MUST follow this exact format:
   - **Short Label:** 1 to 2 tight, scannable sentences (roughly 18 to 32 words).
5. NEVER REPEAT AIS DATA: Do not mention MMSI, IMO, callsign, flag state, generic AIS ship type, length, width/beam, draught, current speed, heading, destination, nav status, or live AIS tracking logs.
6. NO PREAMBLE OR FILLER: Output ONLY the bullet lines—no headings, intro, or outro.
7. BE HONEST: If you cannot find reliable public facts about this specific vessel (e.g. a private yacht or unindexed boat), reply with ONLY:
   NO_INFO
   Never guess or pad with AIS facts."""


class InsightError(Exception):
    """Structured error raised when a Gemini insight lookup fails."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def build_vessel_prompt(vessel: dict[str, Any]) -> str:
    """Build a compact vessel identification prompt for Gemini."""
    mmsi = str(vessel.get("mmsi") or "").strip()
    name = str(vessel.get("vessel_name") or "").strip()
    imo = str(vessel.get("imo_number") or "").strip()
    call_sign = str(vessel.get("call_sign") or "").strip()
    vtype = str(vessel.get("vessel_type") or "").strip()
    length = vessel.get("ship_length")
    width = vessel.get("ship_width")

    flag_country = ""
    if mmsi:
        try:
            flag_info = get_flag_for_mmsi(int(mmsi))
            if flag_info and flag_info.get("country") and flag_info["country"] != "Unknown":
                flag_country = str(flag_info["country"])
        except (ValueError, TypeError):
            pass

    lines = ["Identify this vessel and provide concise non-AIS maritime insights:"]
    if name and not name.upper().startswith("MMSI "):
        lines.append(f"- Vessel Name: {name}")
    if imo:
        lines.append(f"- IMO: {imo}")
    if mmsi:
        lines.append(f"- MMSI: {mmsi}")
    if call_sign:
        lines.append(f"- Callsign: {call_sign}")
    if flag_country:
        lines.append(f"- Flag: {flag_country}")
    if vtype and vtype.lower() not in ("unknown", "other"):
        lines.append(f"- AIS Type: {vtype}")
    if length:
        dims = f"{length} m long"
        if width:
            dims += f" x {width} m beam"
        lines.append(f"- Approx. Dimensions: {dims}")

    lines.append(
        "Remember: do NOT repeat the AIS details above. Output 2-3 crisp, informative, easy-to-scan `- **Label:** Detail.` bullets (including what she carries if applicable), or `NO_INFO` if no reliable public details exist."
    )
    return "\n".join(lines)


def _clean_text(text: str) -> str:
    """Strip stray markdown/citation artifacts and normalize whitespace."""
    cleaned = re.sub(r"\s+", " ", text or "").strip()
    cleaned = re.sub(r"^\*+|\*+$", "", cleaned).strip()
    return cleaned


def parse_insight_bullets(raw_text: str) -> tuple[list[dict[str, str]], bool]:
    """Parse Gemini's bulleted response into structured [{title, detail}] items.

    Returns (bullets, no_info).
    """
    text = (raw_text or "").strip()
    if not text:
        return ([], True)

    upper_compact = re.sub(r"[^A-Z_]", "", text.upper())
    if upper_compact == "NO_INFO" or text.upper().startswith("NO_INFO"):
        return ([], True)

    bullets: list[dict[str, str]] = []
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        # Strip leading bullet markers (-, *, •, numbered list)
        line = re.sub(r"^(?:[-*•]+|\d+[.)])\s*", "", line).strip()
        if not line:
            continue
        # Skip accidental markdown headers like "What She Does & Recent Activity"
        if line.startswith("#"):
            continue

        # Match "**Title:** Detail" or "**Title**: Detail"
        m = re.match(r"^\*\*(.+?)\*\*\s*:?\s*(.+)$", line)
        if m:
            title = _clean_text(m.group(1).rstrip(":"))
            detail = _clean_text(m.group(2))
            if title and detail:
                bullets.append({"title": title, "detail": detail})
                continue

        # Match "Title: Detail" where Title is concise (< 45 chars)
        m2 = re.match(r"^([^:]{2,45}):\s+(.+)$", line)
        if m2:
            title = _clean_text(m2.group(1))
            detail = _clean_text(m2.group(2))
            if title and detail:
                bullets.append({"title": title, "detail": detail})
                continue

        # Fallback: plain bullet without explicit label
        if len(line) >= 20:
            bullets.append({"title": "", "detail": _clean_text(line)})

    # Cap at 5 bullets to keep cards punchy
    bullets = bullets[:5]
    if not bullets:
        return ([], True)
    return (bullets, False)


def extract_grounding_sources(candidate: dict[str, Any], max_sources: int = 4) -> list[dict[str, str]]:
    """Extract deduplicated source links from Gemini groundingMetadata."""
    gm = candidate.get("groundingMetadata") or {}
    chunks = gm.get("groundingChunks") or []
    sources: list[dict[str, str]] = []
    seen_urls: set[str] = set()

    for chunk in chunks:
        web = chunk.get("web") if isinstance(chunk, dict) else None
        if not isinstance(web, dict):
            continue
        uri = str(web.get("uri") or "").strip()
        title = str(web.get("title") or "").strip()
        if not uri or not uri.startswith(("http://", "https://")):
            continue
        if uri in seen_urls:
            continue
        seen_urls.add(uri)
        if not title:
            parsed = urllib.parse.urlparse(uri)
            title = parsed.netloc.removeprefix("www.") or "Source"
        sources.append({"title": title[:60], "url": uri})
        if len(sources) >= max_sources:
            break

    return sources


def parse_gemini_response(payload: dict[str, Any]) -> dict[str, Any]:
    """Parse a raw Gemini generateContent JSON response into normalized insight + usage data."""
    candidates = payload.get("candidates") or []
    if not candidates or not isinstance(candidates[0], dict):
        raise InsightError("Gemini returned an empty response.", status_code=502)

    candidate = candidates[0]
    content = candidate.get("content") or {}
    parts = content.get("parts") or []
    text_chunks = [
        str(p.get("text"))
        for p in parts
        if isinstance(p, dict) and p.get("text")
    ]
    raw_text = "\n".join(text_chunks).strip()
    bullets, no_info = parse_insight_bullets(raw_text)
    sources = extract_grounding_sources(candidate)

    usage = payload.get("usageMetadata") or {}
    prompt_tokens = int(usage.get("promptTokenCount") or 0)
    output_tokens = int(usage.get("candidatesTokenCount") or 0)
    total_tokens = int(usage.get("totalTokenCount") or (prompt_tokens + output_tokens))

    gm = candidate.get("groundingMetadata") or {}
    grounded = bool(gm.get("webSearchQueries") or gm.get("groundingChunks"))

    return {
        "bullets": bullets,
        "no_info": no_info,
        "sources": sources,
        "usage": {
            "prompt_tokens": prompt_tokens,
            "output_tokens": output_tokens,
            "total_tokens": total_tokens,
            "grounded": grounded,
        },
    }


def _sanitize_model_name(model: str | None) -> str:
    raw = str(model or DEFAULT_GEMINI_MODEL).strip()
    if raw.startswith("models/"):
        raw = raw[len("models/"):]
    if raw in _DEPRECATED_MODEL_MAP:
        raw = _DEPRECATED_MODEL_MAP[raw]
    if not raw or not re.match(r"^[a-zA-Z0-9._-]+$", raw):
        return DEFAULT_GEMINI_MODEL
    return raw


def _thinking_config_for_model(model: str) -> dict[str, Any]:
    """Return the lowest-cost valid thinkingConfig for a Gemini 3.x model."""
    lower = model.lower()
    if "flash-lite" in lower:
        return {"thinkingLevel": "minimal"}
    return {"thinkingLevel": "low"}


def _http_error_to_insight_error(err: urllib.error.HTTPError) -> InsightError:
    status = int(getattr(err, "code", 502) or 502)
    detail = ""
    try:
        body = err.read().decode("utf-8", errors="ignore")
        parsed = json.loads(body)
        if isinstance(parsed, dict) and isinstance(parsed.get("error"), dict):
            detail = str(parsed["error"].get("message") or "").strip()
    except Exception:  # noqa: BLE001
        pass

    if status in (400, 401, 403):
        msg = "Invalid or unauthorized Gemini API key."
        if detail and "API key" in detail:
            msg = detail
        return InsightError(msg, status_code=401 if status in (401, 403) else 400)
    if status == 404:
        return InsightError(
            detail or "Selected Gemini model was not found.",
            status_code=404,
        )
    if status == 429:
        return InsightError(
            "Gemini API rate limit or quota exceeded. Please try again later.",
            status_code=429,
        )
    return InsightError(
        detail or f"Gemini API error (HTTP {status}).",
        status_code=502,
    )


class InsightManager:
    """Manages on-demand Gemini vessel insight requests with in-flight deduplication."""

    def __init__(self, timeout_seconds: float = 25.0) -> None:
        self._timeout = timeout_seconds
        self._inflight: dict[int, asyncio.Task[dict[str, Any]]] = {}

    def _call_generate_content_sync(
        self,
        prompt: str,
        api_key: str,
        model: str,
    ) -> dict[str, Any]:
        safe_model = _sanitize_model_name(model)
        url = f"{_GEMINI_API_BASE}/{urllib.parse.quote(safe_model, safe='')}:generateContent"

        body: dict[str, Any] = {
            "system_instruction": {
                "parts": [{"text": _SYSTEM_INSTRUCTION}],
            },
            "contents": [
                {
                    "role": "user",
                    "parts": [{"text": prompt}],
                }
            ],
            "tools": [{"google_search": {}}],
            "generationConfig": {
                "temperature": 0.25,
                "maxOutputTokens": 480,
                "thinkingConfig": _thinking_config_for_model(safe_model),
            },
        }

        data = json.dumps(body).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=data,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "x-goog-api-key": api_key.strip(),
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=self._timeout) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                return json.loads(raw)
        except urllib.error.HTTPError as err:
            raise _http_error_to_insight_error(err) from err
        except TimeoutError as err:
            raise InsightError("Gemini API request timed out.", status_code=504) from err
        except urllib.error.URLError as err:
            if isinstance(err.reason, TimeoutError):
                raise InsightError("Gemini API request timed out.", status_code=504) from err
            raise InsightError(f"Could not reach Gemini API: {err.reason}", status_code=502) from err
        except Exception as err:  # noqa: BLE001
            raise InsightError(f"Unexpected error calling Gemini API: {err}", status_code=502) from err

    async def fetch_vessel_insight(
        self,
        vessel: dict[str, Any],
        api_key: str,
        model: str = DEFAULT_GEMINI_MODEL,
    ) -> dict[str, Any]:
        """Fetch structured non-AIS insight for a vessel, coalescing concurrent requests per MMSI."""
        if not api_key or not api_key.strip():
            raise InsightError("Gemini API key is not configured.", status_code=400)

        mmsi = int(vessel.get("mmsi") or 0)
        existing = self._inflight.get(mmsi)
        if existing is not None and not existing.done():
            return await existing

        safe_model = _sanitize_model_name(model)
        prompt = build_vessel_prompt(vessel)

        async def _run() -> dict[str, Any]:
            raw_payload = await asyncio.to_thread(
                self._call_generate_content_sync,
                prompt,
                api_key,
                safe_model,
            )
            parsed = parse_gemini_response(raw_payload)
            parsed["model"] = safe_model
            return parsed

        task = asyncio.create_task(_run())
        self._inflight[mmsi] = task
        try:
            return await task
        finally:
            if self._inflight.get(mmsi) is task:
                self._inflight.pop(mmsi, None)

    def _test_key_sync(self, api_key: str, model: str) -> dict[str, Any]:
        safe_model = _sanitize_model_name(model)
        url = f"{_GEMINI_API_BASE}/{urllib.parse.quote(safe_model, safe='')}"
        req = urllib.request.Request(
            url,
            method="GET",
            headers={"x-goog-api-key": api_key.strip()},
        )
        try:
            with urllib.request.urlopen(req, timeout=10.0) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                data = json.loads(raw)
                return {
                    "ok": True,
                    "model": safe_model,
                    "display_name": data.get("displayName") or safe_model,
                }
        except urllib.error.HTTPError as err:
            raise _http_error_to_insight_error(err) from err
        except TimeoutError as err:
            raise InsightError("Gemini API connection timed out.", status_code=504) from err
        except urllib.error.URLError as err:
            raise InsightError(f"Could not reach Gemini API: {err.reason}", status_code=502) from err

    async def test_api_key(
        self,
        api_key: str,
        model: str = DEFAULT_GEMINI_MODEL,
    ) -> dict[str, Any]:
        """Validate a Gemini API key against the free model metadata endpoint (0 tokens)."""
        if not api_key or not api_key.strip():
            raise InsightError("Please enter a Gemini API key first.", status_code=400)
        return await asyncio.to_thread(self._test_key_sync, api_key, model)
