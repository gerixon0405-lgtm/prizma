#!/bin/bash
# Forráskódból telepít a saját fiókodba:  packaging/install-linux.sh
exec "$(dirname "$0")/build-linux.sh" --install
