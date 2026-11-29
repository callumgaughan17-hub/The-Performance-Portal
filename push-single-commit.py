#!/usr/bin/env python3
"""Push the hosted TPP app to GitHub as ONE commit (Git Data API).

Why this exists: the old push_tpp.py helper used the Contents API,
one commit per file. Every pushed commit triggers a Vercel deployment,
and Vercel Hobby allows 100 deployments/day — the per-file pushes
burned the whole daily budget on 2026-11-28 and blocked Stage 6.
This script pushes the entire working tree as a single commit, so one
push = one deployment.

Usage:
  # Show what would change, without touching GitHub (default):
  python3 push-single-commit.py --message "Stage 7 hosted TPP"

  # Actually push (one commit, one deployment):
  python3 push-single-commit.py --message "Stage 7 hosted TPP" --push

  # One empty trigger commit on top of HEAD (only if auto-deploy
  # does not fire after a push — at most one):
  python3 push-single-commit.py --empty-trigger "Trigger deployment" --push

Auth: uses the registered custom.github connector credential via
dynamic_credentials (same mechanism as the old push_tpp.py). No token
is ever read, printed or stored by this script.

Safety:
  - Dry-run is the default; nothing is written unless --push is given.
  - Files under node_modules, .next, .git, __pycache__ and .env* are
    never pushed. tsconfig.tsbuildinfo (a build artefact) is skipped.
  - Unchanged files are detected locally (git blob SHA) and skipped,
    so only new/changed files get new blobs.
  - Files that exist in the repo but no longer exist locally are
    removed from the tree. The repo root is the hosted/ folder, so
    this only ever touches app files.
  - Sanity checks (package.json present, >= 50 files) abort the run
    before anything is written if the local tree looks wrong.
"""
import base64
import hashlib
import json
import os
import sys
import urllib.request

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response

OWNER = "callumgaughan17-hub"
REPO = "The-Performance-Portal"
BRANCH = "main"
ROOT = os.path.expanduser("~/workspace/goals/the-performance-portal-tpp/hosted")
API = f"https://api.github.com/repos/{OWNER}/{REPO}"

EXCLUDE_DIRS = {"node_modules", ".next", ".git", "__pycache__"}
EXCLUDE_FILES = {".env", ".env.local", "tsconfig.tsbuildinfo", ".DS_Store"}
MIN_FILES = 50


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect refused, verify the endpoint")


def call(method, url, payload=None):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Accept", "application/vnd.github+json")
    req.add_header("Content-Type", "application/json")
    add_surrogate_to_request(req, "custom.github", allowed_hosts=["api.github.com"])
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=60) as resp:
        return read_json_response(resp)


def git_blob_sha(content: bytes) -> str:
    """The SHA GitHub stores for a blob with this content."""
    h = hashlib.sha1()
    h.update(b"blob %d\x00" % len(content))
    h.update(content)
    return h.hexdigest()


def local_files():
    out = {}
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in EXCLUDE_DIRS]
        for fn in filenames:
            if fn in EXCLUDE_FILES:
                continue
            full = os.path.join(dirpath, fn)
            rel = os.path.relpath(full, ROOT).replace(os.sep, "/")
            out[rel] = full
    return out


def main():
    import argparse

    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--message", help="Commit message (required with --push)")
    p.add_argument("--push", action="store_true", help="Actually write to GitHub")
    p.add_argument("--empty-trigger", metavar="MSG",
                   help="Create one empty commit with this message instead of pushing files")
    args = p.parse_args()

    if args.push and not args.message and not args.empty_trigger:
        p.error("--push needs --message (or --empty-trigger MSG)")
    message = args.empty_trigger or args.message or "(dry run)"

    me = call("GET", "https://api.github.com/user")
    print("authenticated as:", me.get("login"))

    ref = call("GET", f"{API}/git/ref/heads/{BRANCH}")
    head_sha = ref["object"]["sha"]
    head = call("GET", f"{API}/git/commits/{head_sha}")
    base_tree_sha = head["tree"]["sha"]
    print(f"HEAD {BRANCH}: {head_sha[:7]} ({head['message'].splitlines()[0][:60]})")

    if args.empty_trigger:
        print(f"EMPTY TRIGGER: new commit on {head_sha[:7]} with the same tree")
        print(f"  message: {args.empty_trigger}")
        if not args.push:
            print("dry run — nothing written. Add --push to create it.")
            return 0
        commit = call("POST", f"{API}/git/commits", {
            "message": args.empty_trigger,
            "tree": base_tree_sha,
            "parents": [head_sha],
        })
        call("PATCH", f"{API}/git/refs/heads/{BRANCH}", {"sha": commit["sha"]})
        print(f"trigger commit created: {commit['sha'][:7]}")
        print("Vercel should auto-deploy this commit (one deployment).")
        return 0

    files = local_files()
    if "package.json" not in files:
        print("ABORT: package.json not found under hosted/ — wrong directory?")
        return 1
    if len(files) < MIN_FILES:
        print(f"ABORT: only {len(files)} local files (expected >= {MIN_FILES}) — tree looks wrong.")
        return 1

    tree = call("GET", f"{API}/git/trees/{base_tree_sha}?recursive=1")
    if tree.get("truncated"):
        print("ABORT: repo tree is truncated by the API — refusing to guess.")
        return 1
    remote = {e["path"]: e["sha"] for e in tree["tree"] if e["type"] == "blob"}

    to_add, to_update, unchanged = [], [], []
    for rel, full in sorted(files.items()):
        with open(full, "rb") as f:
            content = f.read()
        sha = git_blob_sha(content)
        if rel not in remote:
            to_add.append((rel, content, sha))
        elif remote[rel] != sha:
            to_update.append((rel, content, sha))
        else:
            unchanged.append(rel)
    to_delete = sorted(set(remote) - set(files))

    print(f"local files: {len(files)} | unchanged: {len(unchanged)} | "
          f"new: {len(to_add)} | modified: {len(to_update)} | deleted: {len(to_delete)}")
    for rel, _, _ in to_add:
        print("  +", rel)
    for rel, _, _ in to_update:
        print("  M", rel)
    for rel in to_delete:
        print("  -", rel)

    if not to_add and not to_update and not to_delete:
        print("Nothing to push — local tree already matches HEAD.")
        return 0

    if not args.push:
        print("dry run — nothing written. Add --push to create ONE commit with the above.")
        return 0

    # Create blobs only for new/changed files (blob creation does not
    # trigger a deployment — only the ref update at the end does).
    entries = []
    for rel, content, _ in to_add + to_update:
        blob = call("POST", f"{API}/git/blobs", {
            "content": base64.b64encode(content).decode(),
            "encoding": "base64",
        })
        entries.append({"path": rel, "mode": "100644", "type": "blob", "sha": blob["sha"]})
    for rel in to_delete:
        entries.append({"path": rel, "mode": "100644", "type": "blob", "sha": None})
    print(f"created {len(to_add) + len(to_update)} blob(s)")

    new_tree = call("POST", f"{API}/git/trees", {
        "base_tree": base_tree_sha,
        "tree": entries,
    })
    commit = call("POST", f"{API}/git/commits", {
        "message": message,
        "tree": new_tree["sha"],
        "parents": [head_sha],
    })
    try:
        call("PATCH", f"{API}/git/refs/heads/{BRANCH}", {"sha": commit["sha"]})
    except Exception as e:
        print("FAILED to update the ref — HEAD may have moved. The commit was")
        print(f"created ({commit['sha'][:7]}) but main still points at {head_sha[:7]}.")
        print("Check GitHub, then re-run: the script will see the new commit.")
        raise
    print(f"pushed ONE commit: {commit['sha'][:7]} — {message}")
    print("Vercel should auto-deploy this commit (one deployment).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
