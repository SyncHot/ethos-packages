#!/usr/bin/env python3
"""
Model poller for Open WebUI package.
Polls Qwen4 broker /v1/models every MODEL_REFRESH_INTERVAL seconds,
detects changes and logs them. In a full implementation this would trigger
a refresh of the Open WebUI model list via internal API or EthOS notification.
"""
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path

BROKER_URL = "http://192.168.50.119:8080/v1/models"
INTERVAL = int(os.getenv("MODEL_REFRESH_INTERVAL", "30"))
STATE_FILE = "/app/backend/data/model_state.json"
TRIGGER_URL = os.getenv("MODEL_REFRESH_TRIGGER_URL", "http://open-webui:8080/api/models/reload")

def fetch_models():
    try:
        with urllib.request.urlopen(BROKER_URL, timeout=10) as resp:
            data = resp.read()
            models = json.loads(data)
            return models
    except Exception as e:
        print(f"[model-poller] Error fetching models: {e}")
        return None

def load_state():
    if Path(STATE_FILE).exists():
        try:
            with open(STATE_FILE) as f:
                return json.load(f)
        except Exception as e:
            print(f"[model-poller] Error loading state: {e}")
    return None

def save_state(state):
    try:
        Path(STATE_FILE).parent.mkdir(parents=True, exist_ok=True)
        with open(STATE_FILE, "w") as f:
            json.dump(state, f)
    except Exception as e:
        print(f"[model-poller] Error saving state: {e}")

def trigger_refresh():
    if not TRIGGER_URL:
        print("[model-poller] No trigger URL configured, skipping refresh trigger")
        return
    try:
        req = urllib.request.Request(TRIGGER_URL, method="POST")
        with urllib.request.urlopen(req, timeout=5) as resp:
            code = resp.getcode()
            print(f"[model-poller] Refresh trigger succeeded: {TRIGGER_URL} -> HTTP {code}")
    except urllib.error.HTTPError as e:
        print(f"[model-poller] Refresh trigger HTTP error: {TRIGGER_URL} -> {e.code} {e.reason}")
    except Exception as e:
        print(f"[model-poller] Refresh trigger unavailable: {TRIGGER_URL} -> {e}")

def main():
    print(f"[model-poller] Starting poller with interval {INTERVAL}s")
    last = None
    while True:
        models = fetch_models()
        if models is not None:
            if models != last:
                now = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime())
                try:
                    count = len(models) if isinstance(models, list) else 1
                except Exception:
                    count = "?"
                print(f"[model-poller] Model list changed at {now}: {count} models")
                trigger_refresh()
                last = models
                save_state(models)
            else:
                print("[model-poller] No change")
        time.sleep(INTERVAL)

if __name__ == "__main__":
    main()
