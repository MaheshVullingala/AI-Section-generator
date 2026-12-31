"""Imagio's image upscaler: enlarges pictures 2x or 4x with Real-ESRGAN, on the CPU.

One job runs at a time and the rest wait in line, so it can't take over the VM. Only the Imagio
app can reach it (the port isn't published), and the app checks who is asking.

  GET    /health             is it running
  POST   /jobs?scale=2|4     body: the image file        -> 202 {"id", ...status}
  GET    /jobs/<id>          {"status", "progress", "eta", "ahead", ...}
  GET    /jobs/<id>/result   the finished image
  DELETE /jobs/<id>          stop it, or forget the result
"""
import io, json, logging, os, re, secrets, threading, time, warnings
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import ncnn
import numpy as np
from PIL import Image, ImageOps

MODEL = os.environ.get("UPSCALE_MODEL", "/app/model/realesrgan-x4plus")
THREADS = int(os.environ.get("UPSCALE_THREADS", "3"))
PORT = int(os.environ.get("PORT", "8200"))
MAX_BYTES = 8 * 1024 * 1024
MAX_PIXELS = 2_000_000  # about 12 minutes of work on 3 cores
MAX_WAITING = 8
KEEP_DONE = 8  # finished results held in memory, oldest dropped first
KEEP_SECONDS = 3600
TILE, PAD, NET = 140, 12, 4

Image.MAX_IMAGE_PIXELS = 50_000_000
warnings.simplefilter("error", Image.DecompressionBombWarning)
log = logging.getLogger("upscaler")

jobs: "OrderedDict[str, Job]" = OrderedDict()
cond = threading.Condition()
seconds_per_tile = 6.0  # corrected as tiles finish


class Refused(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


class Job:
    def __init__(self, rgb, alpha, scale):
        self.id = secrets.token_hex(16)
        self.rgb, self.alpha, self.scale = rgb, alpha, scale
        self.width, self.height = rgb.width * scale, rgb.height * scale
        self.tiles = -(-rgb.width // TILE) * -(-rgb.height // TILE)
        self.done = 0
        self.status = "waiting"  # waiting, working, done, failed
        self.stop = False
        self.result = b""
        self.type = ""
        self.touched = time.time()

    @property
    def left(self):
        return (self.tiles - self.done) if self.status in ("waiting", "working") else 0


def read_image(data):
    """Returns (rgb, alpha or None), upright. Raises Refused with a message people can act on."""
    try:
        im = Image.open(io.BytesIO(data))
        if im.format not in ("JPEG", "PNG", "WEBP", "GIF"):
            raise Refused(415, "Use a JPG, PNG, WebP or GIF image.")
        if im.width * im.height > MAX_PIXELS:
            raise Refused(413, "This image is already large. Upscaling takes images up to 2 megapixels, such as 1600 x 1200.")
        if min(im.size) < 16:
            raise Refused(400, "This image is too small to upscale.")
        im = ImageOps.exif_transpose(im)
        rgba = im.convert("RGBA")
    except Refused:
        raise
    except Exception:
        raise Refused(400, "That image couldn't be read. Try saving it as a PNG or JPG first.") from None
    alpha = rgba.getchannel("A")
    return rgba.convert("RGB"), (None if alpha.getextrema()[0] == 255 else alpha)


def load_net():
    net = ncnn.Net()
    net.opt.use_vulkan_compute = False
    net.opt.num_threads = THREADS
    if net.load_param(MODEL + ".param") or net.load_model(MODEL + ".bin"):
        raise SystemExit(f"Can't load the model at {MODEL}")
    return net


def upscale(net, job):
    """Runs the model tile by tile (each with a margin, so no seams show). None if stopped."""
    global seconds_per_tile
    im = np.asarray(job.rgb)
    h, w = im.shape[:2]
    out = np.empty((h * NET, w * NET, 3), np.uint8)
    pad = np.pad(im, ((PAD, PAD), (PAD, PAD), (0, 0)), "reflect")
    for y in range(0, h, TILE):
        for x in range(0, w, TILE):
            if job.stop:
                return None
            began = time.time()
            th, tw = min(TILE, h - y), min(TILE, w - x)
            tile = pad[y : y + th + 2 * PAD, x : x + tw + 2 * PAD].astype(np.float32) / 255
            ex = net.create_extractor()
            ex.input("data", ncnn.Mat(np.ascontiguousarray(tile.transpose(2, 0, 1))).clone())
            code, res = ex.extract("output")
            if code:
                raise RuntimeError(f"model returned {code}")
            res = np.array(res).transpose(1, 2, 0)[PAD * NET : (PAD + th) * NET, PAD * NET : (PAD + tw) * NET]
            out[y * NET : (y + th) * NET, x * NET : (x + tw) * NET] = (res.clip(0, 1) * 255 + 0.5).astype(np.uint8)
            job.done += 1
            if th == TILE and tw == TILE:
                seconds_per_tile = 0.7 * seconds_per_tile + 0.3 * (time.time() - began)
    big = Image.fromarray(out)
    size = (job.width, job.height)
    if big.size != size:
        big = big.resize(size, Image.LANCZOS)
    buf = io.BytesIO()
    if job.alpha:
        big.putalpha(job.alpha.resize(size, Image.LANCZOS))
        big.save(buf, "PNG")
        return buf.getvalue(), "image/png"
    big.save(buf, "JPEG", quality=92, subsampling=0)
    return buf.getvalue(), "image/jpeg"


def work():
    net = load_net()
    while True:
        with cond:
            job = next((j for j in jobs.values() if j.status == "waiting"), None)
            if not job:
                cond.wait()
                continue
            job.status = "working"
        try:
            made = upscale(net, job)
            if made:
                job.result, job.type = made
                job.status = "done"
        except Exception:
            log.exception("job failed")
            job.status = "failed"
        job.rgb = job.alpha = None
        job.touched = time.time()
        with cond:
            tidy()


def tidy():
    """Call with the lock held."""
    old = time.time() - KEEP_SECONDS
    ended = [j for j in jobs.values() if j.status in ("done", "failed")]
    drop = [j for j in ended if j.touched < old] + ended[: max(0, len(ended) - KEEP_DONE)]
    for j in drop:
        jobs.pop(j.id, None)


def status(job):
    ahead = []
    for j in jobs.values():
        if j is job:
            break
        if j.left:
            ahead.append(j)
    waiting = job.status == "waiting"
    tiles = job.left + (sum(j.left for j in ahead) if waiting else 0)
    return {
        "id": job.id,
        "status": job.status,
        "progress": round(job.done / job.tiles, 3),
        "eta": round(tiles * seconds_per_tile),
        "ahead": len(ahead) if waiting else 0,
        "width": job.width,
        "height": job.height,
    }


def add(data, scale):
    with cond:
        full = sum(j.status == "waiting" for j in jobs.values()) >= MAX_WAITING
    if full:
        raise Refused(429, "Several images are already waiting to be upscaled. Try again in a few minutes.")
    job = Job(*read_image(data), scale)
    with cond:
        tidy()
        jobs[job.id] = job
        cond.notify_all()
        return status(job)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 60

    def log_message(self, fmt, *args):
        pass

    def send(self, code, body, kind="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        if code >= 400:
            # The body may not have been read, so don't reuse this connection.
            self.send_header("Connection", "close")
            self.close_connection = True
        self.end_headers()
        self.wfile.write(data)

    def job(self, tail=""):
        m = re.fullmatch(r"/jobs/([0-9a-f]{32})" + tail, urlparse(self.path).path)
        job = jobs.get(m[1]) if m else None
        if not job:
            self.send(404, {"error": "That upscale isn't available any more. Start it again."})
        return job

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/health":
            return self.send(200, {"ok": True})
        if path.endswith("/result"):
            if job := self.job("/result"):
                if job.status != "done":
                    return self.send(409, {"error": "This image isn't ready yet."})
                self.send(200, job.result, job.type)
        elif job := self.job():
            with cond:
                body = status(job)
            self.send(200, body)

    def do_POST(self):
        url = urlparse(self.path)
        scale = parse_qs(url.query).get("scale", [""])[0]
        length = self.headers.get("Content-Length", "")
        if url.path != "/jobs":
            return self.send(404, {"error": "Not found."})
        if scale not in ("2", "4") or not length.isdigit():
            return self.send(400, {"error": "Send an image and a scale of 2 or 4."})
        if int(length) > MAX_BYTES:
            return self.send(413, {"error": "That file is over 8 MB."})
        try:
            self.send(202, add(self.rfile.read(int(length)), int(scale)))
        except Refused as e:
            self.send(e.status, {"error": str(e)})

    def do_DELETE(self):
        if job := self.job():
            with cond:
                job.stop = True
                jobs.pop(job.id, None)
            self.send(200, {"ok": True})


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)

    def run():
        try:
            work()
        finally:
            os._exit(1)  # without its worker the service is useless: let the container restart

    threading.Thread(target=run, daemon=True).start()
    log.info("upscaler on port %s with %s threads", PORT, THREADS)
    ThreadingHTTPServer(("", PORT), Handler).serve_forever()
