"""Vercel entry point: the Flask API as one serverless function.

Vercel serves the built screens (inventory/web) as static files and sends
every /api/... request here. Settings come from Vercel's environment
variables: DATABASE_URL (Supabase), SETUP_CODE, COOKIE_SECURE=1.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if not os.environ.get("DATABASE_URL"):
    raise RuntimeError("Set DATABASE_URL (the Supabase connection string) in Vercel's environment variables")

from inventory.app import create_app  # noqa: E402

app = create_app(os.environ["DATABASE_URL"])
