#!/usr/bin/env python3
"""Post-deploy health & 5xx monitor for Twiiiins production auto-rollback."""

from __future__ import annotations

import argparse
import sys
import time
import urllib.error
import urllib.request

DEFAULT_PATHS = ("/", "/health", "/api/media/news", "/api/concerts")


def probe(url: str, timeout: float) -> tuple[bool, int | None, str]:
    req = urllib.request.Request(url, headers={"User-Agent": "twiiiins-post-deploy-monitor/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = getattr(resp, "status", 200)
            ok = 200 <= status < 400
            return ok, status, "ok" if ok else f"unexpected status {status}"
    except urllib.error.HTTPError as exc:
        return False, exc.code, f"HTTP {exc.code}"
    except Exception as exc:  # noqa: BLE001
        return False, None, str(exc)


def monitor(
    base_url: str,
    duration: float,
    interval: float,
    timeout: float,
    max_consecutive_failures: int,
    max_5xx: int,
    paths: tuple[str, ...] = DEFAULT_PATHS,
) -> int:
    base = base_url.rstrip("/")
    deadline = time.monotonic() + max(0.0, duration)
    consecutive_failures = 0
    total_5xx = 0
    round_num = 0

    while True:
        round_num += 1
        round_failed = False
        for path in paths:
            url = f"{base}{path}"
            ok, status, detail = probe(url, timeout)
            if status is not None and 500 <= status < 600:
                total_5xx += 1
            if not ok:
                round_failed = True
                print(f"[round {round_num}] FAIL {path} -> {detail} (5xx={total_5xx})", flush=True)
            else:
                print(f"[round {round_num}] OK   {path} -> {status}", flush=True)

            if total_5xx >= max_5xx:
                print(f"ROLLBACK TRIGGERED: total 5xx ({total_5xx}) >= {max_5xx}", file=sys.stderr, flush=True)
                return 1

        if round_failed:
            consecutive_failures += 1
            if consecutive_failures >= max_consecutive_failures:
                print(
                    f"ROLLBACK TRIGGERED: consecutive failures ({consecutive_failures}) >= {max_consecutive_failures}",
                    file=sys.stderr,
                    flush=True,
                )
                return 1
        else:
            consecutive_failures = 0

        remaining = deadline - time.monotonic()
        if remaining <= 0:
            print(f"MONITOR PASSED after {round_num} rounds (total 5xx={total_5xx}).", flush=True)
            return 0
        time.sleep(min(interval, remaining))


def main() -> int:
    parser = argparse.ArgumentParser(description="Monitor Twiiiins production endpoints after deploy.")
    parser.add_argument("base_url", help="Target base URL (e.g., https://twiiiins.com)")
    parser.add_argument("--duration", type=float, default=180.0, help="Total watch window in seconds (default: 180)")
    parser.add_argument("--interval", type=float, default=15.0, help="Seconds between probe rounds (default: 15)")
    parser.add_argument("--timeout", type=float, default=10.0, help="Per-request timeout in seconds (default: 10)")
    parser.add_argument("--max-consecutive-failures", type=int, default=3)
    parser.add_argument("--max-5xx", type=int, default=5)
    args = parser.parse_args()
    return monitor(
        base_url=args.base_url,
        duration=args.duration,
        interval=args.interval,
        timeout=args.timeout,
        max_consecutive_failures=args.max_consecutive_failures,
        max_5xx=args.max_5xx,
    )


if __name__ == "__main__":
    sys.exit(main())
