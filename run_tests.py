#!/usr/bin/env python3
"""
Test runner for "The Rule of Thumb"
Runs backend unit tests, sidecar verification, and frontend build check.
"""

import os
import sys
import subprocess
import time

def print_header(title):
    print("\n" + "=" * 60)
    print(f"  {title}")
    print("=" * 60)

def run_step(name, cmd, cwd=None):
    print(f"\n[*] Running: {name}...")
    start = time.time()
    res = subprocess.run(cmd, cwd=cwd, text=True, capture_output=True)
    duration = time.time() - start
    if res.returncode == 0:
        print(f"[✓] {name} passed in {duration:.2f}s")
        if res.stdout.strip():
            print("\n".join("    " + line for line in res.stdout.strip().splitlines()[-6:]))
        return True
    else:
        print(f"[✗] {name} failed with exit code {res.returncode} in {duration:.2f}s")
        if res.stderr.strip():
            print("--- Error Output ---")
            print(res.stderr.strip())
        if res.stdout.strip():
            print("--- Standard Output ---")
            print(res.stdout.strip())
        return False

def main():
    repo_root = os.path.dirname(os.path.abspath(__file__))
    os.chdir(repo_root)

    print_header("THE RULE OF THUMB - FULL TEST SUITE")
    results = {}

    # 1. Backend Unit Tests
    results["Backend Unit Tests"] = run_step(
        "Backend Unit Tests (Python unittest)",
        [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py"],
        cwd=repo_root
    )

    # 2. Sidecar Smoke Test
    results["Python Sidecar CLI Smoke Test"] = run_step(
        "Sidecar rule_status verification",
        [sys.executable, "backend/sidecar.py", "rule_status"],
        cwd=repo_root
    )

    # 3. Frontend TypeScript & Production Build
    npm_cmd = "npm.cmd" if os.name == "nt" else "npm"
    results["Frontend Typecheck & Build"] = run_step(
        "Frontend Vite + React + TS Build",
        [npm_cmd, "run", "build"],
        cwd=os.path.join(repo_root, "frontend")
    )

    print_header("TEST SUMMARY")
    all_passed = True
    for test_name, passed in results.items():
        status = "PASSED" if passed else "FAILED"
        mark = "✓" if passed else "✗"
        print(f"  [{mark}] {test_name:<35} : {status}")
        if not passed:
            all_passed = False

    print("=" * 60)
    if all_passed:
        print("[✓] ALL TESTS PASSED! Application is ready to run.")
        sys.exit(0)
    else:
        print("[✗] Some tests failed. Please review the output above.")
        sys.exit(1)

if __name__ == "__main__":
    main()
