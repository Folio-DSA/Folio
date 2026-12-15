"""Download the GloVe archive and extract one vector file when it is missing.

Usage:
    python -m engine.scripts.build.fetch_glove --output data/datasets/raw/glove.6B.100d.txt
    python -m engine.scripts.build.fetch_glove --output /tmp/glove.txt --url file:///path/glove.6B.zip

The official archive contains four vector files and is large, so only the
requested file is kept. The archive is removed after extraction.
"""
import argparse
import os
import shutil
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

DEFAULT_URL = "https://downloads.cs.stanford.edu/nlp/data/glove.6B.zip"
DEFAULT_MEMBER = "glove.6B.100d.txt"


def _print_progress(downloaded, total):
    if total > 0:
        percent = downloaded * 100 // total
        sys.stderr.write(
            f"\rDownloading GloVe: {percent:3d}% "
            f"({downloaded / 1048576:.0f}/{total / 1048576:.0f} MiB)"
        )
    else:
        sys.stderr.write(f"\rDownloading GloVe: {downloaded / 1048576:.0f} MiB")
    sys.stderr.flush()


def download_archive(url, destination):
    request = urllib.request.Request(url, headers={"User-Agent": "folio-setup/1.0"})
    with urllib.request.urlopen(request) as response, open(destination, "wb") as out:
        total = int(response.headers.get("Content-Length") or 0)
        downloaded = 0
        last_percent = -1
        next_report = 0
        while True:
            chunk = response.read(1024 * 1024)
            if not chunk:
                break
            out.write(chunk)
            downloaded += len(chunk)
            if total:
                percent = downloaded * 100 // total
                if percent >= last_percent + 5:
                    last_percent = percent
                    _print_progress(downloaded, total)
            elif downloaded >= next_report:
                next_report = downloaded + 50 * 1048576
                _print_progress(downloaded, total)
    _print_progress(downloaded, total)
    sys.stderr.write("\n")
    sys.stderr.flush()


def extract_member(archive, member, output):
    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(archive) as source:
        try:
            info = source.getinfo(member)
        except KeyError:
            names = ", ".join(source.namelist()[:10])
            raise ValueError(f"{member!r} is not in the archive (available: {names})")
        fd, temporary = tempfile.mkstemp(
            dir=output.parent, prefix=f".{output.name}.", suffix=".tmp"
        )
        try:
            with os.fdopen(fd, "wb") as out, source.open(info) as src:
                shutil.copyfileobj(src, out, length=1024 * 1024)
            if os.path.getsize(temporary) == 0:
                raise ValueError(f"{member!r} in the archive is empty")
            os.replace(temporary, output)
        except BaseException:
            if os.path.exists(temporary):
                os.unlink(temporary)
            raise


def ensure_glove(output, url=DEFAULT_URL, member=DEFAULT_MEMBER):
    output = Path(output)
    if output.is_file() and output.stat().st_size > 0:
        print(f"Using existing GloVe file: {output}")
        return output
    output.parent.mkdir(parents=True, exist_ok=True)
    print(f"Downloading GloVe from {url}")
    fd, archive = tempfile.mkstemp(dir=output.parent, prefix="glove.", suffix=".zip")
    os.close(fd)
    try:
        download_archive(url, archive)
        extract_member(archive, member, output)
    except BaseException:
        if os.path.exists(archive):
            os.unlink(archive)
        raise
    os.unlink(archive)
    print(f"Extracted {member} to {output}")
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--output", required=True, help="Path to the extracted .txt file")
    parser.add_argument("--url", default=DEFAULT_URL, help="GloVe zip archive URL")
    parser.add_argument("--member", default=DEFAULT_MEMBER, help="File inside the archive")
    args = parser.parse_args()
    try:
        ensure_glove(args.output, args.url, args.member)
    except Exception as error:
        raise SystemExit(f"Could not prepare GloVe vectors: {error}")


if __name__ == "__main__":
    main()
