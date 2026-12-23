# GPU tasks (draft issue)

This text is meant to be pasted into a GitHub issue for an agent or engineer on a **machine with an
NVIDIA GPU** who does not know the project. It is self-contained.

## Context

Vision Workflow Builder is a local web app for computer vision workflows (annotation with SAM,
training, export). The server has no `torch`; ML runs in worker processes. Every feature has a CPU
path; this issue collects checks that need a GPU. Tests that need one are marked `@pytest.mark.gpu`.

## 1. Get the code

```bash
git clone https://github.com/karemdm/vision-workflow-builder.git
cd vision-workflow-builder
git checkout main && git pull
```

Requirements: Python 3.12 or 3.13, Git, an NVIDIA driver (check `nvidia-smi`), pnpm 10 and Node 22
only if you also run the frontend.

## 2. Set up the environment

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate    Linux: source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -e ".[dev]"
# CUDA torch: pick the index matching your driver (see https://pytorch.org/get-started/locally/)
python -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu128
python -c "import torch; print(torch.__version__, torch.cuda.is_available(), torch.cuda.get_device_name(0))"
```

The last command must print `True` and the GPU name. If it prints `False`, stop and report the driver
version and `nvidia-smi` output. Never paste tokens or credentials into the issue.

## 3. Run the GPU tests

```bash
python -m pytest -m gpu -v -ra
```

Exit code 5 means "no GPU tests collected yet" (expected early on); it is not a failure. Also run
the normal suite once to confirm the checkout is healthy: `python -m pytest -n auto`.

## 4. What to report back

Comment on the issue with:

1. GPU model, VRAM, driver version, CUDA version, OS.
2. `python -V`, `torch.__version__`, commit SHA (`git rev-parse HEAD`).
3. Pass/fail counts of `pytest -m gpu` and the full output of every failure.
4. For each checklist item below: measured numbers (time, peak VRAM) and any error text.
5. Anything surprising. Do not change project code in this task; open a separate issue per bug.

## 5. Checklist (placeholder, per phase)

- [ ] Phase 1: `torch.cuda` detection reported correctly by the device probe (`device=auto` choice explained).
- [ ] Phase 4: SAM 2.1 large: image embedding time, mask time per prompt, peak VRAM; fallback to CPU
      MobileSAM when a training job holds the GPU.
- [ ] Phase 6: Training with mixed precision (AMP, fp16/bf16) on a small detection dataset: epoch time,
      peak VRAM, loss curve matches the fp32 run within tolerance; resume from checkpoint on GPU.
- [ ] Phase 6: Out-of-memory handling: the job fails with a clear error and the queue continues.
- [ ] Phase 7+ (later): TensorRT export of a detector, accuracy vs. the PyTorch model, latency.
- [ ] Multi-GPU (if available): one heavy job per GPU queue (`gpu:0`, `gpu:1`).

Items are filled in as phases land; unchecked items without an implementation yet can be skipped.
