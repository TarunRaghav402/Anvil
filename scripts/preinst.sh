#!/bin/sh
# preinst script for DEB package – removes any existing Anvil installation before installing the new version.

set -e

# Remove previously installed deb package if present
if dpkg -l | grep -q '^ii  anvil '; then
  echo "Removing previous Anvil package..."
  dpkg --purge anvil || true
fi

# Remove any leftover files in /opt/anvil or /usr/local/bin (common custom locations)
if [ -d "/opt/anvil" ]; then
  echo "Removing /opt/anvil..."
  rm -rf "/opt/anvil"
fi
if [ -f "/usr/local/bin/anvil" ]; then
  echo "Removing /usr/local/bin/anvil..."
  rm -f "/usr/local/bin/anvil"
fi

exit 0
