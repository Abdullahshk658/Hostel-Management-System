"""
gate_watcher.py — Smart Hostel Gate Recognition Service
========================================================
Runs locally on the same network as the IP camera.
Requires: pip install face_recognition opencv-python-headless requests numpy

For a display-capable environment (with a monitor), use:
  pip install opencv-python  (instead of opencv-python-headless)

Usage:
  python gate_watcher.py

Make sure to run encode_faces.py first to generate known_faces.json.
"""

import cv2
import face_recognition
import numpy as np
import requests
import json
import time
import logging
import os
import sys
import signal
from datetime import datetime
from pathlib import Path

# ─────────────────────────────────────────────────────────────
# LOGGING — Writes to both console and a rotating log file
# ─────────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler("gate_watcher.log", encoding="utf-8"),
    ],
)
logger = logging.getLogger(__name__)


# ═════════════════════════════════════════════════════════════
#   CONFIGURATION — Edit this block before running
# ═════════════════════════════════════════════════════════════

# ── Camera ───────────────────────────────────────────────────
def env_bool(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def env_camera_url(name: str, default: str | int) -> str | int:
    value = os.getenv(name)
    if value is None or value.strip() == "":
        return default
    value = value.strip()
    return int(value) if value.isdigit() else value


# RTSP stream URL. Format: rtsp://<user>:<password>@<ip>:<port>/<path>
# Common paths by brand:
#   Hikvision:  /Streaming/Channels/101
#   Dahua:      /cam/realmonitor?channel=1&subtype=0
#   Generic:    /stream1  or  /h264/ch1/main/av_stream
#
# To test locally with your laptop webcam, set to integer 0
CAMERA_RTSP_URL: str | int = env_camera_url(
    "CAMERA_RTSP_URL",
    "rtsp://admin:password@192.168.1.100:554/Streaming/Channels/101",
)

# Set to True to show a live OpenCV preview window (requires a display)
# Set to False for headless server deployments
SHOW_PREVIEW_WINDOW: bool = env_bool("SHOW_PREVIEW_WINDOW", True)

# ── Webhook ───────────────────────────────────────────────────
# URL of your Express.js server.
# Local dev:   http://localhost:5000/api/attendance/gate-scan
# Production:  https://your-server.railway.app/api/attendance/gate-scan
WEBHOOK_URL: str = os.getenv(
    "WEBHOOK_URL",
    "http://localhost:5000/api/attendance/gate-scan",
)

# Must match WEBHOOK_SECRET in your Express .env file
WEBHOOK_SECRET: str = os.getenv(
    "WEBHOOK_SECRET",
    "d356bdb340e1e3e6b867e510c1758af25270490134a8aba4dfad2fc39eb2dd6c",
)

# ── Recognition ───────────────────────────────────────────────
# Path to the known_faces.json produced by encode_faces.py
KNOWN_FACES_FILE: str = os.getenv("KNOWN_FACES_FILE", "known_faces.json")

# Tolerance threshold for face matching (lower = stricter).
# 0.45 is strict but accurate; 0.60 is the face_recognition default.
# Recommended starting point: 0.50
FACE_RECOGNITION_TOLERANCE: float = float(os.getenv("FACE_RECOGNITION_TOLERANCE", "0.50"))

# Cooldown in seconds — prevents duplicate events for the same student
# while they linger at the gate. 60 seconds is a safe default.
COOLDOWN_SECONDS: int = int(os.getenv("COOLDOWN_SECONDS", "60"))

# ── Performance ───────────────────────────────────────────────
# Process 1 in every N frames for face detection.
# Higher N = less CPU usage but slower response time.
# At 25 fps: N=5 → checks 5x/sec, N=25 → checks 1x/sec
PROCESS_EVERY_N_FRAMES: int = int(os.getenv("PROCESS_EVERY_N_FRAMES", "5"))

# Scale frames down before recognition to speed up detection.
# 0.25 = process at 25% of original resolution (4× faster, slightly less accurate)
# 0.50 = process at 50% (2× faster, better accuracy)
FRAME_SCALE_FACTOR: float = float(os.getenv("FRAME_SCALE_FACTOR", "0.25"))

# Face detection model: "hog" (CPU-friendly) or "cnn" (GPU, more accurate)
DETECTION_MODEL: str = os.getenv("DETECTION_MODEL", "hog")

# ═════════════════════════════════════════════════════════════


# ─────────────────────────────────────────────────────────────
# DATA LOADING
# ─────────────────────────────────────────────────────────────

def load_known_faces(filepath: str) -> tuple[list[np.ndarray], list[str], list[str]]:
    """
    Load known face encodings from the JSON file produced by encode_faces.py.

    Returns:
        known_encodings  — list of 128-d numpy arrays (one per encoding)
        known_ids        — list of student UUIDs (parallel to encodings)
        known_names      — list of student names  (parallel to encodings)

    A student with multiple photos will appear multiple times in the lists.
    face_recognition.compare_faces works correctly with duplicates — it will
    match ANY of the student's encodings, improving accuracy.
    """
    path = Path(filepath)
    if not path.exists():
        logger.error(f"Known faces file not found: {filepath}")
        logger.error("Run `python encode_faces.py` first to generate it.")
        sys.exit(1)

    with open(path, "r") as f:
        data = json.load(f)

    known_encodings: list[np.ndarray] = []
    known_ids: list[str] = []
    known_names: list[str] = []

    for student in data.get("students", []):
        student_id = student["id"]
        student_name = student.get("name", student_id)
        # Use "encodings" (all photos) if available, fall back to single "encoding"
        raw_encodings = student.get("encodings", [student.get("encoding")])

        for raw_enc in raw_encodings:
            if raw_enc is None:
                continue
            try:
                enc_array = np.array(raw_enc, dtype=np.float64)
                if enc_array.shape != (128,):
                    logger.warning(f"Invalid encoding shape for {student_name}: {enc_array.shape}")
                    continue
                known_encodings.append(enc_array)
                known_ids.append(student_id)
                known_names.append(student_name)
            except (ValueError, TypeError) as e:
                logger.warning(f"Skipping bad encoding for {student_name}: {e}")

    if not known_encodings:
        logger.error("No valid encodings loaded. Cannot start.")
        sys.exit(1)

    unique_students = len(set(known_ids))
    logger.info(
        f"✅ Loaded {len(known_encodings)} encoding(s) "
        f"for {unique_students} student(s) from '{filepath}'"
    )
    return known_encodings, known_ids, known_names


# ─────────────────────────────────────────────────────────────
# WEBHOOK
# ─────────────────────────────────────────────────────────────

def send_gate_event(
    student_id: str,
    confidence: float,
    session: requests.Session
) -> bool:
    """
    POST to the Express.js webhook to record the gate scan.
    Uses a persistent requests.Session for connection pooling.

    Returns True on HTTP 200, False otherwise.
    Never raises — errors are logged and the video loop continues.
    """
    payload = {
        "studentId": student_id,
        "confidenceScore": round(confidence, 4),
        "cameraId": "main-gate",
        "timestamp": datetime.utcnow().isoformat() + "Z",
    }

    headers = {
        "Content-Type": "application/json",
        # Shared secret validated by the Express middleware
        "X-Webhook-Secret": WEBHOOK_SECRET,
    }

    try:
        response = session.post(
            WEBHOOK_URL,
            json=payload,
            headers=headers,
            timeout=8,  # Never block the video loop longer than this
        )

        if response.status_code == 200:
            body = response.json()
            logger.info(
                f"📡 Webhook OK — {body.get('studentName', student_id)} "
                f"→ {body.get('status')} "
                f"(confidence: {confidence:.1%})"
            )
            return True
        else:
            logger.error(f"Webhook error {response.status_code}: {response.text[:200]}")
            return False

    except requests.exceptions.ConnectionError:
        logger.error(
            f"❌ Cannot reach webhook at {WEBHOOK_URL}\n"
            f"   Ensure the Express server is running and accessible."
        )
        return False
    except requests.exceptions.Timeout:
        logger.warning("⏰ Webhook request timed out (8s). Is the server overloaded?")
        return False
    except Exception as exc:
        logger.error(f"Unexpected webhook error: {exc}")
        return False


# ─────────────────────────────────────────────────────────────
# CAMERA CONNECTION
# ─────────────────────────────────────────────────────────────

def open_camera(url: str | int, retries: int = 5, delay: float = 3.0) -> cv2.VideoCapture:
    """
    Open the camera stream with retry logic.
    Retries `retries` times with `delay` seconds between attempts.
    """
    for attempt in range(1, retries + 1):
        logger.info(f"Camera connection attempt {attempt}/{retries}…")
        cap = cv2.VideoCapture(url)

        # RTSP-specific: keep buffer at 1 to always get the latest frame,
        # preventing lag accumulation in the buffer queue.
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)

        if cap.isOpened():
            # Verify we can actually read a frame
            ret, _ = cap.read()
            if ret:
                logger.info("✅ Camera connected successfully")
                return cap
            cap.release()

        logger.warning(f"Camera not ready. Retrying in {delay}s…")
        time.sleep(delay)

    logger.error(
        f"Failed to connect to camera after {retries} attempts.\n"
        f"  URL: {url}\n"
        f"  Check: network connectivity, RTSP credentials, camera IP/port."
    )
    sys.exit(1)


# ─────────────────────────────────────────────────────────────
# OVERLAY DRAWING HELPERS
# ─────────────────────────────────────────────────────────────

def draw_face_box(
    frame: np.ndarray,
    location: tuple[int, int, int, int],
    label: str,
    color: tuple[int, int, int],
) -> None:
    """Draw a bounding box and label on the frame."""
    top, right, bottom, left = location
    cv2.rectangle(frame, (left, top), (right, bottom), color, 2)
    # Background pill for text readability
    label_size, _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.55, 1)
    cv2.rectangle(
        frame,
        (left, top - label_size[1] - 10),
        (left + label_size[0] + 4, top),
        color,
        cv2.FILLED,
    )
    cv2.putText(
        frame, label,
        (left + 2, top - 4),
        cv2.FONT_HERSHEY_SIMPLEX, 0.55,
        (0, 0, 0),  # Black text on coloured background
        1, cv2.LINE_AA,
    )


def draw_status_bar(frame: np.ndarray, text: str) -> None:
    """Render a status bar at the top of the frame."""
    h, w = frame.shape[:2]
    cv2.rectangle(frame, (0, 0), (w, 36), (30, 30, 30), cv2.FILLED)
    cv2.putText(
        frame, text,
        (10, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.6,
        (200, 200, 200), 1, cv2.LINE_AA,
    )


# ─────────────────────────────────────────────────────────────
# MAIN LOOP
# ─────────────────────────────────────────────────────────────

def run_gate_watcher() -> None:
    """
    Main recognition loop.

    Flow per processed frame:
      1. Read frame from camera (with auto-reconnect on drop)
      2. Downscale → detect face locations (HOG/CNN)
      3. Compute 128-d encodings for each detected face
      4. Compare against all known encodings (Euclidean distance)
      5. If distance ≤ tolerance AND cooldown expired → POST to webhook
      6. Draw coloured bounding boxes on preview window
    """
    known_encodings, known_ids, known_names = load_known_faces(KNOWN_FACES_FILE)

    # Cooldown tracker: { student_id → unix timestamp of last successful webhook call }
    last_seen_times: dict[str, float] = {}

    # Persistent HTTP session for connection pooling
    http_session = requests.Session()
    http_session.headers.update({"User-Agent": "HostelGateWatcher/1.0"})

    cap = open_camera(CAMERA_RTSP_URL)
    frame_count = 0
    consecutive_read_failures = 0
    MAX_READ_FAILURES = 30  # Attempt reconnect after 30 consecutive failures

    logger.info(
        "🟢 Gate Watcher is running\n"
        f"   Camera:    {CAMERA_RTSP_URL}\n"
        f"   Webhook:   {WEBHOOK_URL}\n"
        f"   Tolerance: {FACE_RECOGNITION_TOLERANCE}\n"
        f"   Cooldown:  {COOLDOWN_SECONDS}s\n"
        f"   Press Ctrl+C to stop"
    )

    def handle_shutdown(sig, frame):
        logger.info("\nShutdown signal received. Stopping Gate Watcher…")
        cap.release()
        if SHOW_PREVIEW_WINDOW:
            cv2.destroyAllWindows()
        http_session.close()
        sys.exit(0)

    signal.signal(signal.SIGINT, handle_shutdown)
    signal.signal(signal.SIGTERM, handle_shutdown)

    while True:
        ret, frame = cap.read()

        # ── Frame read failure handling ────────────────────────
        if not ret:
            consecutive_read_failures += 1
            logger.warning(
                f"Frame read failure #{consecutive_read_failures}. "
                f"Reconnecting in 2s…"
            )
            time.sleep(2)

            if consecutive_read_failures >= MAX_READ_FAILURES:
                logger.error("Too many failures. Attempting full camera reconnect…")
                cap.release()
                cap = open_camera(CAMERA_RTSP_URL)
                consecutive_read_failures = 0
            continue

        consecutive_read_failures = 0
        frame_count += 1

        # ── Skip frames for performance ────────────────────────
        if frame_count % PROCESS_EVERY_N_FRAMES != 0:
            if SHOW_PREVIEW_WINDOW:
                cv2.imshow("Gate Watcher  [Q = quit]", frame)
                if cv2.waitKey(1) & 0xFF == ord("q"):
                    handle_shutdown(None, None)
            continue

        # ── Downscale frame for faster detection ───────────────
        small_frame = cv2.resize(
            frame, (0, 0),
            fx=FRAME_SCALE_FACTOR,
            fy=FRAME_SCALE_FACTOR,
        )
        # face_recognition expects RGB; OpenCV gives BGR
        rgb_small = cv2.cvtColor(small_frame, cv2.COLOR_BGR2RGB)

        # ── Detect face locations ──────────────────────────────
        face_locations = face_recognition.face_locations(
            rgb_small, model=DETECTION_MODEL
        )

        if not face_locations:
            if SHOW_PREVIEW_WINDOW:
                draw_status_bar(
                    frame,
                    f"Gate Watcher | {len(known_names)} students loaded | No face detected",
                )
                cv2.imshow("Gate Watcher  [Q = quit]", frame)
                if cv2.waitKey(1) & 0xFF == ord("q"):
                    handle_shutdown(None, None)
            continue

        # ── Compute encodings for detected faces ───────────────
        face_encodings = face_recognition.face_encodings(
            rgb_small, face_locations
        )

        current_time = time.time()
        scale = 1.0 / FRAME_SCALE_FACTOR  # To map small_frame coords → original frame

        for face_encoding, face_location in zip(face_encodings, face_locations):

            # Euclidean distances to every known encoding
            distances = face_recognition.face_distance(known_encodings, face_encoding)
            best_idx = int(np.argmin(distances))
            best_distance = float(distances[best_idx])

            # Scale bounding box back to original frame resolution
            top, right, bottom, left = [int(v * scale) for v in face_location]

            # ── KNOWN FACE ─────────────────────────────────────
            if best_distance <= FACE_RECOGNITION_TOLERANCE:
                student_id = known_ids[best_idx]
                student_name = known_names[best_idx]
                confidence = 1.0 - best_distance  # Higher is better

                last_seen = last_seen_times.get(student_id, 0.0)
                elapsed = current_time - last_seen
                remaining_cooldown = COOLDOWN_SECONDS - elapsed

                if remaining_cooldown > 0:
                    # ── IN COOLDOWN — do not fire webhook ─────
                    label = f"{student_name}  [cooldown {int(remaining_cooldown)}s]"
                    draw_face_box(frame, (top, right, bottom, left), label, (0, 220, 255))  # Yellow

                else:
                    # ── FIRE WEBHOOK ──────────────────────────
                    logger.info(
                        f"🔔 DETECTED: {student_name} "
                        f"(distance: {best_distance:.3f}, confidence: {confidence:.1%})"
                    )

                    success = send_gate_event(student_id, confidence, http_session)

                    if success:
                        # Update cooldown timestamp only on success
                        # (failed webhook = no cooldown, will retry next detection)
                        last_seen_times[student_id] = current_time

                    label = (
                        f"{'✅' if success else '⚠️'} {student_name}  {confidence:.0%}"
                    )
                    color = (0, 255, 0) if success else (0, 128, 255)  # Green or Orange
                    draw_face_box(frame, (top, right, bottom, left), label, color)

            # ── UNKNOWN FACE ───────────────────────────────────
            else:
                label = f"Unknown  (dist: {best_distance:.2f})"
                draw_face_box(frame, (top, right, bottom, left), label, (0, 0, 255))  # Red

        # ── Status bar ─────────────────────────────────────────
        if SHOW_PREVIEW_WINDOW:
            draw_status_bar(
                frame,
                f"Gate Watcher | {len(set(known_ids))} students | "
                f"Frame #{frame_count} | {datetime.now().strftime('%H:%M:%S')}",
            )
            cv2.imshow("Gate Watcher  [Q = quit]", frame)
            if cv2.waitKey(1) & 0xFF == ord("q"):
                handle_shutdown(None, None)


if __name__ == "__main__":
    run_gate_watcher()
