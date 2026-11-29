#!/usr/bin/env python3
"""
run.py — Multi-Language Learning OS launcher.

Lets you choose between the web interface (Node.js/Express) and the Python CLI (tux.py),
then runs the rest. Both interfaces share the same data store at data/store.json.

Usage:
    python src/run.py          # interactive menu
    python src/run.py web      # start the web server and open the browser
    python src/run.py tux      # drop into the Python CLI (passes extra args to tux.py)
    python src/run.py tux add-language Mandarin --mode primary --minutes 45
"""
import os
import sys
import subprocess
import time
import webbrowser
import urllib.request
import urllib.error

ROOT = os.path.dirname(os.path.abspath(__file__))           # src/
PROJECT_ROOT = os.path.dirname(ROOT)                        # project root
SERVER = os.path.join(ROOT, "server.js")
TUX = os.path.join(ROOT, "tux.py")
PORT = os.environ.get("PORT", "3000")
BASE_URL = f"http://localhost:{PORT}"


def wait_for_server(timeout=20):
    """Poll /api/health until the Node server is ready."""
    start = time.time()
    while time.time() - start < timeout:
        try:
            with urllib.request.urlopen(f"{BASE_URL}/api/health", timeout=1) as r:
                if r.status == 200:
                    return True
        except (urllib.error.URLError, ConnectionRefusedError, OSError):
            pass
        time.sleep(0.5)
    return False


def run_web():
    """Start the Node web server, wait for it, open the browser."""
    print(f"==> Starting web server on {BASE_URL}")
    proc = subprocess.Popen(["node", "src/server.js"], cwd=PROJECT_ROOT, env={**os.environ, "PORT": PORT})
    try:
        if wait_for_server():
            print(f"==> Server ready at {BASE_URL}")
            webbrowser.open(BASE_URL)
            print("==> Press Ctrl+C to stop the server.")
            proc.wait()
        else:
            print("==> Server did not become ready in time.")
            proc.terminate()
    except KeyboardInterrupt:
        print("\n==> Shutting down server...")
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


def run_tux(extra_args):
    """Drop into the Python CLI, forwarding extra args to tux.py."""
    cmd = [sys.executable, TUX] + extra_args
    subprocess.run(cmd, cwd=PROJECT_ROOT)


def show_menu():
    print("Multi-Language Learning OS")
    print("==========================")
    print("1) Web interface  (Node.js + browser at http://localhost:3000)")
    print("2) CLI / tux      (Python command line)")
    print("3) Exit")
    print()
    choice = input("Choose an option [1-3]: ").strip()
    return choice


def main():
    args = sys.argv[1:]

    if not args:
        choice = show_menu()
        if choice == "1":
            run_web()
        elif choice == "2":
            run_tux([])
        elif choice == "3":
            print("Bye.")
            return
        else:
            print("Invalid choice.")
            sys.exit(1)
        return

    if args[0] == "web":
        run_web()
    elif args[0] == "tux":
        run_tux(args[1:])
    else:
        print(f"Unknown command: {args[0]}")
        print("Usage: python run.py [web|tux [tux args...]]")
        sys.exit(1)


if __name__ == "__main__":
    main()
