"""Launch the TypeScript CLI using the Node.js executable on PATH."""

import subprocess
import sys
from pathlib import Path


def main() -> int:
    entry_point = Path(__file__).resolve().parent / "src" / "cli.ts"
    try:
        result = subprocess.run(["node", str(entry_point), *sys.argv[1:]], check=False)
    except FileNotFoundError:
        print("Node.js was not found on PATH. Install Node.js 24.", file=sys.stderr)
        return 127

    if result.returncode < 0:
        return 128 - result.returncode
    return result.returncode


if __name__ == "__main__":
    raise SystemExit(main())
