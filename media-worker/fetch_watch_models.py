"""The watch check's two encoders (app/watch.py), fetched at build time and baked into the image: pinned to one commit each, checked by SHA-256.

    python fetch_watch_models.py /opt/watch-models

CLIP ViT-B/32's image tower (OpenAI, MIT licence) and all-MiniLM-L6-v2 (sentence-transformers, Apache-2.0), both as the quantised ONNX
exports from Xenova's Hugging Face mirrors. About 115 MB. A file that does not match its hash stops the build.
"""
import hashlib
import sys
import urllib.request
from pathlib import Path

FILES = [
    ("Xenova/clip-vit-base-patch32", "6b7c523703ae26e39be4b03774966f8571c7f523", "onnx/vision_model_quantized.onnx",
     "clip-vit-base-patch32/vision_model_quantized.onnx", "583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299"),
    ("Xenova/all-MiniLM-L6-v2", "751bff37182d3f1213fa05d7196b954e230abad9", "onnx/model_quantized.onnx",
     "all-MiniLM-L6-v2/model_quantized.onnx", "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1"),
    ("Xenova/all-MiniLM-L6-v2", "751bff37182d3f1213fa05d7196b954e230abad9", "tokenizer.json",
     "all-MiniLM-L6-v2/tokenizer.json", "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0"),
]


def main(dest: Path) -> None:
    for repo, rev, src, out, sha in FILES:
        target = dest / out
        target.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(f"https://huggingface.co/{repo}/resolve/{rev}/{src}", timeout=300) as r:
            data = r.read()
        got = hashlib.sha256(data).hexdigest()
        if got != sha:
            raise SystemExit(f"{repo}/{src}: expected {sha}, got {got}")
        target.write_bytes(data)
        print(out, len(data))


if __name__ == "__main__":
    main(Path(sys.argv[1] if len(sys.argv) > 1 else "/opt/watch-models"))
