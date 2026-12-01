#!/usr/bin/env python3
"""
Make depth maps for a scroll film, for the 3D window effect (multiplane.js, photo mode).

  python tools/make-depth.py sustainframes sustain-frame- sustaindepth sustain-depth-
  python tools/make-depth.py qualityframes quality-frame- qualitydepth quality-depth-

Reads every frame in the first folder whose name starts with the given prefix and
writes one grey picture per frame (white = near, black = far) into the output folder,
numbered the same way. Neighbouring frames are smoothed so the depth doesn't flicker.

Needs once:  pip install onnxruntime opencv-python numpy
The AI model (Depth Anything V2 small, about 100 MB) downloads itself the first time
into tools/models/. Takes about 2-3 seconds per frame on a normal laptop.
"""
import sys, os, pathlib, urllib.request, time
import numpy as np, cv2, onnxruntime as ort

ROOT = pathlib.Path(__file__).resolve().parent.parent
MODEL = ROOT / "tools/models/depth_anything_v2_vits_dynamic.onnx"
URL = "https://github.com/fabio-sim/Depth-Anything-ONNX/releases/download/v2.0.0/depth_anything_v2_vits_dynamic.onnx"

if len(sys.argv) < 5: sys.exit(__doc__)
src, pre, out, opre = ROOT / sys.argv[1], sys.argv[2], ROOT / sys.argv[3], sys.argv[4]
if not MODEL.exists():
    MODEL.parent.mkdir(parents=True, exist_ok=True)
    print("Downloading the depth model (about 100 MB, only once)...")
    urllib.request.urlretrieve(URL, MODEL)
out.mkdir(parents=True, exist_ok=True)

sess = ort.InferenceSession(str(MODEL), providers=["CPUExecutionProvider"])
files = sorted(f for f in os.listdir(src) if f.startswith(pre))
if not files: sys.exit(f"No frames starting with '{pre}' in {src}")
mean, std = np.array([0.485, 0.456, 0.406]), np.array([0.229, 0.224, 0.225])
raw, t0 = [], time.time()
for i, f in enumerate(files):
    im = cv2.cvtColor(cv2.imread(str(src / f)), cv2.COLOR_BGR2RGB)
    x = cv2.resize(im, (924, 518), interpolation=cv2.INTER_CUBIC).astype(np.float32) / 255
    x = ((x - mean) / std).transpose(2, 0, 1)[None].astype(np.float32)
    d = sess.run(None, {"image": x})[0][0]
    raw.append(cv2.resize(d, (640, 360), interpolation=cv2.INTER_AREA))
    if i % 20 == 0: print(f"{i + 1}/{len(files)}  {round(time.time() - t0)} s", flush=True)
raw = np.stack(raw)

# same brightness range for neighbouring frames, so nothing pumps or flickers
lo = np.percentile(raw.reshape(len(raw), -1), 1, axis=1)
hi = np.percentile(raw.reshape(len(raw), -1), 99.5, axis=1)
k = np.exp(-0.5 * (np.arange(-4, 5) / 2.0) ** 2); k /= k.sum()
smooth = lambda a: np.convolve(np.pad(a, 4, mode="edge"), k, mode="valid")
lo, hi = smooth(lo), smooth(hi)
norm = np.clip((raw - lo[:, None, None]) / (hi - lo)[:, None, None], 0, 1)
for i in range(len(norm)):
    a, b = max(0, i - 1), min(len(norm) - 1, i + 1)
    d = 0.2 * norm[a] + 0.6 * norm[i] + 0.2 * norm[b]
    d = cv2.bilateralFilter((d * 255).astype(np.float32), 7, 18, 5)      # smooth inside objects, keep edges
    cv2.imwrite(str(out / f"{opre}{i + 1:03d}.jpg"), np.clip(d, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 88])
print(f"Done: {len(norm)} depth maps in {out}  ({round(time.time() - t0)} s)")
