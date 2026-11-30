#!/bin/sh
# postinst script for the DEB package
# Installs required runtime dependencies after the package is installed.
# This runs with root privileges (dpkg calls it automatically).

set -e

# Install FUSE 2 – needed for the AppImage (if the user later runs it)
if ! dpkg -s libfuse2 >/dev/null 2>&1; then
  apt-get update && apt-get install -y libfuse2 || true
fi

# Ensure common Electron runtime libraries are present (GTK, NSS, etc.)
apt-get install -y libgtk-3-0 libnss3 libgbm1 libasound2 || true

# Optionally install git for local repo features
if ! command -v git >/dev/null 2>&1; then
  apt-get install -y git || true
fi

exit 0
