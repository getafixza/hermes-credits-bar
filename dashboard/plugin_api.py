"""Credits Bar. Read-only provider balance API using Hermes-managed credentials.

Authenticated requests go only to fixed provider HTTPS endpoints. Credentials
are resolved for the active profile and never returned or persisted here.
"""
from __future__ import annotations

import json
import logging
import os
import re
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextvars import copy_context
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)
router = APIRouter()

PLUGIN_ID = "credits-bar"
USER_AGENT = "Hermes-CreditsBar/1.0.1"
TIMEOUT_SECONDS = 12
MAX_RESPONSE_BYTES = 512 * 1024

# ---------------------------------------------------------------------------
# Built-in platform catalog: every field the plugin understands, filled in.
# Users can edit any of these, disable one, delete one, or add their own.
# ---------------------------------------------------------------------------

_BUILTIN: list[dict[str, Any]] = [
    {
        "id": "kie",
        "name": "Kie.ai",
        "adapter": "kie",
        "enabled": True,
        "icon": "kie",
        "iconUrl": "",
        "topUpUrl": "https://kie.ai/billing",
        "apiKeyEnv": "KIE_API_KEY",
        "workspaceId": "",
        "settings": {"unit": "credits", "decimals": 2, "display": "number", "lowThreshold": 50},
    },
    {
        "id": "lovable",
        "name": "Lovable",
        "adapter": "lovable",
        "enabled": True,
        "icon": "lovable",
        "iconUrl": "",
        "topUpUrl": "https://lovable.dev/settings/plans",
        "apiKeyEnv": "LOVABLE_API_KEY",
        "workspaceId": "",
        "settings": {"unit": "credits", "decimals": 2, "display": "number", "lowThreshold": 10},
    },
    {
        "id": "claude",
        "name": "Claude",
        "adapter": "none",
        "enabled": True,
        "icon": "claude",
        "iconUrl": "",
        "topUpUrl": "https://console.anthropic.com/settings/billing",
        "apiKeyEnv": "",
        "workspaceId": "",
        "settings": {"unit": "usd", "decimals": 2, "display": "icon", "lowThreshold": 0},
    },
    {
        "id": "chatgpt",
        "name": "ChatGPT",
        "adapter": "none",
        "enabled": True,
        "icon": "chatgpt",
        "iconUrl": "",
        "topUpUrl": "https://platform.openai.com/settings/organization/billing",
        "apiKeyEnv": "",
        "workspaceId": "",
        "settings": {"unit": "usd", "decimals": 2, "display": "icon", "lowThreshold": 0},
    },
    {
        "id": "gemini",
        "name": "Gemini",
        "adapter": "none",
        "enabled": True,
        "icon": "gemini",
        "iconUrl": "",
        "topUpUrl": "https://aistudio.google.com/app/billing",
        "apiKeyEnv": "",
        "workspaceId": "",
        "settings": {"unit": "usd", "decimals": 2, "display": "icon", "lowThreshold": 0},
    },
]

_ADAPTERS = ("kie", "lovable", "openrouter", "deepseek", "none")
_PROVIDER_KEYS = {"kie": "KIE_API_KEY", "lovable": "LOVABLE_API_KEY", "openrouter": "OPENROUTER_API_KEY", "deepseek": "DEEPSEEK_API_KEY"}

# Settings are deliberately small and typed so the settings page can render one
# consistent editor for every platform.
_DEFAULT_SETTINGS = {"unit": "credits", "decimals": 2, "display": "number", "lowThreshold": 0}

_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,39}$")

# ---------------------------------------------------------------------------
# Config storage: <HERMES_HOME>/plugin-data/credits-bar/config.json
# ---------------------------------------------------------------------------


def _data_dir() -> Path:
    from hermes_state import get_hermes_home, mkdir_under_hermes_home

    return mkdir_under_hermes_home(get_hermes_home() / "plugin-data" / PLUGIN_ID)


def _config_path() -> Path:
    return _data_dir() / "config.json"


def _lock() -> threading.Lock:
    holder = getattr(_lock, "_lock", None)
    if holder is None:
        holder = threading.Lock()
        _lock._lock = holder  # type: ignore[attr-defined]
    return holder


# The "Buy Me a Coffee" donation button. The default URL is Chris's
# TreasureLight Media "Buy Me a Coffee" page, which hosts the PayPal button.
# Point `url` at any https:// page to change it later.
_DONATION_ICONS = ("coffee", "beer", "cup", "heart", "gift", "star", "none")
_DONATION_DEFAULTS: dict[str, Any] = {
    "enabled": False,
    "label": "Buy Me a Coffee",
    "hover": "Buy Me a Coffee",
    "url": "https://treasurelightmedia.com/buy-me-a-coffee/",
    "icon": "coffee",
    "showLabel": False,   # button label off by default: icon only
    "showHover": True,    # hover tooltip on by default
}


def _normalize_donation(raw: Any) -> dict[str, Any]:
    """Validate the donation-button record. Raises HTTPException(422) on a bad URL."""
    merged = {**_DONATION_DEFAULTS, **(raw if isinstance(raw, dict) else {})}
    label = str(merged.get("label") or "").strip()[:40] or _DONATION_DEFAULTS["label"]
    hover = str(merged.get("hover") or "").strip()[:60] or _DONATION_DEFAULTS["hover"]
    url = str(merged.get("url") or "").strip()
    if url and not url.startswith("https://"):
        raise HTTPException(status_code=422, detail="donation url must be https://")
    icon = str(merged.get("icon") or "coffee").strip().lower()[:20]
    if icon not in _DONATION_ICONS:
        icon = "coffee"
    return {
        "enabled": bool(merged.get("enabled", True)),
        "label": label,
        "hover": hover,
        "url": url,
        "icon": icon,
        "showLabel": bool(merged.get("showLabel", False)),
        "showHover": bool(merged.get("showHover", True)),
    }


def _defaults() -> dict[str, Any]:
    return {
        "version": 1,
        "settings": {"refreshSeconds": 300, "showZero": True, "compact": False},
        "donation": dict(_DONATION_DEFAULTS),
        "platforms": [json.loads(json.dumps(p)) for p in _BUILTIN],
    }


def _normalize_platform(raw: dict[str, Any], *, existing: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    """Validate + coerce one platform record. Raises HTTPException(422) on bad input."""
    if not isinstance(raw, dict):
        raise HTTPException(status_code=422, detail="platform must be an object")
    base = json.loads(json.dumps(existing or {}))
    merged = {**base, **raw}
    pid = str(merged.get("id") or "").strip().lower()
    if not _ID_RE.match(pid):
        raise HTTPException(status_code=422, detail="id must be lowercase letters, digits, '-' or '_' (max 40)")
    adapter = str(merged.get("adapter") or "none").strip()
    if adapter == "usage_json":
        # Preserve legacy custom entries as links, not arbitrary credential destinations.
        adapter = "none"
    if adapter not in _ADAPTERS:
        raise HTTPException(status_code=422, detail=f"adapter must be one of {', '.join(_ADAPTERS)}")
    name = str(merged.get("name") or pid).strip()[:60] or pid
    icon = str(merged.get("icon") or "").strip()[:40]
    icon_url = str(merged.get("iconUrl") or "").strip()
    if icon_url and not icon_url.startswith(("https://", "data:image/")):
        raise HTTPException(status_code=422, detail="iconUrl must be https:// or a data:image/ URL")
    top_url = str(merged.get("topUpUrl") or "").strip()
    if top_url and not top_url.startswith("https://"):
        raise HTTPException(status_code=422, detail="topUpUrl must be https://")
    api_env = _PROVIDER_KEYS.get(adapter, "")
    workspace = str(merged.get("workspaceId") or "").strip()[:80]
    raw_settings = merged.get("settings") if isinstance(merged.get("settings"), dict) else {}
    settings = {**_DEFAULT_SETTINGS, **raw_settings}
    unit = str(settings.get("unit") or "credits")[:12]
    display = str(settings.get("display") or "number")
    if display not in ("number", "icon", "hidden"):
        display = "number"
    try:
        decimals = max(0, min(4, int(settings.get("decimals", 2))))
    except (TypeError, ValueError):
        decimals = 2
    try:
        low = float(settings.get("lowThreshold", 0) or 0)
    except (TypeError, ValueError):
        low = 0.0
    # Overrides cannot redirect a provider key or select another credential.
    return {
        "id": pid,
        "name": name,
        "adapter": adapter,
        "enabled": bool(merged.get("enabled", True)),
        "icon": icon,
        "iconUrl": icon_url,
        "topUpUrl": top_url,
        "apiKeyEnv": api_env,
        "workspaceId": workspace,
        "settings": {"unit": unit, "decimals": decimals, "display": display, "lowThreshold": low},
        "options": {},
    }


def _load() -> dict[str, Any]:
    path = _config_path()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict) or not isinstance(data.get("platforms"), list):
            return _defaults()
        defaults = _defaults()
        platforms = []
        for raw in data["platforms"]:
            try:
                platforms.append(_normalize_platform(raw))
            except HTTPException:
                continue
        try:
            donation = _normalize_donation(data.get("donation"))
        except HTTPException:
            donation = _normalize_donation(None)
        return {
            "version": 1,
            "settings": {**defaults["settings"], **(data.get("settings") if isinstance(data.get("settings"), dict) else {})},
            "donation": donation,
            "platforms": platforms if platforms else defaults["platforms"],
        }
    except FileNotFoundError:
        return _defaults()
    except Exception as exc:  # corrupt file: fall back rather than break the bar
        logger.warning("credits-bar: unreadable config (%s); using defaults", exc)
        return _defaults()


def _save(cfg: dict[str, Any]) -> None:
    path = _config_path()
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(cfg, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, path)


# ---------------------------------------------------------------------------
# ---------------------------------------------------------------------------
# HTTP: strict redirects so an Authorization header never leaves the origin
# ---------------------------------------------------------------------------


class _StrictRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: D401
        parts = urllib.parse.urlparse(newurl)
        origin = urllib.parse.urlparse(req.full_url)
        if parts.scheme != "https" or parts.netloc != origin.netloc:
            return None
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_OPENER = urllib.request.build_opener(
    _StrictRedirectHandler,
    urllib.request.HTTPSHandler(context=ssl.create_default_context()),
)


def _get_json(request: urllib.request.Request) -> Any:
    with _OPENER.open(request, timeout=TIMEOUT_SECONDS) as response:
        raw = response.read(MAX_RESPONSE_BYTES + 1)
        if len(raw) > MAX_RESPONSE_BYTES:
            raise ValueError("response-too-large")
    return json.loads(raw.decode("utf-8", errors="replace"))


# ---------------------------------------------------------------------------
# Adapters: request builder + response normalizer, one pair per kind
# ---------------------------------------------------------------------------


def _num(value: Any) -> Optional[float]:
    try:
        out = float(value)
    except (TypeError, ValueError):
        return None
    if out != out or out in (float("inf"), float("-inf")):
        return None
    return out


def _json_path(body: Any, path: str) -> Any:
    """Walk a dotted path (``a.b.0.c``) through JSON, tolerating missing nodes."""
    cur = body
    for part in [p for p in path.split(".") if p != ""]:
        if isinstance(cur, dict):
            cur = cur.get(part)
        elif isinstance(cur, list) and part.lstrip("-").isdigit():
            idx = int(part)
            cur = cur[idx] if -len(cur) <= idx < len(cur) else None
        else:
            return None
        if cur is None:
            return None
    return cur


def _read_provider_secret(name: str) -> Optional[str]:
    if name not in _PROVIDER_KEYS.values():
        return None
    from agent.secret_scope import get_secret
    return (get_secret(name) or "").strip() or None


def _build_request(platform: dict[str, Any]) -> tuple[Optional[urllib.request.Request], str]:
    """Only fixed HTTPS origins and fixed provider-specific key names are allowed."""
    adapter = platform.get("adapter") or "none"
    name = _PROVIDER_KEYS.get(adapter)
    if not name:
        return None, "no balance API for this platform"
    if adapter == "lovable":
        ws = str(platform.get("workspaceId") or "")
        if not ws or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", ws):
            return None, "valid Lovable workspace ID required"
        url = f"https://api.lovable.dev/v1/workspaces/{urllib.parse.quote(ws, safe='')}/credits/balance"
    else:
        url = {"kie": "https://api.kie.ai/api/v1/chat/credit",
               "openrouter": "https://openrouter.ai/api/v1/credits",
               "deepseek": "https://api.deepseek.com/user/balance"}[adapter]
    key = _read_provider_secret(name)
    if not key:
        return None, f"Configure {name} in Hermes plugin settings"
    headers = {"Accept": "application/json", "User-Agent": USER_AGENT}
    if adapter == "lovable":
        headers["Lovable-API-Key"] = key
        headers["Lovable-Version"] = "2026-09-11"
    else:
        headers["Authorization"] = "Bearer " + key
    return urllib.request.Request(url, headers=headers), ""


def _normalize(platform: dict[str, Any], body: Any) -> tuple[Optional[float], str, str]:
    """Turn an API response body into (value, currency, error)."""
    adapter = platform.get("adapter") or "none"
    if adapter == "kie":
        data = body.get("data") if isinstance(body, dict) else None
        val = _num(data if not isinstance(data, dict) else data.get("credits"))
        return (val, "credits", "") if val is not None else (None, "", "unexpected response (data)")
    if adapter == "lovable":
        raw = body.get("available_credits") if isinstance(body, dict) else None
        val = _num(raw)
        return (val, "credits", "") if val is not None else (None, "", "unexpected response (available_credits)")
    if adapter == "openrouter":
        data = body.get("data") if isinstance(body, dict) else None
        if isinstance(data, dict):
            total, used = _num(data.get("total_credits")), _num(data.get("total_usage"))
            if total is not None and used is not None:
                return max(0.0, total - used), "usd", ""
        return None, "", "unexpected response (data.total_credits/total_usage)"
    if adapter == "deepseek":
        infos = body.get("balance_infos") if isinstance(body, dict) else None
        if isinstance(infos, list) and infos:
            total, currency = 0.0, "usd"
            found = False
            for info in infos:
                if not isinstance(info, dict):
                    continue
                currency = str(info.get("currency") or currency)[:8].lower()
                v = _num(info.get("total_balance"))
                if v is not None:
                    total += v
                    found = True
            if found:
                return round(total, 6), ("usd" if currency.upper() == "USD" else currency), ""
        return None, "", "unexpected response (balance_infos)"
    return None, "", "no balance API for this platform"


def _format_value(value: float, unit: str, decimals: int) -> str:
    if unit == "usd" or unit == "$":
        return f"${value:,.{decimals}f}"
    if unit in ("", "credits", "credit"):
        return f"{value:,.{decimals}f}"
    return f"{value:,.{decimals}f} {unit}"


def _fetch_balance(platform: dict[str, Any]) -> dict[str, Any]:
    """Fetch one platform's balance. Never raises; always answers a row shape."""
    pid = platform.get("id")
    started = time.time()
    if platform.get("adapter") == "none":
        return {"id": pid, "status": "link-only", "value": None, "error": "", "checkedAt": time.time()}
    try:
        request, err = _build_request(platform)
        if request is None:
            return {"id": pid, "status": "error", "value": None, "error": err, "checkedAt": time.time()}
        body = _get_json(request)
        value, currency, err = _normalize(platform, body)
        if value is None:
            return {"id": pid, "status": "error", "value": None, "error": err or "unexpected response", "checkedAt": time.time()}
        settings = platform.get("settings") or {}
        return {
            "id": pid,
            "status": "ok",
            "value": round(value, 6),
            "label": _format_value(value, settings.get("unit") or currency, int(settings.get("decimals", 2))),
            "currency": currency,
            "error": "",
            "checkedAt": time.time(),
            "ms": int((time.time() - started) * 1000),
        }
    except urllib.error.HTTPError as exc:
        hint = "invalid key" if exc.code in (401, 403) else ("wrong workspace/plan" if exc.code == 404 else f"HTTP {exc.code}")
        return {"id": pid, "status": "error", "value": None, "error": f"{hint} (HTTP {exc.code})", "checkedAt": time.time()}
    except urllib.error.URLError as exc:
        return {"id": pid, "status": "error", "value": None, "error": "provider network error", "checkedAt": time.time()}
    except Exception as exc:  # noqa: BLE001 - per-platform isolation
        return {"id": pid, "status": "error", "value": None, "error": f"provider request failed ({type(exc).__name__})", "checkedAt": time.time()}


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


class PlatformBody(BaseModel):
    id: Optional[str] = None
    name: Optional[str] = None
    adapter: Optional[str] = None
    enabled: Optional[bool] = None
    icon: Optional[str] = None
    iconUrl: Optional[str] = None
    topUpUrl: Optional[str] = None
    apiKeyEnv: Optional[str] = None
    workspaceId: Optional[str] = None
    settings: Optional[dict[str, Any]] = None
    options: Optional[dict[str, Any]] = None


class ConfigBody(BaseModel):
    settings: Optional[dict[str, Any]] = None
    platforms: list[PlatformBody] = Field(default_factory=list)
    donation: Optional[dict[str, Any]] = None


class DonationBody(BaseModel):
    enabled: Optional[bool] = None
    label: Optional[str] = None
    hover: Optional[str] = None
    url: Optional[str] = None
    icon: Optional[str] = None
    showLabel: Optional[bool] = None
    showHover: Optional[bool] = None


@router.get("/health")
def health() -> dict[str, Any]:
    return {"ok": True, "plugin": PLUGIN_ID}


@router.get("/config")
def get_config() -> dict[str, Any]:
    with _lock():
        cfg = _load()
    return cfg


@router.put("/config")
def put_config(body: ConfigBody) -> dict[str, Any]:
    with _lock():
        current = _load()
        seen: set[str] = set()
        platforms: list[dict[str, Any]] = []
        for item in body.platforms:
            raw = item.model_dump(exclude_none=True)
            existing = next((p for p in current["platforms"] if p["id"] == raw.get("id")), None)
            norm = _normalize_platform(raw, existing=existing)
            if norm["id"] in seen:
                raise HTTPException(status_code=422, detail=f"duplicate id: {norm['id']}")
            seen.add(norm["id"])
            platforms.append(norm)
        donation = _normalize_donation(body.donation) if body.donation is not None else _normalize_donation(current.get("donation"))
        cfg = {
            "version": 1,
            "settings": {**current.get("settings", {}), **(body.settings or {})},
            "donation": donation,
            "platforms": platforms,
        }
        _save(cfg)
    return cfg


@router.post("/config/platforms")
def add_platform(body: PlatformBody) -> dict[str, Any]:
    with _lock():
        cfg = _load()
        raw = body.model_dump(exclude_none=True)
        if not raw.get("id"):
            raw["id"] = f"custom-{uuid.uuid4().hex[:8]}"
        norm = _normalize_platform(raw)
        if any(p["id"] == norm["id"] for p in cfg["platforms"]):
            raise HTTPException(status_code=409, detail=f"platform '{norm['id']}' already exists")
        cfg["platforms"].append(norm)
        _save(cfg)
    return {"ok": True, "platform": norm, "config": cfg}


@router.put("/config/platforms/{platform_id}")
def update_platform(platform_id: str, body: PlatformBody) -> dict[str, Any]:
    with _lock():
        cfg = _load()
        idx = next((i for i, p in enumerate(cfg["platforms"]) if p["id"] == platform_id), None)
        if idx is None:
            raise HTTPException(status_code=404, detail=f"platform '{platform_id}' not found")
        raw = body.model_dump(exclude_none=True)
        raw["id"] = platform_id
        norm = _normalize_platform(raw, existing=cfg["platforms"][idx])
        cfg["platforms"][idx] = norm
        _save(cfg)
    return {"ok": True, "platform": norm, "config": cfg}


@router.delete("/config/platforms/{platform_id}")
def delete_platform(platform_id: str) -> dict[str, Any]:
    with _lock():
        cfg = _load()
        before = len(cfg["platforms"])
        cfg["platforms"] = [p for p in cfg["platforms"] if p["id"] != platform_id]
        if len(cfg["platforms"]) == before:
            raise HTTPException(status_code=404, detail=f"platform '{platform_id}' not found")
        _save(cfg)
    return {"ok": True, "config": cfg}


@router.post("/config/reset")
def reset_config() -> dict[str, Any]:
    with _lock():
        cfg = _defaults()
        _save(cfg)
    return cfg


@router.get("/balances")
def balances(refresh: bool = False) -> dict[str, Any]:
    cfg = _load()
    active = [p for p in cfg["platforms"] if p.get("enabled", True) and p.get("adapter") != "none"]
    link_only = [p["id"] for p in cfg["platforms"] if p.get("enabled", True) and p.get("adapter") == "none"]
    results: list[dict[str, Any]] = []
    if active:
        with ThreadPoolExecutor(max_workers=min(8, len(active))) as pool:
            futures = [pool.submit(copy_context().run, _fetch_balance, p) for p in active]
            results = [future.result() for future in futures]
    for pid in link_only:
        results.append({"id": pid, "status": "link-only", "value": None, "error": "", "checkedAt": time.time()})
    return {"balances": results, "fetchedAt": time.time()}


@router.put("/donation")
def put_donation(body: DonationBody) -> dict[str, Any]:
    with _lock():
        cfg = _load()
        patch = body.model_dump(exclude_none=True)
        cfg["donation"] = _normalize_donation({**(cfg.get("donation") or {}), **patch})
        _save(cfg)
    return {"donation": cfg["donation"]}


@router.get("/credential/status")
def credential_status() -> dict[str, Any]:
    return {"vars": {name: {"present": bool(_read_provider_secret(name))} for name in _PROVIDER_KEYS.values()}}
