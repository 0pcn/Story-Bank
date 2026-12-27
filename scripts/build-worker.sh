#!/bin/sh
set -eu
cd "$(dirname "$0")/../rust"
cargo build --locked --release --target wasm32-unknown-unknown
wasm-bindgen --target web --no-typescript --out-dir pkg target/wasm32-unknown-unknown/release/story_bank.wasm
