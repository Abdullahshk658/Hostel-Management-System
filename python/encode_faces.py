"""
encode_faces.py — One-time setup script
=======================================
Run this BEFORE starting gate_watcher.py.

What it does:
  1. Reads student photos from the `student_photos/` directory.
  2. Generates a 128-element face encoding for each photo using
     the face_recognition library.
  3. Writes all encodings to `known_faces.json` which is loaded
     at runtime by gate_watcher.py.

Photo directory structure expected:
  student_photos/
    <student-uuid>/
      front.jpg      ← multiple photos per student improves accuracy
      angle_left.jpg
      angle_right.jpg
    <another-uuid>/
      front.jpg
      ...

Install dependencies:
  pip install face_recognition Pillow

Usage:
  python encode_faces.py
"""

import os
import json
import logging
import face_recognition
from pathlib import Path
from PIL import Image
import numpy as np

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s'
)
logger = logging.getLogger(__name__)

# ─────────────────────────────────────────────────────────────
# CONFIGURATION
# ─────────────────────────────────────────────────────────────

# Directory containing one subfolder per student (named by UUID)
PHOTOS_DIR = Path("student_photos")

# Output file read by gate_watcher.py
OUTPUT_FILE = Path("known_faces.json")

# Optional: path to a student metadata JSON for enriching the output
# Format: { "<uuid>": { "name": "John Doe", "enrollment": "CS2021001" }, ... }
METADATA_FILE = Path("student_metadata.json")

# ─────────────────────────────────────────────────────────────


def load_metadata() -> dict:
    """Load optional student metadata (name, enrollment number)."""
    if not METADATA_FILE.exists():
        logger.info(f"No metadata file found at {METADATA_FILE}. Names will be student UUIDs.")
        return {}
    with open(METADATA_FILE, "r") as f:
        return json.load(f)


def encode_student_photos(student_dir: Path) -> list[list[float]]:
    """
    Process all images in a student's directory.
    Returns a list of 128-d encoding arrays (one per photo).
    """
    encodings = []
    
    supported_extensions = {".jpg", ".jpeg", ".png", ".webp"}
    image_files = [
        p for p in student_dir.iterdir()
        if p.suffix.lower() in supported_extensions
    ]
    
    if not image_files:
        logger.warning(f"  No images found in {student_dir}")
        return []
    
    for img_path in sorted(image_files):
        try:
            # Load image and convert to RGB (handles RGBA, grayscale, etc.)
            pil_image = Image.open(img_path).convert("RGB")
            image_array = np.array(pil_image)
            
            # Detect face locations in the image
            face_locations = face_recognition.face_locations(image_array, model="hog")
            
            if not face_locations:
                logger.warning(f"  ⚠️  No face found in {img_path.name} — skipping")
                continue
            
            if len(face_locations) > 1:
                logger.warning(
                    f"  ⚠️  Multiple faces ({len(face_locations)}) in {img_path.name} "
                    f"— using the largest face"
                )
                # Use the largest detected face by bounding box area
                face_locations = [max(
                    face_locations,
                    key=lambda loc: (loc[2] - loc[0]) * (loc[1] - loc[3])
                )]
            
            # Generate the 128-d encoding
            face_enc = face_recognition.face_encodings(image_array, face_locations)[0]
            encodings.append(face_enc.tolist())  # numpy array → Python list for JSON
            
            logger.info(f"  ✅ Encoded: {img_path.name}")
            
        except Exception as e:
            logger.error(f"  ❌ Error processing {img_path.name}: {e}")
    
    return encodings


def main():
    if not PHOTOS_DIR.exists():
        logger.error(
            f"Photos directory '{PHOTOS_DIR}' not found.\n"
            f"Create it and add student subdirectories named by their Supabase UUID."
        )
        return
    
    metadata = load_metadata()
    students = []
    
    # Each subdirectory = one student (named by their Supabase users.id UUID)
    student_dirs = [d for d in sorted(PHOTOS_DIR.iterdir()) if d.is_dir()]
    
    if not student_dirs:
        logger.error(f"No student subdirectories found in {PHOTOS_DIR}/")
        return
    
    logger.info(f"Found {len(student_dirs)} student director{'y' if len(student_dirs) == 1 else 'ies'}")
    logger.info("─" * 50)
    
    for student_dir in student_dirs:
        student_id = student_dir.name  # Directory name = Supabase UUID
        student_meta = metadata.get(student_id, {})
        student_name = student_meta.get("name", student_id)
        
        logger.info(f"Processing: {student_name} ({student_id})")
        
        encodings = encode_student_photos(student_dir)
        
        if not encodings:
            logger.warning(f"  Skipping {student_name} — no usable encodings generated\n")
            continue
        
        students.append({
            "id": student_id,
            "name": student_name,
            "enrollment": student_meta.get("enrollment", ""),
            # Store all encodings; gate_watcher.py averages them for better accuracy
            "encodings": encodings,
            # Convenience field: use the first encoding as the primary
            # (gate_watcher.py uses all of them for comparison)
            "encoding": encodings[0]
        })
        
        logger.info(f"  → {len(encodings)} encoding(s) saved\n")
    
    if not students:
        logger.error("No encodings were generated. Check your photos directory.")
        return
    
    # Write output file
    output = {
        "version": "1.0",
        "generated_at": __import__("datetime").datetime.utcnow().isoformat() + "Z",
        "total_students": len(students),
        "students": students
    }
    
    with open(OUTPUT_FILE, "w") as f:
        json.dump(output, f, indent=2)
    
    logger.info("─" * 50)
    logger.info(f"✅ Done! Encoded {len(students)} student(s) → {OUTPUT_FILE}")
    logger.info("You can now start gate_watcher.py")


if __name__ == "__main__":
    main()
