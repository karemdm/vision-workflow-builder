"""Allow ``python -m vision_workflow_builder``."""

import sys

from vision_workflow_builder.cli.main import main

if __name__ == "__main__":
    sys.exit(main())
