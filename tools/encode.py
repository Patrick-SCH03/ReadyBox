"""프레임 그림(f_00000.jpg ...)을 H.264 mp4 하나로 합침. WSL Ubuntu의 OpenCV를 씀 (ffmpeg 없이).

사용 (WSL): python3 encode.py <프레임 폴더> <출력 mp4> [초당 프레임=30]
"""
import glob
import os
import sys

import cv2

src, out = sys.argv[1], sys.argv[2]
fps = float(sys.argv[3]) if len(sys.argv) > 3 else 30.0
files = sorted(glob.glob(os.path.join(src, "f_*.jpg")))
if not files:
    sys.exit(f"프레임 없음: {src}")
h, w = cv2.imread(files[0]).shape[:2]
vw = cv2.VideoWriter(out, cv2.VideoWriter_fourcc(*"avc1"), fps, (w, h))
if not vw.isOpened():
    sys.exit("H.264 인코더를 열 수 없음")
for i, f in enumerate(files):
    vw.write(cv2.imread(f))
    if i % 300 == 0:
        print(f"{i}/{len(files)}")
vw.release()
print(f"끝: {out} ({len(files)}장, {len(files) / fps:.1f}초, {os.path.getsize(out) / 1e6:.1f}MB)")
