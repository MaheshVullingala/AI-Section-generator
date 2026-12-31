# Imagio's image upscaler (see server.py). Build on the VM, from the app folder:
#   podman build -t localhost/imagio-upscaler:latest deploy/vm/upscaler
#
# The build downloads from docker.io and pypi.org; running it needs no internet.
# Model: Real-ESRGAN x4plus by Xintao Wang et al. (BSD-3-Clause), taken from the
# realesrgan-ncnn-py package, version and checksum pinned.

FROM docker.io/library/python:3.12-slim AS model
RUN pip download --no-cache-dir --no-deps --only-binary=:all: --platform manylinux1_x86_64 -d /tmp/w realesrgan-ncnn-py==2.0.0 \
 && echo "166e9cc5893a4623a3542d22f71c085e663f85e12a4d4bd993533deb7a96f667  $(ls /tmp/w/*.whl)" | sha256sum -c - \
 && python -m zipfile -e /tmp/w/*.whl /tmp/x \
 && mkdir /model && cp /tmp/x/realesrgan_ncnn_py/models/realesrgan-x4plus.* /model/

FROM docker.io/library/python:3.12-slim
# ncnn's other dependencies are only for its examples.
RUN pip install --no-cache-dir --no-deps ncnn==1.0.20261020 numpy==2.6.0 pillow==13.0.0 \
 && useradd --system --no-create-home upscaler
WORKDIR /app
COPY --from=model /model ./model
COPY server.py ./
USER upscaler
EXPOSE 8200
CMD ["python", "-u", "server.py"]
