#!/bin/bash
# порт боссы ходов
D=$(mktemp -d)
PORT=$1 HOST=127.0.0.1 STATIC_DIR=$PWD DB_PATH=$D/x.db node --disable-warning=ExperimentalWarning server/index.mjs > $D/log 2>&1 &
P=$!
sleep 1.5
flock /tmp/claude-0/s/227805313194/scratchpad/browser-tests.lock timeout ${4:-150} node tests/raidnet.mjs http://127.0.0.1:$1 $2 $3
kill $P
