"""Lets the Visualise tool see inside a Python app, without changing the app.

Python imports this file at startup when its folder is on PYTHONPATH, in every
worker process too.
"""

import os

import visualise_looks

visualise_looks.begin()

# Only when asked for, because an app may already set up its own OpenTelemetry.
if "VISUALISE_TRACE" in os.environ:
    import visualise_telemetry  # noqa: F401
