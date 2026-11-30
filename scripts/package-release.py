import json
import re
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


RELEASE_TAG = re.compile(r"v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)")


def next_tag(tags):
    versions = (
        tuple(map(int, match.groups()))
        for tag in tags
        if (match := RELEASE_TAG.fullmatch(tag.rstrip("\n")))
    )
    major, minor, patch = max(versions, default=(0, 0, 0))
    next_version = (major, minor, patch + 1)
    tag = "v{}.{}.{}".format(*next_version)
    if max(next_version) > 65535:
        raise SystemExit(f"{tag} exceeds Chrome's limit of 65535 per version component")
    return tag


def package_release(dist, tag):
    version = tag[1:]
    manifest_path = dist / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["version"] = version
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    archive = Path(f"selection-launcher-{tag}.zip")
    with ZipFile(archive, "w", ZIP_DEFLATED) as release_zip:
        for path in sorted(dist.rglob("*")):
            if path.is_file():
                release_zip.write(path, path.relative_to(dist))

    with ZipFile(archive) as release_zip:
        corrupt_entry = release_zip.testzip()
        if corrupt_entry is not None:
            raise SystemExit(f"Corrupt ZIP entry: {corrupt_entry}")
        packaged_manifest = json.loads(release_zip.read("manifest.json"))
        if packaged_manifest["version"] != version:
            raise SystemExit(f"ZIP manifest version does not match {tag}")

        required_files = (
            packaged_manifest["background"]["service_worker"],
            packaged_manifest["options_ui"]["page"],
            "third-party-licenses.txt",
        )
        for filename in required_files:
            if filename not in release_zip.namelist() or not release_zip.read(filename):
                raise SystemExit(f"Missing or empty required ZIP entry: {filename}")


if __name__ == "__main__":
    tag = next_tag(sys.stdin)
    package_release(Path("dist"), tag)
    print(tag)
