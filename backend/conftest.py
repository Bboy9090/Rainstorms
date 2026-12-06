"""Pytest configuration for the backend.

test_api.py is a manual smoke script that sends a live request to a deployed
backend at import time. It must never run during automated test collection.
"""

collect_ignore = ["test_api.py"]
