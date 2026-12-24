#!/bin/bash
# Installs from source for your own account:  packaging/install-linux.sh
exec "$(dirname "$0")/build-linux.sh" --install
